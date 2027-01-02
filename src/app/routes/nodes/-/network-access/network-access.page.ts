import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  PLATFORM_ID,
  resource,
  signal,
} from '@angular/core';
import { QitsApiError, QitsEntity, QitsField, qitsMutation, qitsResource } from '@qits/angular';
import {
  addDeviceRefusal,
  DEVICE_NAME_RULE,
  isDeviceName,
  PEER_FILTERS,
  REMOVE_FORBIDDEN,
  type PeerFilter,
} from '$core/network-access/peers';
import {
  type Device,
  devicesOf,
  type RemovalAnswer,
  removalLeft,
  removalOf,
  withoutDns,
} from '$core/network-access/devices';
import {
  ANDROID_APP_FETCH,
  readAndroidVersion,
  signedInAndroidAppUrl,
} from '$core/network-access/android-app';
import { deviceLinkOf, type DeviceLink, linkRefusal, LINK_TTL } from '$core/idp/device-links';
import { DEVICE_LINK } from '$core/idp/device-links.operations';
import { People } from '$core/idp/people';
import {
  DEVICE_CONNECTION,
  DEVICE_CREATE,
  DEVICE_ENTRANCE,
  DEVICE_LIST,
  DEVICE_REMOVE,
} from '$core/nodes/nodes.operations';
import { followChanged, readSettled } from '$core/events/live-changes';
import { DEVICE_EVENTS } from '$core/nodes/nodes-events';
import { followNodes, nodesRefresh } from '$core/nodes/nodes-live';
import { WIREGUARD_KEYS, withPrivateKey } from '$core/network-access/wireguard-keys';
import { utcMinute } from '$core/projects/release-requests';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { CopyText } from '$patterns/workspaces/copy-text/copy-text';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip, type ChipTone } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { QrCode } from '$ui/components/qr-code/qr-code';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** Each filter's button label. */
const FILTER_LABELS: Readonly<Record<PeerFilter, string>> = {
  all: 'All',
  mine: 'Mine',
  removed: 'Removed',
};

/** What Add device says when the browser cannot make WireGuard keys: nothing was sent. */
export const NO_X25519 =
  'This browser cannot make WireGuard keys (its WebCrypto has no X25519), so nothing was sent. ' +
  'Add the device with the qits CLI, or from a current browser.';

/**
 * A device Add device made, shown once: its name and address as the service answered them, and
 * its config with the private key in it. Held only in the page's memory, never sent or stored.
 */
interface AddedDevice {
  readonly name: string;
  readonly address: string;
  readonly config: string;
}

/**
 * How long the network may take to answer, in ms, spread into a call: the generated options do not
 * name `timeout`, but the client hands every option to Angular's `HttpRequest`, which keeps it. A
 * service that hangs then reads as one that is away.
 */
const IN_TIME: { readonly timeout: number; readonly throwOnError?: false } = { timeout: 10_000 };

/** Said after an add without an answer: the device may be there, but its private key is gone. */
const MAYBE_ADDED = 'It may have been added: if it is in the list, remove it and add it again.';

/** Why something a person did to a device did not work, shown until they try again. */
interface Failure {
  /** The device's id. */
  readonly id: string;
  readonly text: string;
  /** Tries a removal again: the device may be under Removed by then, without a button. */
  readonly again?: Action;
}

/**
 * The Network access page, at `/nodes/-/network-access`: `nodes-control`'s view of personal devices
 * (phones, laptops, and WireGuard clients), open to anyone signed in, in the Nodes UI (qits-6223).
 */
@Component({
  selector: 'app-network-access-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    Chip,
    CopyText,
    EmptyText,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsField,
    QrCode,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Network access">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          The devices that reach the platform through its private network.
        </p>

        <section
          class="mb-6 rounded-md border border-line bg-surface px-4 py-3"
          aria-labelledby="add-heading"
          data-add-device
        >
          <h2 id="add-heading" class="m-0 mb-1 text-base font-semibold text-fg">Add device</h2>
          @if (shut(); as entry) {
            <p
              class="mt-0 mb-2 text-sm text-danger"
              role="alert"
              data-add-shut
              [qitsEntity]="entry"
              entityKey="problem"
              [entitySource]="entrance"
            >
              @if (entry.node) {
                No new device can connect now: the node of the entrance for devices is not ready.
              } @else {
                No new device can connect now: the entrance for devices is closed.
              }
              @if (entry.problem) {
                Why: <span [fieldOf]="entry" qitsField="problem">{{ entry.problem }}</span
                >.
              }
              @if (!entry.node) {
                An admin opens it with <code>qits devices entrance set --node &lt;name&gt;</code>.
              }
            </p>
          }

          <h3 class="mt-2 mb-1 text-sm font-semibold text-fg">With the qits app</h3>
          <div class="mb-4" data-device-link>
            @if (link(); as link) {
              <p class="mt-0 mb-2 text-sm text-fg-soft">
                In the qits app, tap Scan QR code and scan this. On a device without the app, open
                the link in its browser: the page there has the app, and a WireGuard config too.
              </p>
              @if (!link.public) {
                <p class="mt-0 mb-2 text-sm text-danger" role="alert" data-link-private>
                  The public page did not open, so this link works only for a device that already
                  reaches the private network.
                </p>
              }
              <p
                class="mt-0 mb-3 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
                role="note"
              >
                Whoever has this link can connect one device as yours, until
                {{ when(link.expiresAt) }}. It is shown once: do not send it to anybody else.
              </p>
              <div class="grid gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
                <ui-qr-code
                  class="w-64 max-w-full"
                  [text]="link.url"
                  label="Link that connects a device"
                />
                <div class="min-w-0">
                  <app-copy-text [text]="link.url" label="Copy" />
                  @if (link.cliDownloads.length > 0) {
                    <div class="mt-3 text-sm text-fg-soft" data-cli-downloads>
                      <p class="m-0 mb-1">
                        CLI download SHA-256 (to verify the binary downloaded from the link):
                      </p>
                      <ul class="m-0 list-disc pl-5">
                        @for (cli of link.cliDownloads; track cli.platform) {
                          <li class="my-0.5">
                            <span>{{ cli.platform }} ({{ cli.version }})</span>
                            <code class="ml-1.5 font-mono text-xs break-all text-fg select-all">{{
                              cli.sha256
                            }}</code>
                          </li>
                        }
                      </ul>
                    </div>
                  }
                  <div class="mt-2 flex flex-wrap gap-1">
                    <ui-action-button [action]="linkDone" />
                  </div>
                </div>
              </div>
            } @else {
              <p class="mt-0 mb-2 text-sm text-fg-soft">
                For a phone, also one that is not in the network yet. You get a link that connects
                one device of yours, as a QR code and as text.
              </p>
              <ui-action-button [action]="linkAction()" />
              @if (linkFailure(); as failure) {
                <p class="mt-2 mb-0 text-sm text-danger" role="alert" data-link-refusal>
                  {{ failure }}
                </p>
              }
            }
          </div>

          <h3 class="mt-0 mb-1 text-sm font-semibold text-fg">With the WireGuard app</h3>
          <p class="mt-0 mb-2 text-xs text-fg-muted" role="note" data-keepalive-note>
            Configs no longer keep the tunnel awake with a keepalive, which drained phone batteries.
            A device added earlier may still send one every 25 s: in the WireGuard app, edit the
            tunnel and clear Persistent keepalive, or remove the device and add it again. On Linux,
            delete the <code>PersistentKeepalive</code> line from <code>qits.conf</code>.
          </p>
          @if (added(); as device) {
            <div data-device-config>
              <p class="mt-0 mb-2 text-sm text-fg-soft">
                <strong class="text-fg">{{ device.name }}</strong> is added at
                <code>{{ device.address }}</code
                >. Scan the QR code with the WireGuard app, or download the file and import it.
              </p>
              <p
                class="mt-0 mb-3 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
                role="note"
              >
                This config holds the device’s private key. It is shown once and stored nowhere:
                once you close it, it is gone. If it is lost, remove this device and add it again.
              </p>
              <label class="mb-3 flex items-start gap-2 text-sm text-fg-soft" data-without-dns>
                <input
                  type="checkbox"
                  class="mt-1"
                  [checked]="ownDns()"
                  (change)="ownDns.set(checked($event))"
                />
                <span>
                  Keep the device’s own DNS. Without this, it asks the platform for every name, also
                  those of other sites. With it, some routers hide the platform’s addresses.
                </span>
              </label>
              <div class="grid gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
                <ui-qr-code
                  class="w-64 max-w-full"
                  [text]="shownConfig()"
                  [label]="'WireGuard config of ' + device.name"
                />
                <div class="min-w-0">
                  <app-copy-text [text]="shownConfig()" label="Copy" />
                  <div class="mt-2 flex flex-wrap gap-1">
                    <ui-action-button [action]="downloadAdded" />
                    <ui-action-button [action]="done" />
                  </div>
                </div>
              </div>
            </div>
          } @else {
            <p class="mt-0 mb-2 text-sm text-fg-soft">
              For a phone or a laptop with a WireGuard app. This browser makes the device’s keys;
              only its public key is sent.
            </p>
            <div class="flex flex-wrap items-start gap-2">
              <input
                class="h-8 w-64 max-w-full rounded-md border border-line-strong bg-surface px-2 text-sm text-fg aria-invalid:border-danger"
                type="text"
                name="device-name"
                aria-label="Device name"
                placeholder="phone"
                autocomplete="off"
                spellcheck="false"
                [value]="name()"
                [attr.aria-invalid]="nameRefused() ? 'true' : null"
                [disabled]="addBlocked() !== null || adding()"
                (input)="name.set(text($event))"
                (keydown.enter)="add()"
              />
              <ui-action-button [action]="addAction()" />
            </div>
            @if (addBlocked(); as why) {
              <p class="mt-2 mb-0 text-xs text-fg-muted" data-add-blocked>
                {{ why }}
              </p>
            } @else if (nameRefused()) {
              <p class="mt-2 mb-0 text-xs text-danger" data-name-rule>{{ nameRule }}</p>
            }
            @if (addFailure(); as failure) {
              <p class="mt-2 mb-0 text-sm text-danger" role="alert" data-add-refusal>
                {{ failure }}
              </p>
            }
          }
        </section>

        @if (androidUrl(); as androidLink) {
          <section
            class="mb-6 rounded-md border border-line bg-surface px-4 py-3"
            aria-labelledby="android-heading"
            data-android-app
          >
            <h2 id="android-heading" class="m-0 mb-1 text-base font-semibold text-fg">
              Android app
            </h2>
            <div class="grid gap-4 md:grid-cols-[10rem_minmax(0,1fr)]">
              <ui-qr-code
                class="w-40 max-w-full"
                [text]="androidLink"
                label="Download link of the Android app"
              />
              <div class="min-w-0">
                <p class="mt-0 mb-1 text-sm text-fg-soft">
                  Scan the QR code on a phone where you are signed in, or
                  <a class="text-accent underline" [href]="androidLink" data-android-link
                    >download the APK</a
                  >.
                  @if (androidVersion.value(); as version) {
                    Version <span data-android-version>{{ version }}</span
                    >.
                  } @else {
                    <span data-android-newest>The newest version downloads from this link.</span>
                  }
                </p>
                <p class="m-0 text-sm text-fg-soft">
                  Install, then connect it with the link that Add device shows.
                </p>
                <p class="mt-1 mb-0 text-sm text-fg-soft" data-android-sign-in>
                  This download needs your sign-in. A phone that has not joined opens Add device’s
                  link in its browser: the page there has the app.
                </p>
              </div>
            </div>
          </section>
        }

        <h2 class="mt-0 mb-1 text-base font-semibold text-fg">Devices</h2>
        <p class="mt-0 mb-2 text-sm text-fg-soft">Phones, and computers with a WireGuard config.</p>
        <div class="mb-3 flex flex-wrap gap-1" role="group" aria-label="Filter devices">
          @for (option of filters; track option) {
            <button
              type="button"
              class="cursor-pointer rounded-md border border-line-strong bg-surface px-3 py-1 text-sm text-fg-soft hover:bg-surface-muted aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent"
              [attr.aria-pressed]="filter() === option"
              [attr.data-qits-state]="'devices-' + option"
              (click)="choose(option)"
            >
              {{ filterLabel(option) }}
            </button>
          }
        </div>

        @if (closed(); as entry) {
          <p
            class="mt-0 mb-3 text-sm text-danger"
            role="alert"
            data-entrance-closed
            [qitsEntity]="entry"
            entityKey="problem"
            [entitySource]="entrance"
          >
            The entrance for devices is closed, so devices cannot connect.
            @if (entry.problem) {
              Why: <span [fieldOf]="entry" qitsField="problem">{{ entry.problem }}</span>
            }
          </p>
        }
        @if (entriesFailed()) {
          <ui-load-failure message="The devices could not be read." (retry)="retryEntries()" />
        }
        <ui-spinner [state]="state()" class="min-h-32" [class.hidden]="state() === 'error'">
          @if (shownDevices().length > 0) {
            <ul class="m-0 mb-6 list-none p-0" aria-label="Devices">
              @for (device of shownDevices(); track device.id) {
                <li
                  class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-t border-line-subtle py-3 text-sm"
                  [attr.data-device]="device.id"
                  [qitsEntity]="device.entry"
                  entityKey="id"
                  [entitySource]="entries"
                >
                  <div class="min-w-0 flex-1 basis-72">
                    <p class="m-0 flex flex-wrap items-center gap-2">
                      <strong
                        class="font-semibold break-all text-fg"
                        [fieldOf]="device.entry"
                        qitsField="name"
                        >{{ device.name }}</strong
                      >
                      @if (deviceChip(device); as chip) {
                        <ui-chip
                          [label]="chip.label"
                          [tone]="chip.tone"
                          [fieldOf]="device.entry"
                          [qitsField]="{ derived: ['id'] }"
                        />
                      }
                    </p>
                    <p class="mt-1 mb-0 flex flex-wrap gap-x-4 gap-y-1 text-fg-soft">
                      <span [fieldOf]="device.entry" [qitsField]="{ derived: ['owner'] }"
                        >Owner: {{ people.who(device.owner) }}</span
                      >
                      @if (lastSeen(device); as seen) {
                        <span
                          data-last-seen
                          [fieldOf]="device.entry"
                          [qitsField]="{ derived: ['lastSeenAt'] }"
                          >Last seen: {{ seen }}</span
                        >
                      }
                      <span [fieldOf]="device.entry" [qitsField]="{ derived: ['address'] }"
                        >Address: <span class="font-mono">{{ device.address }}</span></span
                      >
                      <span [fieldOf]="device.entry" [qitsField]="{ derived: ['createdAt'] }"
                        >Added: {{ when(device.createdAt) }}</span
                      >
                    </p>
                    @if (confirming() === device.id) {
                      <p
                        class="mt-2 mb-0 text-fg"
                        role="alert"
                        data-removal
                        [fieldOf]="device.entry"
                        [qitsField]="{ derived: ['name', 'managed'] }"
                      >
                        {{ removal(device) }}
                      </p>
                    }
                  </div>
                  @if (!device.removed) {
                    <div class="flex flex-wrap gap-1">
                      <ui-action-button
                        [action]="removeAction(device)"
                        [fieldOf]="device.entry"
                        [qitsField]="{ derived: ['id'] }"
                      />
                      @if (confirming() === device.id) {
                        <ui-action-button [action]="cancel" />
                      }
                    </div>
                  }
                </li>
              }
            </ul>
          } @else if (!entriesFailed()) {
            <p uiEmptyText class="mt-0 mb-6 px-3 py-4 text-sm text-fg-muted" data-no-devices>
              {{ noDevices() }}
            </p>
          }
        </ui-spinner>
        @for (failure of failures(); track failure.id) {
          <div class="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <p class="m-0 text-danger" role="alert" data-refusal>
              {{ failure.text }}
            </p>
            @if (failure.again; as again) {
              <ui-action-button [action]="again" />
            }
          </div>
        }
      </app-page-layout>
    </div>
  `,
})
export class NetworkAccessPage {
  private readonly document = inject(DOCUMENT);
  /** No read in the server render: it has no session to send. */
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly filters = PEER_FILTERS;
  protected readonly people = inject(People);
  protected readonly filter = signal<PeerFilter>('all');
  /** The row whose Remove waits for its confirmation. */
  protected readonly confirming = signal<string | null>(null);
  /** The rows whose removal is in flight; each blocks only itself. */
  protected readonly pending = signal<ReadonlySet<string>>(new Set());
  /** What did not work, by row. */
  protected readonly failures = signal<readonly Failure[]>([]);
  /** Makes a new device's keys: WebCrypto, or a spec's fixed pair. */
  private readonly keys = inject(WIREGUARD_KEYS);
  protected readonly nameRule = DEVICE_NAME_RULE;
  /** The name Add device will send, as typed. */
  protected readonly name = signal('');
  /** Whether an add (keys, write, config read) is under way. */
  protected readonly adding = signal(false);
  /** Why the last add did not end with a config shown. */
  protected readonly addFailure = signal<string | null>(null);
  /** The device just added, with its private key: shown once, until Done or leaving the page. */
  protected readonly added = signal<AddedDevice | null>(null);

  /** Whether the idp is making a link. */
  private readonly linkPending = signal(false);
  /** Why the last link was refused. */
  protected readonly linkFailure = signal<string | null>(null);
  /** The link just made: shown once, until Done or leaving the page. */
  protected readonly link = signal<DeviceLink | null>(null);

  private readonly live = followNodes();

  /** The devices of nodes-control, removed ones too. */
  protected readonly entries = qitsResource(
    readSettled(DEVICE_LIST, this.live),
    () => (this.browser ? { query: { removed: true }, ...IN_TIME } : undefined),
    { refreshOn: nodesRefresh(this.live, DEVICE_EVENTS), showsReloadError: true },
  );

  /** Whether nodes-control takes devices. */
  protected readonly entrance = qitsResource(
    readSettled(DEVICE_ENTRANCE, this.live),
    () => (this.browser ? { ...IN_TIME } : undefined),
    { refreshOn: nodesRefresh(this.live, DEVICE_EVENTS) },
  );

  /**
   * The entrance while no new device can connect, neither with a link nor with a config; null while
   * one can, and while nobody can say.
   */
  protected readonly shut = computed(() => {
    const entrance = this.entrance.hasValue() ? this.entrance.value() : undefined;
    return entrance && (!entrance.node || entrance.problem) ? entrance : null;
  });

  /** Whether nothing says that a new device cannot connect. */
  private mayAdd(): boolean {
    return this.shut() === null;
  }

  /**
   * The Android app's download link for the signed-in visitor (qits-5197).
   */
  protected readonly androidUrl = computed(() =>
    signedInAndroidAppUrl(this.browser ? this.origins.page('artifacts') : ''),
  );

  /** The newest published version, from that host's `latest.json`. */
  protected readonly androidVersion = resource({
    params: () => (this.browser ? {} : undefined),
    loader: async () =>
      (await readAndroidVersion(this.origins.page('artifacts'), this.androidFetch)) ?? undefined,
  });
  private readonly origins = inject(PlatformOrigins);
  private readonly androidFetch = inject(ANDROID_APP_FETCH);

  /** Adds a device to nodes-control, then reads its list again. */
  private readonly registering = qitsMutation(DEVICE_CREATE, { affects: () => [this.entries] });

  /** Takes a device out of nodes-control, then reads its list again. */
  private readonly removing = qitsMutation(DEVICE_REMOVE, { affects: () => [this.entries] });

  /** Makes a link that connects a device; no read shows it. */
  private readonly linking = qitsMutation(DEVICE_LINK, { affects: () => [] });

  /** Why the form cannot add now, or null. */
  protected readonly addBlocked = computed((): string | null => {
    const status = this.entrance.status();
    if (status === 'idle' || status === 'loading') return 'Reading where a new device connects…';
    if (!this.entrance.hasValue()) {
      return 'The network could not be read, so no device can be added here now. A link, above, may still work.';
    }
    return this.mayAdd() ? null : 'It works again once new devices can connect.';
  });

  /** Whether the typed name is one the service refuses (an empty field is not refused yet). */
  protected readonly nameRefused = computed(() => this.name() !== '' && !isDeviceName(this.name()));

  protected readonly addAction = computed((): Action => ({
    label: this.adding() ? 'Adding…' : 'Add',
    variant: 'success',
    disabled: this.addBlocked() !== null || this.adding() || !isDeviceName(this.name()),
    callback: () => void this.add(),
  }));

  /** Saves the shown config as `qits.conf`. */
  protected readonly downloadAdded: Action = {
    label: 'Download .conf',
    variant: 'muted',
    callback: () => {
      const device = this.added();
      if (device) this.save(CONFIG_FILE, this.shownConfig());
    },
  };

  /** Whether the shown config leaves the device its own DNS. */
  protected readonly ownDns = signal(false);

  /** The added device's config, as the QR code, the file and the text have it. */
  protected readonly shownConfig = computed(() => {
    const config = this.added()?.config ?? '';
    return this.ownDns() ? withoutDns(config) : config;
  });

  /** Closes the shown config: its private key is dropped with it. */
  protected readonly done: Action = {
    label: 'Done',
    variant: 'success',
    callback: () => this.added.set(null),
  };

  protected readonly linkAction = computed((): Action => ({
    label: this.linkPending() ? 'Making a link…' : 'Show a link',
    variant: 'success',
    disabled: this.linkPending() || !this.mayAdd(),
    callback: () => void this.showLink(),
  }));

  /** Closes the shown link: it is dropped with it. */
  protected readonly linkDone: Action = {
    label: 'Done',
    variant: 'success',
    callback: () => this.link.set(null),
  };

  constructor() {
    followChanged(this.live, this.entries);
    followChanged(this.live, this.entrance);
    effect(() => this.people.want(this.devices().map(({ owner }) => owner)));
    inject(DestroyRef).onDestroy(() => {
      this.added.set(null);
      this.link.set(null);
    });
  }

  /** The devices, as far as they are read. */
  protected readonly devices = computed((): readonly Device[] =>
    devicesOf(this.entries.hasValue() ? (this.entries.value()?.devices ?? []) : []),
  );

  protected readonly shownDevices = computed((): readonly Device[] => {
    const filter = this.filter();
    return this.devices().filter(
      (device) =>
        device.removed === (filter === 'removed') &&
        (filter !== 'mine' || this.people.isMe(device.owner)),
    );
  });

  protected readonly entriesFailed = computed(() => failed(this.entries));

  protected readonly state = computed((): LoadState => loadState(this.entries));

  /** The entrance while it is off and devices need it, else null: they cannot connect now. */
  protected readonly closed = computed(() => {
    const entrance = this.entrance.hasValue() ? this.entrance.value() : undefined;
    const needed = this.devices().some(({ removed }) => !removed);
    return entrance && !entrance.node && needed ? entrance : null;
  });

  protected readonly noDevices = computed(() => {
    switch (this.filter()) {
      case 'mine':
        return 'You have no device here.';
      case 'removed':
        return 'No device was removed.';
      default:
        return 'No device is connected yet.';
    }
  });

  protected deviceChip(device: Device): { label: string; tone: ChipTone } | null {
    return device.removed ? { label: 'removed', tone: 'failed' } : null;
  }

  protected lastSeen(device: Device): string | null {
    if (device.removed) return null;
    return device.entry.lastSeenAt ? this.when(device.entry.lastSeenAt) : 'never';
  }

  protected readonly removal = removalOf;

  protected readonly when = (instant: string | null | undefined) => utcMinute(instant ?? undefined);

  protected readonly cancel: Action = {
    label: 'Cancel',
    variant: 'muted',
    callback: () => this.confirming.set(null),
  };

  protected filterLabel(filter: PeerFilter): string {
    return FILTER_LABELS[filter];
  }

  protected choose(filter: PeerFilter): void {
    this.filter.set(filter);
    this.confirming.set(null);
  }

  protected removeAction(device: Device): Action {
    const confirming = this.confirming() === device.id;
    return {
      label: this.pending().has(device.id) ? 'Removing…' : confirming ? 'Remove it' : 'Remove',
      variant: confirming ? 'danger' : 'muted',
      disabled: this.pending().has(device.id),
      callback: () => void (confirming ? this.remove(device) : this.confirming.set(device.id)),
    };
  }

  protected retryEntries(): void {
    this.entries.reload();
    this.entrance.reload();
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected async showLink(): Promise<void> {
    if (!this.browser || this.linkPending() || !this.mayAdd()) return;
    this.linkFailure.set(null);
    this.linkPending.set(true);
    try {
      const link = deviceLinkOf(await this.linking.run({ body: { ttl: LINK_TTL } }));
      if (link) this.link.set(link);
      else this.linkFailure.set(linkRefusal(undefined, 201));
    } catch (error) {
      this.linkFailure.set(
        error instanceof QitsApiError
          ? linkRefusal(error.error, error.status)
          : linkRefusal(undefined, undefined),
      );
    } finally {
      this.linkPending.set(false);
    }
  }

  protected async add(): Promise<void> {
    const name = this.name();
    if (!this.browser || this.adding() || this.addBlocked() !== null || !isDeviceName(name)) return;
    this.addFailure.set(null);
    this.adding.set(true);
    try {
      let keys;
      try {
        keys = await this.keys();
      } catch {
        this.addFailure.set(NO_X25519);
        return;
      }
      let device;
      try {
        device = await this.register(name, keys.publicKey);
      } catch (error) {
        const answered = error instanceof QitsApiError && !!error.status;
        const why = answered
          ? addDeviceRefusal(error.error, error.status)
          : addDeviceRefusal(undefined, undefined);
        this.addFailure.set(answered ? why : `${why} ${MAYBE_ADDED}`);
        if (!answered) this.entries.reload();
        return;
      }
      if (device.config === undefined) {
        this.addFailure.set(
          `${device.name} was added, but its config could not be read, and its private key is gone ` +
            'with it. Remove it and add it again.',
        );
        return;
      }
      this.name.set('');
      this.ownDns.set(false);
      this.added.set({
        name: device.name,
        address: device.address,
        config: withPrivateKey(device.config, keys.privateKey),
      });
    } finally {
      this.adding.set(false);
    }
  }

  private async register(name: string, publicKey: string) {
    const made = await this.registering.run({ body: { name, publicKey }, ...IN_TIME });
    const read = await DEVICE_CONNECTION.fetch({
      path: { device: made?.id ?? '' },
      ...IN_TIME,
    }).catch(() => undefined);
    return { name: made?.name || name, address: made?.address ?? '', config: read?.data?.config };
  }

  private begin(id: string): void {
    this.pending.update((all) => new Set([...all, id]));
    this.failures.update((all) => all.filter((failure) => failure.again && failure.id !== id));
  }

  private end(id: string): void {
    this.pending.update((all) => new Set([...all].filter((other) => other !== id)));
  }

  private fail(failure: Failure): void {
    this.failures.update((all) => [...all, failure]);
  }

  private async remove(device: Device): Promise<void> {
    const { id } = device;
    this.confirming.set(null);
    this.begin(id);
    try {
      const now = await answerOf(
        this.removing.run({ path: { device: id }, ...IN_TIME }),
        (entry) => !!entry?.removedAt,
      );
      const left = removalLeft(device, now);
      if (left) {
        this.fail({
          id,
          text: left.text,
          again: left.again ? this.againAction(device) : undefined,
        });
      }
    } finally {
      this.end(id);
    }
  }

  private againAction(device: Device): Action {
    return {
      label: 'Try again',
      variant: 'muted',
      callback: () => void this.remove(this.devices().find(({ id }) => id === device.id) ?? device),
    };
  }

  private save(filename: string, text: string): void {
    const link = this.document.createElement('a');
    link.href = `data:application/octet-stream;charset=utf-8,${encodeURIComponent(text)}`;
    link.download = filename;
    link.rel = 'noopener';
    link.click();
  }
}

const CONFIG_FILE = 'qits.conf';

function failed(read: { status(): string; hasValue(): boolean; reloadError(): unknown }): boolean {
  const status = read.status();
  return (
    status === 'error' ||
    (status === 'reloading' && !read.hasValue()) ||
    read.reloadError() !== undefined
  );
}

async function answerOf<T>(
  removal: Promise<T>,
  out: (answer: T) => boolean,
): Promise<RemovalAnswer> {
  try {
    return out(await removal)
      ? 'out'
      : { why: addDeviceRefusal(undefined, 200, REMOVE_FORBIDDEN), status: 200 };
  } catch (error) {
    if (!(error instanceof QitsApiError)) {
      return { why: addDeviceRefusal(undefined, undefined), status: undefined };
    }
    if (error.status === 404) return 'absent';
    return {
      why: addDeviceRefusal(error.error, error.status, REMOVE_FORBIDDEN),
      status: error.status || undefined,
    };
  }
}
