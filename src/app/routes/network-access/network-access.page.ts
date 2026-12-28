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
import {
  QitsApiError,
  QitsEntity,
  QitsField,
  qitsMutation,
  qitsResource,
  type QitsResourceRef,
} from '@qits/angular';
import {
  addDeviceRefusal,
  AS_TEXT,
  asCreatedPeer,
  CONFIG_FORBIDDEN,
  configState,
  DEVICE_NAME_RULE,
  isDeviceName,
  managementOf,
  networkAccessRefusal,
  PEER_FILTERS,
  REMOVE_FORBIDDEN,
  REVOKE_FORBIDDEN,
  type PeerFilter,
} from '$core/network-access/peers';
import { type Device, devicesOf, removalOf, withoutDns } from '$core/network-access/devices';
import type { PeerEntry, PrivateEdgeEntry } from '$core/network-access/peers.consumes';
import {
  ANDROID_APP_FETCH,
  readAndroidVersion,
  signedInAndroidAppUrl,
} from '$core/network-access/android-app';
import {
  NODE_LIST,
  PEER_APP_CONFIG,
  PEER_CONFIG,
  PEER_CREATE,
  PEER_LIST,
  PEER_REVOKE,
  PRIVATE_EDGE,
} from '$core/network-access/peers.operations';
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
import { DEVICE_EVENTS } from '$core/nodes/nodes-events';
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

/** The line that connects this machine: the companion container, through the CLI. */
export const CONNECT_COMMAND = 'qits network-access up';

/** The companion's PAC URL, host-side (qits-network-access-service `proxy.go`, default port). */
export const PAC_URL = 'http://127.0.0.1:47813/proxy.pac';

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
  /** Whether it is in the new network, whose config is offered without DNS too. */
  readonly inNew: boolean;
}

/** The private edge, as its read left it: `none` is the service's 404, no edge announced yet. */
type PrivateEdgeRead =
  | { readonly status: 'loading' | 'error' | 'none' }
  | { readonly status: 'loaded'; readonly edge: PrivateEdgeEntry };

/**
 * The Network access page, at `/network-access` (epic qits-1977): qits-network-access' view of the
 * platform's private network, open to anyone signed in, with no project open. qits-2361 moved it to
 * qits-network-access' own frontend; qits-3060 brought it back, with that frontend's keepalive note
 * (qits-2398), as the platform is reached from inside it (epic qits-3038).
 *
 * It reads through `qitsResource` and writes through `qitsMutation` (qits-2146), over the
 * operations in `peers.operations.ts`, in the browser only (the server render has no session to
 * send, so every params stays `undefined` there):
 *
 * - Devices (qits-5348): one list (`devicesOf`) of the old VPN's devices (`peers`, `PEER_LIST`) and
 *   the new network's (`entries`, `DEVICE_LIST`, removed ones too). A phone that moved has the same
 *   id in both and is one device. Each names its owner (`People`), when it was last seen (the new
 *   network alone knows), its address, and on the old VPN whether its config is current. "Still on
 *   the old VPN" shows only while the new network takes devices (`entrance`, `DEVICE_ENTRANCE`). An
 *   admin's answers hold everybody's devices, a person's their own. The filters are All (in use),
 *   Mine and Removed.
 * - Remove asks first, with one sentence on what happens (`removalOf`), then calls both networks:
 *   `PEER_REVOKE` and `DEVICE_REMOVE`. A phone that lost only its new entry would go back to the old
 *   VPN. A 404 is "not there", which is what was asked for; when one of them fails, the page says that
 *   the device is not out of both.
 * - Machines of the platform: the old VPN's nodes (`nodes`, `NODE_LIST`), each with Revoke, which
 *   asks first too; a refusal shows below in the service's terms.
 * - Download WireGuard config on a device of the old VPN managed by hand reads the peer's `wg-quick`
 *   text (`PEER_CONFIG`'s `fetch`: a read on a press, not something the pane shows) and saves it as
 *   `qits.conf`, the `<PRIVATE_KEY>` placeholder kept: an existing device's key is not the pane's.
 * - Add device's heading carries a standing note (`data-keepalive-note`, qits-2398) that configs no
 *   longer set a keepalive, and how to drop it from a device added before the cutover.
 * - Add device (qits-2262), for a phone or a laptop without the CLI, while a private edge is
 *   announced: a name the service takes (`isDeviceName`, its DNS-label rule, checked as typed),
 *   then the browser makes an X25519 keypair (`WIREGUARD_KEYS`, WebCrypto), `adding`
 *   (`PEER_CREATE`) sends the name and the public key and reads the lists again, and
 *   `PEER_APP_CONFIG`'s `fetch` reads the new peer's config for the WireGuard apps, whose
 *   `<PRIVATE_KEY>` the page fills in memory. The config is shown once (`added`): a QR code drawn in
 *   the page (`ui-qr-code`), Download .conf, Copy and the text, with the warning that it is gone once
 *   closed. The private key is never sent, stored or marked; Done and leaving the page drop it. A
 *   refused add shows the service's own words (`addDeviceRefusal`); a browser without X25519 sends
 *   nothing; a config that cannot be read after the add says to revoke the device and add it again.
 * - While the new network takes devices (qits-5348), Add device adds to it instead (`DEVICE_CREATE`,
 *   then `DEVICE_CONNECTION`), needs no private edge, and offers the config without DNS too. While it
 *   does not, or nobody can say, it adds to the old VPN as before.
 * - Add device's other way (qits-5480), for a phone with the qits app or any device without a
 *   tunnel: Show a link asks the idp for a token of the visitor's own (`linking`, `DEVICE_LINK`,
 *   one hour) and shows its link once (`link`): a QR code and the text with Copy. The link connects
 *   one device as the visitor's and gives no sign-in. The token stands behind the link's `#`, and
 *   the page never makes an `<a href>` of it, stores or marks it; Done and leaving the page drop it.
 * - The private edge card (`edgeRead`, `PRIVATE_EDGE`): its endpoint, public key and announce time,
 *   or "No private edge has announced itself yet." on the service's 404.
 * - Connect this machine: the copyable `qits network-access up` (pointing a device without the CLI
 *   at Add device), then a Browsers step with the
 *   companion's copyable PAC URL (qits-network-access-service `proxy.go`'s `/proxy.pac`): it only
 *   routes once `up` is running on this machine, is set as the system's or browser's automatic
 *   proxy configuration URL, and leaves public apps working while the companion is stopped.
 *
 * What it shows carries the data marks (qits-2141): each device the entry that is shown (`shown`, its
 * source that network's read), each machine its peer, the edge card its edge (by `publicKey`), each
 * value its field or the fields it is derived from (`qitsField`). A machine's owner joins `nodes` to
 * the peer, and a device's owner a username to the subject, which no mark can say.
 *
 * Staleness (qits-1270): `DEVICE_EVENTS` read the devices of both networks and the entrance again. The
 * nodes and the private edge are read again after an own change and on Retry only.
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
          The devices and machines that reach the platform through its private network.
        </p>

        <section
          class="mb-6 rounded-md border border-line bg-surface px-4 py-3"
          aria-labelledby="connect-heading"
        >
          <h2 id="connect-heading" class="m-0 mb-1 text-base font-semibold text-fg">
            Connect this machine
          </h2>
          <p class="mt-0 mb-2 text-sm text-fg-soft">
            Run this with the qits CLI. It registers this machine as a CLI connection of yours and
            runs the network-access companion container, so it needs Docker. The CLI keeps its
            config up to date.
          </p>
          <app-copy-text [text]="connectCommand" label="Copy" />
          <p class="mt-2 mb-0 text-xs text-fg-muted">
            For a phone, or a laptop without the CLI, use Add device below: it makes the device’s
            keys in this browser and shows its WireGuard config once. Download WireGuard config, on
            a device added by hand, gives its <code>wg-quick</code> file without the key; put your
            own private key in place of <code>&lt;PRIVATE_KEY&gt;</code>.
          </p>

          <h3 class="mt-3 mb-1 text-sm font-semibold text-fg">Browsers</h3>
          <p class="mt-0 mb-2 text-sm text-fg-soft">
            Once <code>qits network-access up</code> is running on this machine, set this URL as the
            automatic proxy configuration URL in your system’s or browser’s proxy settings. Public
            apps keep working while the companion is stopped.
          </p>
          <app-copy-text [text]="pacUrl" label="Copy" />
        </section>

        <section
          class="mb-6 rounded-md border border-line bg-surface px-4 py-3"
          aria-labelledby="edge-heading"
          data-private-edge
        >
          <h2 id="edge-heading" class="m-0 mb-1 text-base font-semibold text-fg">Private edge</h2>
          @switch (edge().status) {
            @case ('loaded') {
              @if (edgeEntry(); as entry) {
                <dl
                  class="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm"
                  [qitsEntity]="entry"
                  entityKey="publicKey"
                  [entitySource]="edgeRead"
                >
                  <dt class="text-fg-muted">Endpoint</dt>
                  <dd
                    class="m-0 font-mono"
                    [fieldOf]="entry"
                    [qitsField]="{ derived: ['publicAddress', 'listenPort'] }"
                  >
                    {{ entry.publicAddress }}:{{ entry.listenPort }}
                  </dd>
                  <dt class="text-fg-muted">Public key</dt>
                  <dd class="m-0 font-mono break-all" [fieldOf]="entry" qitsField="publicKey">
                    {{ entry.publicKey }}
                  </dd>
                  <dt class="text-fg-muted">Announced</dt>
                  <dd class="m-0" [fieldOf]="entry" [qitsField]="{ derived: ['announcedAt'] }">
                    {{ when(entry.announcedAt) }}
                  </dd>
                </dl>
              }
            }
            @case ('none') {
              <p class="m-0 text-sm text-fg-soft">No private edge has announced itself yet.</p>
            }
            @case ('error') {
              <p class="m-0 text-sm text-danger" role="alert">
                The private edge could not be read.
              </p>
            }
            @default {
              <p class="m-0 text-sm text-fg-muted">Reading the private edge…</p>
            }
          }
        </section>

        <section
          class="mb-6 rounded-md border border-line bg-surface px-4 py-3"
          aria-labelledby="add-heading"
          data-add-device
        >
          <h2 id="add-heading" class="m-0 mb-1 text-base font-semibold text-fg">Add device</h2>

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
              @if (device.inNew) {
                <label class="mb-3 flex items-start gap-2 text-sm text-fg-soft" data-without-dns>
                  <input
                    type="checkbox"
                    class="mt-1"
                    [checked]="ownDns()"
                    (change)="ownDns.set(checked($event))"
                  />
                  <span>
                    Keep the device’s own DNS. Without this, it asks the platform for every name,
                    also those of other sites. With it, some routers hide the platform’s addresses.
                  </span>
                </label>
              }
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
              For a phone or a laptop without the qits CLI. This browser makes the device’s keys;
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
        <p class="mt-0 mb-2 text-sm text-fg-soft">
          Phones, and computers with a WireGuard config or the qits CLI.
        </p>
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
            The new network is closed, so its devices cannot connect.
            @if (entry.problem) {
              Why: <span [fieldOf]="entry" qitsField="problem">{{ entry.problem }}</span>
            }
          </p>
        }
        @if (peersFailed()) {
          <ui-load-failure [message]="peersFailure()" (retry)="retryPeers()" />
        }
        @if (entriesFailed()) {
          <ui-load-failure
            message="The devices of the new network could not be read."
            (retry)="retryEntries()"
          />
        }
        <ui-spinner [state]="state()" class="min-h-32" [class.hidden]="state() === 'error'">
          @if (shownDevices().length > 0) {
            <ul class="m-0 mb-6 list-none p-0" aria-label="Devices">
              @for (device of shownDevices(); track device.id) {
                <li
                  class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-t border-line-subtle py-3 text-sm"
                  [attr.data-device]="device.id"
                  [qitsEntity]="device.shown"
                  entityKey="id"
                  [entitySource]="sourceOf(device)"
                >
                  <div class="min-w-0 flex-1 basis-72">
                    <p class="m-0 flex flex-wrap items-center gap-2">
                      <strong
                        class="font-semibold break-all text-fg"
                        [fieldOf]="device.shown"
                        qitsField="name"
                        >{{ device.name }}</strong
                      >
                      @if (networkChip(device); as chip) {
                        <ui-chip
                          [label]="chip.label"
                          [tone]="chip.tone"
                          [fieldOf]="device.shown"
                          [qitsField]="{ derived: ['id'] }"
                        />
                      }
                    </p>
                    <p class="mt-1 mb-0 flex flex-wrap gap-x-4 gap-y-1 text-fg-soft">
                      <span [fieldOf]="device.shown" [qitsField]="marks(device).owner"
                        >Owner: {{ people.who(device.owner) }}</span
                      >
                      @if (lastSeen(device); as seen) {
                        <span
                          data-last-seen
                          [fieldOf]="device.shown"
                          [qitsField]="marks(device).lastSeen"
                          >Last seen: {{ seen }}</span
                        >
                      }
                      <span [fieldOf]="device.shown" [qitsField]="marks(device).address"
                        >Address: <span class="font-mono">{{ device.address }}</span></span
                      >
                      <span [fieldOf]="device.shown" [qitsField]="{ derived: ['createdAt'] }"
                        >Added: {{ when(device.createdAt) }}</span
                      >
                    </p>
                    @if (hint(device); as hint) {
                      <p
                        class="mt-1 mb-0 text-xs text-fg-muted"
                        data-device-hint
                        [fieldOf]="device.shown"
                        [qitsField]="marks(device).hint"
                      >
                        {{ hint }}
                      </p>
                    }
                    @if (confirming() === device.id) {
                      <p
                        class="mt-2 mb-0 text-fg"
                        role="alert"
                        data-removal
                        [fieldOf]="device.shown"
                        [qitsField]="marks(device).removal"
                      >
                        {{ removal(device) }}
                      </p>
                    }
                  </div>
                  @if (!device.removed) {
                    <div class="flex flex-wrap gap-1">
                      @if (downloadable(device)) {
                        <ui-action-button
                          [action]="downloadAction(device)"
                          [fieldOf]="device.shown"
                          [qitsField]="{ derived: ['id'] }"
                        />
                      }
                      <ui-action-button
                        [action]="removeAction(device)"
                        [fieldOf]="device.shown"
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
          } @else if (!peersFailed() && !entriesFailed()) {
            <p uiEmptyText class="mt-0 mb-6 px-3 py-4 text-sm text-fg-muted" data-no-devices>
              {{ noDevices() }}
            </p>
          }

          @if (machines().length > 0) {
            <section aria-labelledby="machines-heading" data-machines>
              <h2 id="machines-heading" class="m-0 mb-1 text-base font-semibold text-fg">
                Machines of the platform
              </h2>
              <p class="mt-0 mb-2 text-xs text-fg-muted">
                Each one’s runner brings its config up to date by itself.
              </p>
              <div class="relative overflow-x-auto">
                <table
                  class="w-full border-collapse text-left text-sm"
                  aria-label="Machines of the platform"
                >
                  <thead>
                    <tr class="border-b border-line text-xs text-fg-muted">
                      <th class="py-1.5 pr-3 font-semibold">Name</th>
                      <th class="py-1.5 pr-3 font-semibold">Address</th>
                      <th class="py-1.5 pr-3 font-semibold">Node</th>
                      <th class="py-1.5 pr-3 font-semibold">Config</th>
                      <th class="py-1.5 pr-3 font-semibold">Added</th>
                      <th class="py-1.5 font-semibold"><span class="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (peer of machines(); track peer.id) {
                      <tr
                        class="border-b border-line-subtle align-top"
                        [attr.data-peer]="peer.id"
                        [qitsEntity]="peer"
                        entityKey="id"
                        [entitySource]="peers"
                      >
                        <td
                          class="py-1.5 pr-3 font-medium text-fg"
                          [fieldOf]="peer"
                          qitsField="name"
                        >
                          {{ peer.name }}
                        </td>
                        <td class="py-1.5 pr-3 font-mono" [fieldOf]="peer" qitsField="tunnelIp">
                          {{ peer.tunnelIp }}
                        </td>
                        <td
                          class="py-1.5 pr-3"
                          [fieldOf]="peer"
                          [qitsField]="{ derived: ['id', 'name'] }"
                        >
                          {{ nodeOf(peer) }}
                        </td>
                        <td
                          class="py-1.5 pr-3"
                          data-config-state
                          [fieldOf]="peer"
                          [qitsField]="{ derived: ['configCurrent', 'management', 'status'] }"
                        >
                          @if (config(peer); as config) {
                            <ui-chip
                              [label]="config.current ? 'current' : 'not current'"
                              [tone]="config.current ? 'ok' : 'waiting'"
                            />
                          }
                        </td>
                        <td
                          class="py-1.5 pr-3 whitespace-nowrap text-fg-soft"
                          [fieldOf]="peer"
                          [qitsField]="{ derived: ['createdAt'] }"
                        >
                          {{ when(peer.createdAt) }}
                        </td>
                        <td class="py-1.5">
                          @if (peer.status === 'ACTIVE') {
                            <div class="flex flex-wrap justify-end gap-1">
                              <ui-action-button
                                [action]="revokeAction(peer)"
                                [fieldOf]="peer"
                                [qitsField]="{ derived: ['id'] }"
                              />
                              @if (confirming() === peer.id) {
                                <ui-action-button [action]="cancel" />
                              }
                            </div>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
          }
        </ui-spinner>
        @if (failure(); as failure) {
          <p class="mt-2 mb-0 text-sm text-danger" role="alert" data-refusal>
            {{ failure }}
          </p>
        }
      </app-page-layout>
    </div>
  `,
})
export class NetworkAccessPage {
  private readonly document = inject(DOCUMENT);
  /** No read in the server render: it has no session to send. */
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly connectCommand = CONNECT_COMMAND;
  protected readonly pacUrl = PAC_URL;
  protected readonly filters = PEER_FILTERS;
  protected readonly people = inject(People);
  protected readonly filter = signal<PeerFilter>('all');
  /** The row whose Revoke waits for its confirmation. */
  protected readonly confirming = signal<string | null>(null);
  /** The row whose revoke or download is in flight. */
  protected readonly pending = signal<string | null>(null);
  /** Why the last revoke or download was refused. */
  protected readonly failure = signal<string | null>(null);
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

  /** Every entry of the old VPN: devices and machines. */
  protected readonly peers = qitsResource(PEER_LIST, () => (this.browser ? {} : undefined), {
    refreshOn: { names: DEVICE_EVENTS },
    showsReloadError: true,
  });

  /** The devices of the new network, removed ones too: a phone's old entry ends when it moves. */
  protected readonly entries = qitsResource(
    DEVICE_LIST,
    () => (this.browser ? { query: { removed: true } } : undefined),
    { refreshOn: { names: DEVICE_EVENTS }, showsReloadError: true },
  );

  /** Whether the new network takes devices. */
  protected readonly entrance = qitsResource(
    DEVICE_ENTRANCE,
    () => (this.browser ? {} : undefined),
    { refreshOn: { names: DEVICE_EVENTS } },
  );

  /** The new network takes devices; false while it does not, or nobody can say. */
  protected open(): boolean {
    return this.entrance.hasValue() && !!this.entrance.value()?.node;
  }

  /**
   * The Android app's download link for the signed-in visitor (qits-5197): the newest APK on the
   * inside, `https://registry.qits.<domain>/artifacts/apk/qits-landing-kotlinapp/latest`, which the
   * browser's session opens; '' on the server render, which hides the block. It does not depend
   * on `latest.json` being readable. A phone that has not joined gets the app from the page that
   * Add device's link opens, which has the token's key for the public host.
   */
  protected readonly androidUrl = computed(() =>
    signedInAndroidAppUrl(this.browser ? this.origins.page('artifacts') : ''),
  );

  /**
   * The newest published version, from that host's `latest.json`, read with the session cookie
   * (not a generated client's); undefined while it cannot be read (none published, or the read is
   * refused), which swaps the version line for a neutral one.
   */
  protected readonly androidVersion = resource({
    params: () => (this.browser ? {} : undefined),
    loader: async () =>
      (await readAndroidVersion(this.origins.page('artifacts'), this.androidFetch)) ?? undefined,
  });
  private readonly origins = inject(PlatformOrigins);
  private readonly androidFetch = inject(ANDROID_APP_FETCH);

  /** The joined nodes, naming a NODE peer's target. */
  protected readonly nodes = qitsResource(NODE_LIST, () => (this.browser ? {} : undefined));

  /** The announced private edge; its 404 is "none announced yet". */
  protected readonly edgeRead = qitsResource(PRIVATE_EDGE, () => (this.browser ? {} : undefined));

  /** Adds a device to the old VPN, then reads its list again, so its row shows. */
  private readonly creating = qitsMutation(PEER_CREATE, { affects: () => [this.peers] });

  /** Adds a device to the new network, then reads its list again. */
  private readonly registering = qitsMutation(DEVICE_CREATE, { affects: () => [this.entries] });

  /** Takes a device out of the new network, then reads its list again. */
  private readonly removing = qitsMutation(DEVICE_REMOVE, { affects: () => [this.entries] });

  /** Makes a link that connects a device; no read shows it. */
  private readonly linking = qitsMutation(DEVICE_LINK, { affects: () => [] });

  /** Revokes a peer, then reads the lists again. */
  private readonly revoking = qitsMutation(PEER_REVOKE, {
    affects: () => [this.peers, this.nodes],
  });

  protected readonly edge = computed((): PrivateEdgeRead => {
    const read = this.edgeRead;
    if (read.status() === 'error') {
      const error = read.error();
      return { status: error instanceof QitsApiError && error.status === 404 ? 'none' : 'error' };
    }
    const edge = read.hasValue() ? read.value() : undefined;
    return edge ? { status: 'loaded', edge } : { status: 'loading' };
  });

  /**
   * Why Add device cannot add now, or null: a peer behind no private edge has no config to
   * connect with, so it waits for one. The new network needs none.
   */
  protected readonly addBlocked = computed((): string | null => {
    if (this.open()) return null;
    if (this.entrance.status() === 'loading') return 'Reading where a new device connects…';
    switch (this.edge().status) {
      case 'loaded':
        return null;
      case 'none':
        return 'No private edge has announced itself yet, so a new device would have nothing to connect to.';
      case 'error':
        return 'The private edge could not be read, so no device can be added now.';
      default:
        return 'Reading the private edge…';
    }
  });

  /** Whether the typed name is one the service refuses (an empty field is not refused yet). */
  protected readonly nameRefused = computed(() => this.name() !== '' && !isDeviceName(this.name()));

  protected readonly addAction = computed((): Action => ({
    label: this.adding() ? 'Adding…' : 'Add',
    variant: 'success',
    disabled: this.addBlocked() !== null || this.adding() || !isDeviceName(this.name()),
    callback: () => void this.add(),
  }));

  /** Saves the shown config as `qits.conf`, the file name WireGuard apps take as the tunnel's. */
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
    disabled: this.linkPending(),
    callback: () => void this.showLink(),
  }));

  /** Closes the shown link: it is dropped with it. */
  protected readonly linkDone: Action = {
    label: 'Done',
    variant: 'success',
    callback: () => this.link.set(null),
  };

  constructor() {
    effect(() => this.people.want(this.devices().map(({ owner }) => owner)));
    // Leaving the page drops a config or a link still shown.
    inject(DestroyRef).onDestroy(() => {
      this.added.set(null);
      this.link.set(null);
    });
  }

  protected readonly edgeEntry = computed(() =>
    this.edgeRead.hasValue() ? this.edgeRead.value() : undefined,
  );

  /** The devices of both networks, as far as they are read. */
  protected readonly devices = computed((): readonly Device[] =>
    devicesOf(
      this.peers.hasValue() ? (this.peers.value() ?? []) : [],
      this.entries.hasValue() ? (this.entries.value()?.devices ?? []) : [],
    ),
  );

  protected readonly shownDevices = computed((): readonly Device[] => {
    const filter = this.filter();
    return this.devices().filter(
      (device) =>
        device.removed === (filter === 'removed') &&
        (filter !== 'mine' || this.people.isMe(device.owner)),
    );
  });

  /** The platform's machines in the old VPN; they are nobody's, so Mine has none. */
  protected readonly machines = computed((): readonly PeerEntry[] => {
    const filter = this.filter();
    if (filter === 'mine' || !this.peers.hasValue()) return [];
    return (this.peers.value() ?? []).filter(
      (peer) =>
        managementOf(peer) === 'PLATFORM' && (peer.status === 'ACTIVE') === (filter === 'all'),
    );
  });

  protected readonly peersFailed = computed(() => failed(this.peers));
  protected readonly entriesFailed = computed(() => failed(this.entries));

  /** The old VPN answers people without a role with a 403: they see their new devices alone. */
  protected readonly peersFailure = computed(() => {
    const error = this.peers.error();
    return error instanceof QitsApiError && error.status === 403
      ? 'Only an administrator sees the devices of the old VPN.'
      : 'The devices of the old VPN could not be read.';
  });

  /** One list is enough to show; each that failed says so itself. */
  protected readonly state = computed((): LoadState => {
    const states = [loadState(this.peers), loadState(this.entries)];
    if (states.includes('loading')) return 'loading';
    return states.includes('loaded') ? 'loaded' : 'error';
  });

  /** The entrance while it is off and devices need it, else null: they cannot connect now. */
  protected readonly closed = computed(() => {
    const entrance = this.entrance.hasValue() ? this.entrance.value() : undefined;
    const needed = this.devices().some(({ network, removed }) => network === 'new' && !removed);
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

  /** The read a device is shown from. */
  protected sourceOf(device: Device) {
    return device.network === 'new' ? this.entries : this.peers;
  }

  /** Which fields a device's values come from: each network names them its own way. */
  protected marks(device: Device) {
    return MARKS[device.network];
  }

  /** Where a device is; nothing while there is only the old VPN to be on. */
  protected networkChip(device: Device): { label: string; tone: ChipTone } | null {
    if (device.removed) return { label: 'removed', tone: 'failed' };
    if (device.network === 'new') return { label: 'new network', tone: 'ok' };
    return this.open() && !this.entriesFailed()
      ? { label: 'still on the old VPN', tone: 'waiting' }
      : null;
  }

  /** When a device was last seen; the old VPN does not tell, which is said once there is a new one. */
  protected lastSeen(device: Device): string | null {
    if (device.removed) return null;
    if (device.network === 'new') {
      return device.entry?.lastSeenAt ? this.when(device.entry.lastSeenAt) : 'never';
    }
    return this.open() ? 'the old VPN does not tell' : null;
  }

  /** What a person can do about a device's connection, or null. */
  protected hint(device: Device): string | null {
    if (device.removed || !device.peer) return null;
    if (device.network === 'new') {
      return device.peer.status === 'ACTIVE' ? 'It can still use the old VPN too.' : null;
    }
    if (this.open() && managementOf(device.peer) === 'MANUAL') {
      return 'To move it, add it again above, use the new config on it, then remove this one.';
    }
    const config = configState(device.peer);
    return config && !config.current ? `Its config is not current. ${config.hint}` : null;
  }

  protected readonly removal = removalOf;

  /** The peer's config state, for its row. */
  protected readonly config = configState;

  /** Each node's name, by the id of its peer. */
  private readonly nodeNames = computed(
    () =>
      new Map(
        (this.nodes.hasValue() ? (this.nodes.value() ?? []) : [])
          .filter((node) => node.peer?.id)
          .map((node) => [node.peer?.id ?? '', node.name ?? '']),
      ),
  );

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

  /** The joined node a machine is (its own name while the nodes are not read). */
  protected nodeOf(peer: PeerEntry): string {
    return this.nodeNames().get(peer.id ?? '') ?? peer.name ?? '';
  }

  /** Only a config a person made is downloaded: the CLI, the app and the runners fetch their own. */
  protected downloadable(device: Device): boolean {
    return device.network === 'old' && !!device.peer && managementOf(device.peer) === 'MANUAL';
  }

  protected downloadAction(device: Device): Action {
    return {
      label: 'Download WireGuard config',
      variant: 'muted',
      disabled: this.pending() !== null,
      callback: () => void this.download(device.id),
    };
  }

  protected removeAction(device: Device): Action {
    const confirming = this.confirming() === device.id;
    return {
      label: this.pending() === device.id ? 'Removing…' : confirming ? 'Remove it' : 'Remove',
      variant: confirming ? 'danger' : 'muted',
      disabled: this.pending() !== null,
      callback: () => void (confirming ? this.remove(device) : this.confirming.set(device.id)),
    };
  }

  protected revokeAction(peer: PeerEntry): Action {
    const confirming = this.confirming() === peer.id;
    return {
      label: this.pending() === peer.id ? 'Revoking…' : confirming ? 'Confirm revoke?' : 'Revoke',
      variant: confirming ? 'danger' : 'muted',
      disabled: this.pending() !== null,
      callback: () => void (confirming ? this.revoke(peer) : this.confirming.set(peer.id ?? null)),
    };
  }

  /** Reads the old VPN again: its list, and the nodes and the edge where they failed (not a 404). */
  protected retryPeers(): void {
    this.peers.reload();
    if (this.nodes.status() === 'error') this.nodes.reload();
    if (this.edge().status === 'error') this.edgeRead.reload();
  }

  /** Reads the new network again: its devices, and whether it takes any. */
  protected retryEntries(): void {
    this.entries.reload();
    this.entrance.reload();
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  /** The text of an input event's target. */
  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  /** Asks the idp for a link and shows it once; it lives in `link`, nowhere else. */
  protected async showLink(): Promise<void> {
    if (!this.browser || this.linkPending()) return;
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

  /**
   * Adds the typed device: makes its keys, sends the name and the public key, reads its config for
   * the WireGuard apps and fills the private key in, then shows it once. The private key lives in
   * this call and in `added`, nowhere else.
   */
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
      const inNew = this.open();
      try {
        device = inNew
          ? await this.register(name, keys.publicKey)
          : await this.enroll(name, keys.publicKey);
      } catch (error) {
        this.addFailure.set(
          error instanceof QitsApiError
            ? addDeviceRefusal(error.error, error.status)
            : addDeviceRefusal(undefined, undefined),
        );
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
        inNew,
      });
    } finally {
      this.adding.set(false);
    }
  }

  /** Adds a device to the new network and reads its config; none when that read fails. */
  private async register(name: string, publicKey: string) {
    const made = await this.registering.run({ body: { name, publicKey } });
    const read = await DEVICE_CONNECTION.fetch({ path: { device: made?.id ?? '' } }).catch(
      () => undefined,
    );
    return { name: made?.name || name, address: made?.address ?? '', config: read?.data?.config };
  }

  /** Adds a device to the old VPN and reads its config; none when that read fails. */
  private async enroll(name: string, publicKey: string) {
    const peer = asCreatedPeer(await this.creating.run({ body: { name, publicKey } }));
    const read = peer?.id
      ? await PEER_APP_CONFIG.fetch({ path: { peerId: peer.id }, ...AS_TEXT }).catch(
          () => undefined,
        )
      : undefined;
    const text = read?.data as unknown;
    return {
      name: peer?.name || name,
      address: peer?.tunnelIp ?? '',
      config: read && read.error === undefined && typeof text === 'string' ? text : undefined,
    };
  }

  /**
   * Takes a device out of both networks, whatever one of them answers. A network is left out only
   * when it is known not to have the device: the old VPN once its list is read, the new network
   * while it takes no devices and lists none by that id.
   */
  private async remove(device: Device): Promise<void> {
    const { id, name } = device;
    this.confirming.set(null);
    this.failure.set(null);
    this.pending.set(id);
    try {
      const [old, now] = await Promise.all([
        device.peer || this.peersFailed()
          ? whyNot(
              this.revoking.run({ path: { peerId: id } }),
              (peer) => peer?.status === 'REVOKED',
            )
          : null,
        device.entry || this.open()
          ? whyNot(this.removing.run({ path: { device: id } }), (entry) => !!entry?.removedAt)
          : null,
      ]);
      const left = [
        ...(old ? [`The old VPN still lets it in: ${old}`] : []),
        ...(now ? [`The new network still lets it in: ${now}`] : []),
      ];
      if (left.length > 0) {
        this.failure.set(`${name} is not removed everywhere. ${left.join(' ')} Remove it again.`);
      }
    } finally {
      this.pending.set(null);
    }
  }

  private async revoke(peer: PeerEntry): Promise<void> {
    const id = peer.id;
    if (!id) return;
    this.confirming.set(null);
    this.failure.set(null);
    this.pending.set(id);
    try {
      const peer = await this.revoking.run({ path: { peerId: id } });
      // A 2xx that does not answer the peer REVOKED is refused all the same.
      if (peer?.status !== 'REVOKED') {
        this.failure.set(networkAccessRefusal(undefined, 200, REVOKE_FORBIDDEN));
      }
    } catch (error) {
      this.failure.set(refusalOf(error, REVOKE_FORBIDDEN));
    } finally {
      this.pending.set(null);
    }
  }

  private async download(id: string): Promise<void> {
    this.failure.set(null);
    this.pending.set(id);
    try {
      const { data, error, response } = await PEER_CONFIG.fetch({
        path: { peerId: id },
        ...AS_TEXT,
      });
      const text = data as unknown;
      if (error !== undefined || typeof text !== 'string') {
        this.failure.set(networkAccessRefusal(error, response?.status, CONFIG_FORBIDDEN));
        return;
      }
      this.save(CONFIG_FILE, text);
    } finally {
      this.pending.set(null);
    }
  }

  /**
   * Hands `text` to the browser as a file download, through a `data:` link. Typed
   * `application/octet-stream`, not `text/plain`: Android Chrome appends `.txt` to a `text/plain`
   * download, and the WireGuard app then cannot import `qits.conf.txt` as it is.
   */
  private save(filename: string, text: string): void {
    const link = this.document.createElement('a');
    link.href = `data:application/octet-stream;charset=utf-8,${encodeURIComponent(text)}`;
    link.download = filename;
    link.rel = 'noopener';
    link.click();
  }
}

/**
 * Every download's file name. A WireGuard app names the tunnel after the file (wg-quick its
 * interface, at most 15 characters), so it is the platform's, not the device's: `qits`.
 */
const CONFIG_FILE = 'qits.conf';

/** The fields behind a device's values, by the network it is shown from. */
const MARKS = {
  old: {
    owner: { derived: ['ownerUserId'] },
    address: { derived: ['tunnelIp'] },
    lastSeen: { derived: ['status'] },
    hint: { derived: ['configCurrent', 'management', 'status'] },
    removal: { derived: ['name', 'management'] },
  },
  new: {
    owner: { derived: ['owner'] },
    address: { derived: ['address'] },
    lastSeen: { derived: ['lastSeenAt'] },
    hint: { derived: ['id'] },
    removal: { derived: ['name', 'managed'] },
  },
} as const;

/** Whether a list could not be read, at first or again. */
function failed(read: { status(): string; reloadError(): unknown }): boolean {
  return read.status() === 'error' || read.reloadError() !== undefined;
}

/**
 * Why a network did not take a device out, or null when it did. A 404 is "not there", which is what
 * was asked for; an answer that does not say it is `out` counts as a refusal.
 */
async function whyNot<T>(removal: Promise<T>, out: (answer: T) => boolean): Promise<string | null> {
  try {
    return out(await removal) ? null : networkAccessRefusal(undefined, 200, REVOKE_FORBIDDEN);
  } catch (error) {
    if (error instanceof QitsApiError && error.status === 404) return null;
    return error instanceof QitsApiError
      ? addDeviceRefusal(error.error, error.status, REMOVE_FORBIDDEN)
      : addDeviceRefusal(undefined, undefined);
  }
}

/** Why a mutation was refused, for a person: its `QitsApiError`'s status and body, else unreachable. */
function refusalOf(error: unknown, forbidden: string): string {
  return error instanceof QitsApiError
    ? networkAccessRefusal(error.error, error.status, forbidden)
    : networkAccessRefusal(undefined, undefined, forbidden);
}
