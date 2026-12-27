import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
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
  filterPeers,
  isDeviceName,
  managementOf,
  networkAccessRefusal,
  PEER_FILTERS,
  PEER_LISTS,
  peersOf,
  REVOKE_FORBIDDEN,
  type PeerFilter,
  type PeerManagement,
} from '$core/network-access/peers';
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
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** The line that connects this machine: the companion container, through the CLI. */
export const CONNECT_COMMAND = 'qits network-access up';

/** The companion's PAC URL, host-side (qits-network-access-service `proxy.go`, default port). */
export const PAC_URL = 'http://127.0.0.1:47813/proxy.pac';

/** Each filter's button label. */
const FILTER_LABELS: Readonly<Record<PeerFilter, string>> = {
  all: 'All',
  mine: 'Mine',
  revoked: 'Revoked',
};

/** A peer's status, as a chip's tone. */
function statusTone(status: string | undefined): ChipTone {
  switch (status) {
    case 'ACTIVE':
      return 'ok';
    case 'REVOKED':
      return 'failed';
    default:
      return 'neutral';
  }
}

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
  readonly tunnelIp: string;
  readonly config: string;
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
 * - The peers (`peers`, `PEER_LIST`) in three lists, never merged (qits-3503): platform managed
 *   (nodes), qits clients and managed by hand (`PEER_LISTS`, by `management`). Each row: name,
 *   tunnel IP, owner (a DEVICE's user, a NODE's joined node, `nodes`, `NODE_LIST`), status, config
 *   state (current or not, and who brings it up to date: only a row managed by hand asks a person
 *   to download it again) and created, newest first. The filters All and Revoked narrow every
 *   list; Mine reads the visitor's own peers (`mine`, `PEER_LIST` with `owner=me`), from its first
 *   choosing on.
 * - Revoke on an ACTIVE row asks first ("Confirm revoke?"), then `revoking` (`PEER_REVOKE`), which
 *   reads the lists again; a refusal shows under the table in the service's terms (a 403: the
 *   visitor's credential may not revoke peers).
 * - Download WireGuard config on an ACTIVE row managed by hand reads the peer's `wg-quick` text
 *   (`PEER_CONFIG`'s `fetch`: a read on a press, not something the pane shows) and saves it as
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
 * What it shows carries the data marks (qits-2141): each row its peer (`qitsEntity` by `id`, its
 * source the list the filter reads), the edge card its edge (by `publicKey`), each value its field
 * or the fields it is derived from (`qitsField`). A NODE's owner joins `nodes` to the peer, which
 * no mark can say: it is marked derived from the peer's own fields.
 *
 * Staleness (qits-1270): none yet. qits-network-access sends no domain event, so the pane reads
 * again only after its own revoke or add, and on Retry.
 */
@Component({
  selector: 'app-network-access-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    Chip,
    CopyText,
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
          The peers on the platform’s private network, newest first, in three lists by who keeps
          each one’s config up to date.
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
            a row managed by hand, gives its <code>wg-quick</code> file without the key; put your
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
            tunnel and clear Persistent keepalive, or revoke the device and add it again. On Linux,
            delete the <code>PersistentKeepalive</code> line from <code>qits.conf</code>.
          </p>
          @if (added(); as device) {
            <div data-device-config>
              <p class="mt-0 mb-2 text-sm text-fg-soft">
                <strong class="text-fg">{{ device.name }}</strong> is added at
                <code>{{ device.tunnelIp }}</code
                >. Scan the QR code with the WireGuard app, or download the file and import it.
              </p>
              <p
                class="mt-0 mb-3 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
                role="note"
              >
                This config holds the device’s private key. It is shown once and stored nowhere:
                once you close it, it is gone. If it is lost, revoke this device and add it again.
              </p>
              <div class="grid gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
                <ui-qr-code
                  class="w-64 max-w-full"
                  [text]="device.config"
                  [label]="'WireGuard config of ' + device.name"
                />
                <div class="min-w-0">
                  <app-copy-text [text]="device.config" label="Copy" />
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
              <p class="mt-2 mb-0 text-xs text-fg-muted" data-add-blocked>{{ why }}</p>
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

        <div class="mb-3 flex flex-wrap gap-1" role="group" aria-label="Filter peers">
          @for (option of filters; track option) {
            <button
              type="button"
              class="cursor-pointer rounded-md border border-line-strong bg-surface px-3 py-1 text-sm text-fg-soft hover:bg-surface-muted aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent"
              [attr.aria-pressed]="filter() === option"
              [attr.data-qits-state]="'peers-' + option"
              (click)="choose(option)"
            >
              {{ filterLabel(option) }}
            </button>
          }
        </div>

        <ui-load-failure
          message="The peers could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="retry()"
        />
        <ui-spinner [state]="state()" class="min-h-32" [class.hidden]="state() === 'error'">
          @for (list of lists; track list.management) {
            <section
              class="mb-6"
              [attr.aria-labelledby]="'peers-' + list.management"
              [attr.data-peer-list]="list.management"
            >
              <h2
                [id]="'peers-' + list.management"
                class="m-0 mb-1 text-base font-semibold text-fg"
              >
                {{ list.heading }}
              </h2>
              <p class="mt-0 mb-2 text-xs text-fg-muted">{{ list.note }}</p>
              @let peers = grouped()[list.management];
              @if (peers) {
                @if (peers.length > 0) {
                  <div class="relative overflow-x-auto">
                    <table
                      class="w-full border-collapse text-left text-sm"
                      [attr.aria-label]="list.heading"
                    >
                      <thead>
                        <tr class="border-b border-line text-xs text-fg-muted">
                          <th class="py-1.5 pr-3 font-semibold">Name</th>
                          <th class="py-1.5 pr-3 font-semibold">Tunnel IP</th>
                          <th class="py-1.5 pr-3 font-semibold">Owner</th>
                          <th class="py-1.5 pr-3 font-semibold">Status</th>
                          <th class="py-1.5 pr-3 font-semibold">Config</th>
                          <th class="py-1.5 pr-3 font-semibold">Created</th>
                          <th class="py-1.5 font-semibold"><span class="sr-only">Actions</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (peer of peers; track peer.id) {
                          <tr
                            class="border-b border-line-subtle align-top"
                            [attr.data-peer]="peer.id"
                            [qitsEntity]="peer"
                            entityKey="id"
                            [entitySource]="listRead()"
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
                              [qitsField]="{ derived: ['kind', 'ownerUserId', 'id', 'name'] }"
                            >
                              {{ owner(peer) }}
                            </td>
                            <td class="py-1.5 pr-3">
                              <ui-chip
                                [label]="statusLabel(peer)"
                                [tone]="tone(peer)"
                                [fieldOf]="peer"
                                [qitsField]="{ derived: ['status'] }"
                              />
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
                                @if (config.hint) {
                                  <p class="mt-1 mb-0 text-xs text-fg-muted" data-config-hint>
                                    {{ config.hint }}
                                  </p>
                                }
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
                              <div class="flex flex-wrap justify-end gap-1">
                                @if (downloadable(peer)) {
                                  <ui-action-button
                                    [action]="downloadAction(peer)"
                                    [fieldOf]="peer"
                                    [qitsField]="{ derived: ['id', 'name'] }"
                                  />
                                }
                                @if (peer.status === 'ACTIVE') {
                                  <ui-action-button
                                    [action]="revokeAction(peer)"
                                    [fieldOf]="peer"
                                    [qitsField]="{ derived: ['id'] }"
                                  />
                                  @if (confirming() === peer.id) {
                                    <ui-action-button [action]="cancel" />
                                  }
                                }
                              </div>
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                } @else {
                  <p class="m-0 px-3 py-4 text-sm text-fg-muted" data-no-peers>
                    No peers match this filter.
                  </p>
                }
              }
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
  protected readonly lists = PEER_LISTS;
  protected readonly filter = signal<PeerFilter>('all');
  /** The row whose Revoke waits for its confirmation. */
  protected readonly confirming = signal<string | null>(null);
  /** The row whose revoke or download is in flight. */
  protected readonly pending = signal<string | null>(null);
  /** Why the last revoke or download was refused. */
  protected readonly failure = signal<string | null>(null);
  /** Whether Mine was chosen once: its read starts then, and stays. */
  private readonly mineAsked = signal(false);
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

  /** Every peer. */
  protected readonly peers = qitsResource(PEER_LIST, () => (this.browser ? {} : undefined));

  /** The visitor's own peers (`owner=me`), once Mine was chosen. */
  protected readonly mine = qitsResource(PEER_LIST, () =>
    this.browser && this.mineAsked() ? { query: { owner: 'me' } } : undefined,
  );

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

  /** Adds a device peer, then reads the lists again, so its row shows. */
  private readonly creating = qitsMutation(PEER_CREATE, {
    affects: () => [this.peers, this.mine],
  });

  /** Makes a link that connects a device; no read shows it. */
  private readonly linking = qitsMutation(DEVICE_LINK, { affects: () => [] });

  /** Revokes a peer, then reads the lists again. */
  private readonly revoking = qitsMutation(PEER_REVOKE, {
    affects: () => [this.peers, this.nodes, this.mine],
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
   * connect with, so it waits for one.
   */
  protected readonly addBlocked = computed((): string | null => {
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
      if (device) this.save(CONFIG_FILE, device.config);
    },
  };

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
    // Leaving the page drops a config or a link still shown.
    inject(DestroyRef).onDestroy(() => {
      this.added.set(null);
      this.link.set(null);
    });
  }

  protected readonly edgeEntry = computed(() =>
    this.edgeRead.hasValue() ? this.edgeRead.value() : undefined,
  );

  /** The read the filter shows: Mine's own, else every peer. */
  protected readonly listRead = computed((): QitsResourceRef<readonly PeerEntry[]> =>
    this.filter() === 'mine' ? this.mine : this.peers,
  );

  protected readonly state = computed((): LoadState => loadState(this.listRead()));

  protected readonly shown = computed((): readonly PeerEntry[] => {
    const filter = this.filter();
    if (filter === 'mine') return this.mine.hasValue() ? (this.mine.value() ?? []) : [];
    return filterPeers(this.peers.hasValue() ? (this.peers.value() ?? []) : [], filter);
  });

  /** The shown peers, by list. */
  protected readonly grouped = computed(
    (): Readonly<Record<PeerManagement, readonly PeerEntry[]>> => {
      const shown = this.shown();
      return {
        PLATFORM: peersOf(shown, 'PLATFORM'),
        CLIENT: peersOf(shown, 'CLIENT'),
        MANUAL: peersOf(shown, 'MANUAL'),
      };
    },
  );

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
    if (filter === 'mine') this.mineAsked.set(true);
  }

  protected statusLabel(peer: PeerEntry): string {
    return (peer.status ?? '').toLowerCase();
  }

  protected tone(peer: PeerEntry): ChipTone {
    return statusTone(peer.status);
  }

  /** A DEVICE's owner, a NODE's joined node (its own name while the nodes are not read). */
  protected owner(peer: PeerEntry): string {
    if (peer.kind === 'NODE') return this.nodeNames().get(peer.id ?? '') ?? peer.name ?? '';
    return peer.ownerUserId ?? '';
  }

  /** Only a peer managed by hand downloads its config: the CLI and the runners fetch their own. */
  protected downloadable(peer: PeerEntry): boolean {
    return managementOf(peer) === 'MANUAL' && peer.status === 'ACTIVE';
  }

  protected downloadAction(peer: PeerEntry): Action {
    return {
      label: 'Download WireGuard config',
      variant: 'muted',
      disabled: this.pending() !== null,
      callback: () => void this.download(peer),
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

  /** Reads again what failed: Mine's list, or every peer, the nodes and the edge (not a 404). */
  protected retry(): void {
    const failed = (read: { status(): string }) => read.status() === 'error';
    if (this.filter() === 'mine') {
      if (failed(this.mine)) this.mine.reload();
      return;
    }
    if (failed(this.peers)) this.peers.reload();
    if (failed(this.nodes)) this.nodes.reload();
    if (this.edge().status === 'error') this.edgeRead.reload();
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
      let peer;
      try {
        peer = asCreatedPeer(
          await this.creating.run({ body: { name, publicKey: keys.publicKey } }),
        );
      } catch (error) {
        this.addFailure.set(
          error instanceof QitsApiError
            ? addDeviceRefusal(error.error, error.status)
            : addDeviceRefusal(undefined, undefined),
        );
        return;
      }
      const shownName = peer?.name || name;
      const config = peer?.id
        ? await PEER_APP_CONFIG.fetch({ path: { peerId: peer.id }, ...AS_TEXT }).catch(
            () => undefined,
          )
        : undefined;
      const text = config?.data as unknown;
      if (!config || config.error !== undefined || typeof text !== 'string') {
        this.addFailure.set(
          `${shownName} was added, but its config could not be read, and its private key is gone ` +
            'with it. Revoke it and add it again.',
        );
        return;
      }
      this.name.set('');
      this.added.set({
        name: shownName,
        tunnelIp: peer?.tunnelIp ?? '',
        config: withPrivateKey(text, keys.privateKey),
      });
    } finally {
      this.adding.set(false);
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

  private async download(peer: PeerEntry): Promise<void> {
    const id = peer.id;
    if (!id) return;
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

/** Why a mutation was refused, for a person: its `QitsApiError`'s status and body, else unreachable. */
function refusalOf(error: unknown, forbidden: string): string {
  return error instanceof QitsApiError
    ? networkAccessRefusal(error.error, error.status, forbidden)
    : networkAccessRefusal(undefined, undefined, forbidden);
}
