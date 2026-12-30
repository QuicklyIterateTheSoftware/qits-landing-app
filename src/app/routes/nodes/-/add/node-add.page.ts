import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  linkedSignal,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
} from '@qits/angular';
import { map } from 'rxjs';
import {
  LIFETIME,
  LIFETIMES,
  MEMORY,
  memoryOf,
  nameProblem,
  parsePublicIpv4Addresses,
  portOf,
  PUBLIC_ENDPOINT_PORT,
} from '$core/nodes/node-settings';
import { followChanged, readSettled } from '$core/events/live-changes';
import { followNodes, nodesRefresh } from '$core/nodes/nodes-live';
import {
  nodesRefusal,
  outsideUnavailable,
  refusedName,
  READ_FORBIDDEN,
  readForbidden,
} from '$core/nodes/nodes-refusals';
import type { JoinTokenAnswer, PublicEndpointInvitationAnswer } from '$core/nodes/nodes.consumes';
import {
  JOIN_TOKEN_CREATE,
  NODE_DELETE,
  NODE_LIST,
  PUBLIC_ENDPOINT_CREATE,
} from '$core/nodes/nodes.operations';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { TakeBackInvite } from '$patterns/nodes/take-back-invite/take-back-invite';
import { CopyText } from '$patterns/workspaces/copy-text/copy-text';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner } from '$ui/components/spinner/spinner';

const FIELD =
  'h-9 w-full min-w-0 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg';

/**
 * Adding a node, at `/nodes/-/add` (qits-5015; `-` is no node's name): name a new machine or choose a
 * node of the list, how long the invite is valid and the agent's memory limit, then copy the one line
 * that nodes-control answers and run it on the machine.
 *
 * A new machine needs nothing but its name (nodes-143, qits-5959): `create` makes the node and its
 * token together, or none of them. Why a name is refused is said at its field.
 *
 * The line carries the join token and is shown once. It is this page's state alone: never stored, never
 * in a URL, a log or a data mark, and gone with Done or on leaving. The app never composes it.
 *
 * The list is nodes-control's own. `?target=` names the node whose page led here.
 *
 * Staleness (qits-1270): nodes-control's live stream (`followNodes`), and `NODES_EVENTS` without it,
 * read the list again.
 */
@Component({
  selector: 'app-node-add-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    CopyText,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsExit,
    QitsField,
    Spinner,
    TakeBackInvite,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[48rem] px-4 pt-6 pb-12 md:px-6 md:pt-8">
      <app-page-layout title="Add a node">
        @if (made(); as invite) {
          <div class="grid gap-5" data-made>
            <p class="m-0 text-sm text-fg-soft">
              <strong class="text-fg">{{ invite.node.target }}</strong> can join once, until
              {{ minute(invite.expiresAt) }}.
            </p>
            <section aria-labelledby="line-heading">
              <h2 id="line-heading" class="m-0 mb-1 text-base font-semibold">
                Run this on the machine
              </h2>
              <p class="mt-0 mb-2 text-sm text-fg-soft">
                It installs the agent on Linux and joins the network. It needs root.
              </p>
              <p
                class="mt-0 mb-2 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
                role="note"
              >
                The line carries the token, so give it to nobody else. It is shown only now and
                stored nowhere. If it is lost, make another invite: that ends this one.
              </p>
              <app-copy-text
                [text]="invite.line"
                label="Copy"
                data-join-line
                data-qits-capture-redact
              />
            </section>
            <div class="flex flex-wrap items-start gap-2">
              <ui-action-button [action]="done" />
              <app-take-back-invite [node]="invite.node.target" (taken)="takenBack(invite)" />
            </div>
          </div>
        } @else if (madePublicEndpoint(); as invite) {
          <div class="grid gap-5" data-made-public-endpoint>
            <p class="m-0 text-sm text-fg-soft">
              <strong class="text-fg">{{ invite.node.target }}</strong> (public-endpoint) can be
              enrolled once, until {{ minute(invite.enrollExpiresAt) }} (public-ingress
              {{ invite.pinnedVersion }}).
            </p>
            <section aria-labelledby="pe-line-heading">
              <h2 id="pe-line-heading" class="m-0 mb-1 text-base font-semibold">
                @if (invite.line) {
                  Run this on the machine
                } @else {
                  Run these commands from your workstation (SSH fallback)
                }
              </h2>
              <p class="mt-0 mb-2 text-sm text-fg-soft">
                @if (invite.line) {
                  It installs the standalone public ingress on Linux without Docker, swarm or
                  WireGuard. It needs root.
                } @else {
                  Use this when no public ingress is running yet to serve the installer.
                }
              </p>
              <p
                class="mt-0 mb-2 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
                role="note"
              >
                The command carries a one-time enrollment secret, so give it to nobody else. It is
                shown only now and stored nowhere.
              </p>
              <app-copy-text
                [text]="invite.line ?? invite.sshFallback ?? ''"
                label="Copy"
                data-public-endpoint-line
                data-qits-capture-redact
              />
            </section>
            <div class="flex flex-wrap items-start gap-2">
              <ui-action-button [action]="done" />
            </div>
          </div>
        } @else if (forbidden()) {
          <p
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="alert"
          >
            {{ readForbiddenText }}
          </p>
        } @else {
          @if (back(); as revoked) {
            <div class="mt-0 mb-4 grid gap-2" role="status" data-taken-back>
              <div class="flex flex-wrap items-center gap-3">
                <p class="m-0 text-sm text-fg-soft">
                  The invite of {{ revoked.target }} is taken back.
                </p>
                @if (revoked.unjoined) {
                  <ui-action-button [action]="removeUnjoined()" />
                }
              </div>
              @if (deleteRefusal(); as text) {
                <p class="m-0 text-sm text-danger" role="alert">{{ text }}</p>
              }
            </div>
          } @else if (removed(); as target) {
            <p class="mt-0 mb-4 text-sm text-fg-soft" role="status" data-removed>
              {{ target }} is removed from the list.
            </p>
          }
          <ui-load-failure
            message="The nodes could not be read."
            [class.hidden]="state() !== 'error'"
            (retry)="nodes.reload()"
          />
          <ui-spinner [state]="state()" class="min-h-16" [class.hidden]="state() === 'error'">
            <fieldset class="m-0 mb-4 flex flex-wrap gap-4 border-0 p-0">
              <legend class="sr-only">Node type</legend>
              <label class="flex items-center gap-2 text-sm font-medium text-fg">
                <input
                  type="radio"
                  name="kind"
                  value="node"
                  class="size-4 accent-success"
                  [checked]="kind() === 'node'"
                  (change)="kind.set('node')"
                />
                Node
              </label>
              <label class="flex items-center gap-2 text-sm font-medium text-fg">
                <input
                  type="radio"
                  name="kind"
                  value="public-endpoint"
                  class="size-4 accent-success"
                  [checked]="kind() === 'public-endpoint'"
                  (change)="kind.set('public-endpoint')"
                />
                Public endpoint
              </label>
            </fieldset>
            @if (kind() === 'public-endpoint') {
              <form class="grid gap-4" (submit)="$event.preventDefault(); createPublicEndpoint()">
                <p class="m-0 text-sm text-fg-soft">
                  A public endpoint runs only the public ingress, without WireGuard, Docker or a
                  node agent. The platform connects to it over its management port.
                </p>
                <div class="grid gap-1">
                  <label class="grid gap-1 text-sm text-fg-soft">
                    Name of the public endpoint
                    <input
                      [class]="field"
                      name="pe-name"
                      type="text"
                      autocomplete="off"
                      autocapitalize="none"
                      spellcheck="false"
                      [attr.aria-describedby]="
                        peNameRefusal() ? 'pe-name-hint pe-name-refusal' : 'pe-name-hint'
                      "
                      [attr.aria-invalid]="peNameRefusal() ? true : null"
                      [value]="peName()"
                      (input)="setPeName(value($event))"
                    />
                  </label>
                  <p id="pe-name-hint" class="m-0 text-xs text-fg-muted">
                    Small letters, digits and hyphens, such as edge-eu.
                  </p>
                  @if (peNameRefusal(); as text) {
                    <p id="pe-name-refusal" class="m-0 text-sm text-danger" role="alert">
                      {{ text }}
                    </p>
                  }
                </div>
                <div class="grid gap-1">
                  <label class="grid gap-1 text-sm text-fg-soft">
                    Public IPv4 addresses
                    <input
                      [class]="field"
                      name="pe-addresses"
                      type="text"
                      autocomplete="off"
                      autocapitalize="none"
                      spellcheck="false"
                      placeholder="203.0.113.10"
                      [attr.aria-describedby]="
                        peAddressesRefusal()
                          ? 'pe-addresses-hint pe-addresses-refusal'
                          : 'pe-addresses-hint'
                      "
                      [attr.aria-invalid]="peAddressesRefusal() ? true : null"
                      [value]="peAddresses()"
                      (input)="setPeAddresses(value($event))"
                    />
                  </label>
                  <p id="pe-addresses-hint" class="m-0 text-xs text-fg-muted">
                    1 to 8 public IPv4 addresses, separated by spaces or commas.
                  </p>
                  @if (peAddressesRefusal(); as text) {
                    <p id="pe-addresses-refusal" class="m-0 text-sm text-danger" role="alert">
                      {{ text }}
                    </p>
                  }
                </div>
                <div class="grid gap-1">
                  <label class="flex items-start gap-2 text-sm text-fg">
                    <input
                      type="checkbox"
                      name="pe-outside"
                      class="mt-0.5 size-4 shrink-0 accent-success"
                      [checked]="peOutside()"
                      [attr.aria-describedby]="peOutsideRefusal() ? 'pe-outside-refusal' : null"
                      (change)="setPeOutside($event)"
                    />
                    Download the installer from the platform (uncheck for SSH fallback)
                  </label>
                  @if (peOutsideRefusal(); as text) {
                    <p id="pe-outside-refusal" class="m-0 pl-6 text-sm text-danger" role="alert">
                      {{ text }}
                    </p>
                  }
                </div>
                <div class="grid gap-4 sm:grid-cols-2">
                  <label class="grid gap-1 text-sm text-fg-soft">
                    The enrollment is valid for
                    <select
                      [class]="field"
                      name="pe-lifetime"
                      (change)="peLifetime.set(+value($event))"
                    >
                      @for (choice of lifetimes; track choice.minutes) {
                        <option
                          [value]="choice.minutes"
                          [selected]="choice.minutes === peLifetime()"
                        >
                          {{ choice.label }}
                        </option>
                      }
                    </select>
                  </label>
                  <label class="grid gap-1 text-sm text-fg-soft">
                    Management port
                    <input
                      [class]="field"
                      name="pe-port"
                      type="text"
                      inputmode="numeric"
                      autocomplete="off"
                      [value]="pePort()"
                      (input)="pePort.set(value($event))"
                    />
                  </label>
                </div>
                @if (peRefusal(); as text) {
                  <p class="m-0 text-sm text-danger" role="alert">{{ text }}</p>
                }
                <div class="flex flex-wrap items-center gap-3">
                  <ui-action-button [action]="addingPublicEndpoint()" />
                  <a class="text-sm text-accent" [qitsExit]="leaving.overview"
                    >Back to the overview</a
                  >
                </div>
              </form>
            } @else {
              <form class="grid gap-4" (submit)="$event.preventDefault(); invite()">
                <p class="m-0 text-sm text-fg-soft">
                  A node is a machine in the private network. The invite works once, for this
                  machine only. Another one for the same node ends it, if it is unused.
                </p>
                <label class="grid gap-1 text-sm text-fg-soft">
                  Machine
                  <select [class]="field" name="target" (change)="target.set(value($event))">
                    <option value="" [selected]="target() === ''">A new machine</option>
                    @for (node of targets(); track node.target) {
                      <option
                        [value]="node.target"
                        [selected]="node.target === target()"
                        [qitsEntity]="node"
                        entityKey="target"
                        [entitySource]="nodes"
                        [fieldOf]="node"
                        [qitsField]="{ derived: ['target', 'joinedAt'] }"
                      >
                        {{ node.target }}{{ node.joinedAt ? ' (joined)' : '' }}
                      </option>
                    }
                  </select>
                </label>
                @if (target() === '') {
                  <div class="grid gap-1">
                    <label class="grid gap-1 text-sm text-fg-soft">
                      Name of the machine
                      <input
                        [class]="field"
                        name="name"
                        type="text"
                        autocomplete="off"
                        autocapitalize="none"
                        spellcheck="false"
                        [attr.aria-describedby]="
                          nameRefusal() ? 'name-hint name-refusal' : 'name-hint'
                        "
                        [attr.aria-invalid]="nameRefusal() ? true : null"
                        [value]="name()"
                        (input)="setName(value($event))"
                      />
                    </label>
                    <p id="name-hint" class="m-0 text-xs text-fg-muted">
                      Small letters, digits and hyphens, such as build-box.
                    </p>
                    @if (nameRefusal(); as text) {
                      <p id="name-refusal" class="m-0 text-sm text-danger" role="alert">
                        {{ text }}
                      </p>
                    }
                  </div>
                }
                @if (rejoining()) {
                  <p class="m-0 text-sm text-warning-strong" data-rejoin>
                    This node has a machine already. When another one joins with the new invite, it
                    takes the place of the one there now, which loses its connection.
                  </p>
                }
                <div class="grid gap-1">
                  <label class="flex items-start gap-2 text-sm text-fg">
                    <input
                      type="checkbox"
                      name="outside"
                      class="mt-0.5 size-4 shrink-0 accent-success"
                      [checked]="outside()"
                      [attr.aria-describedby]="outsideRefusal() ? 'outside-refusal' : null"
                      (change)="setOutside($event)"
                    />
                    This machine is outside: it has no way to the private network
                  </label>
                  @if (outsideRefusal(); as text) {
                    <p id="outside-refusal" class="m-0 pl-6 text-sm text-danger" role="alert">
                      {{ text }}
                    </p>
                  }
                </div>
                <div class="grid gap-4 sm:grid-cols-2">
                  <label class="grid gap-1 text-sm text-fg-soft">
                    The invite is valid for
                    <select [class]="field" name="lifetime" (change)="lifetime.set(+value($event))">
                      @for (choice of lifetimes; track choice.minutes) {
                        <option [value]="choice.minutes" [selected]="choice.minutes === lifetime()">
                          {{ choice.label }}
                        </option>
                      }
                    </select>
                  </label>
                  <label class="grid gap-1 text-sm text-fg-soft">
                    Memory limit of the agent, in MB
                    <input
                      [class]="field"
                      name="memory"
                      type="text"
                      inputmode="numeric"
                      autocomplete="off"
                      [value]="memory()"
                      (input)="memory.set(value($event))"
                    />
                  </label>
                </div>
                <p class="m-0 text-xs text-fg-muted">
                  {{ limits.min }} to {{ limits.max }} MB. It can be changed later on the node’s
                  page.
                </p>
                @if (refusal(); as text) {
                  <p class="m-0 text-sm text-danger" role="alert">{{ text }}</p>
                }
                <div class="flex flex-wrap items-center gap-3">
                  <ui-action-button [action]="inviting()" />
                  <a class="text-sm text-accent" [qitsExit]="leaving.overview"
                    >Back to the overview</a
                  >
                </div>
              </form>
            }
          </ui-spinner>
        }
      </app-page-layout>
    </div>
  `,
})
export class NodeAddPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly live = followNodes();

  protected readonly leaving = outcomes('leave-add-node', { overview: exit('nodes') });

  protected readonly field = FIELD;
  protected readonly lifetimes = LIFETIMES;
  protected readonly limits = MEMORY;
  protected readonly minute = utcMinute;
  protected readonly value = (event: Event) =>
    (event.target as HTMLInputElement | HTMLSelectElement).value;

  protected readonly nodes = qitsResource(
    readSettled(NODE_LIST, this.live),
    () => (this.browser ? {} : undefined),
    {
      refreshOn: nodesRefresh(this.live),
    },
  );
  protected readonly state = computed(() => loadState(this.nodes));
  protected readonly forbidden = computed(() => readForbidden(this.nodes));
  protected readonly readForbiddenText = READ_FORBIDDEN;

  /** Every ordinary node, those that have not joined first. */
  protected readonly targets = computed(() =>
    [...(this.nodes.hasValue() ? (this.nodes.value() ?? []) : [])]
      .filter((node) => node.kind !== 'public-endpoint')
      .sort((a, b) => Number(!!a.joinedAt) - Number(!!b.joinedAt)),
  );

  private readonly route = inject(ActivatedRoute);
  private readonly asked = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('target') ?? '')),
    { initialValue: '' },
  );
  private readonly askedKind = toSignal(
    this.route.queryParamMap.pipe(
      map((params): 'node' | 'public-endpoint' =>
        params.get('kind') === 'public-endpoint' ? 'public-endpoint' : 'node',
      ),
    ),
    { initialValue: 'node' as const },
  );
  /** Whether the form adds an ordinary WireGuard node or a standalone public endpoint. */
  protected readonly kind = linkedSignal<'node' | 'public-endpoint'>(() => this.askedKind());
  /**
   * The chosen node: the one the address names, once it is listed; empty for a new machine. A read again
   * keeps the choice.
   */
  protected readonly target = linkedSignal<{ asked: string; listed: readonly string[] }, string>({
    source: () => ({ asked: this.asked(), listed: this.targets().map(({ target }) => target) }),
    computation: ({ asked, listed }, previous) => {
      const chosen = previous?.source.asked === asked && previous.value ? previous.value : asked;
      return listed.includes(chosen) ? chosen : '';
    },
  });
  /** The name of a new machine, as typed. */
  protected readonly name = signal('');
  /** Why that name cannot be, at its field. */
  protected readonly nameRefusal = signal<string | null>(null);
  protected readonly rejoining = computed(
    () => !!this.targets().find(({ target }) => target === this.target())?.joinedAt,
  );
  protected readonly lifetime = signal<number>(LIFETIME);
  protected readonly memory = signal(String(MEMORY.standard));

  private readonly creating = qitsMutation(JOIN_TOKEN_CREATE);
  private readonly creatingPublicEndpoint = qitsMutation(PUBLIC_ENDPOINT_CREATE);
  private readonly deleting = qitsMutation(NODE_DELETE);
  private readonly pending = signal(false);
  private readonly pePending = signal(false);
  private readonly deletePending = signal(false);
  protected readonly refusal = signal<string | null>(null);
  protected readonly deleteRefusal = signal<string | null>(null);
  /** Whether the machine has no way to the private network, so its line uses the public address. */
  protected readonly outside = signal(false);
  /** Why no machine outside can join now, in the service's words. */
  protected readonly outsideRefusal = signal<string | null>(null);
  /** The invite just made, whose line carries its token, until Done or leaving the page. */
  protected readonly made = signal<JoinTokenAnswer | null>(null);
  /** The public-endpoint invitation just made, until Done or leaving the page. */
  protected readonly madePublicEndpoint = signal<PublicEndpointInvitationAnswer | null>(null);
  /** Public-endpoint form fields. */
  protected readonly peName = signal('');
  protected readonly peNameRefusal = signal<string | null>(null);
  protected readonly peAddresses = signal('');
  protected readonly peAddressesRefusal = signal<string | null>(null);
  protected readonly peOutside = signal(true);
  protected readonly peOutsideRefusal = signal<string | null>(null);
  protected readonly peLifetime = signal<number>(LIFETIME);
  protected readonly pePort = signal(String(PUBLIC_ENDPOINT_PORT));
  protected readonly peRefusal = signal<string | null>(null);
  /** The node whose invite was just taken back, and whether it has never joined. */
  protected readonly back = signal<{ target: string; unjoined: boolean } | null>(null);
  /** The unjoined node just removed from the list. */
  protected readonly removed = signal<string | null>(null);

  protected readonly removeUnjoined = computed((): Action => {
    const target = this.back()?.target ?? '';
    return {
      label: this.deletePending() ? 'Removing…' : `Remove ${target} from the list`,
      variant: 'muted',
      disabled: this.deletePending(),
      callback: () => void this.removeFromList(),
    };
  });

  protected readonly inviting = computed((): Action => ({
    label: this.pending() ? 'Making the invite…' : 'Make the invite',
    variant: 'success',
    disabled: this.pending(),
    callback: () => void this.invite(),
  }));
  protected readonly addingPublicEndpoint = computed((): Action => ({
    label: this.pePending() ? 'Adding public endpoint…' : 'Add public endpoint',
    variant: 'success',
    disabled: this.pePending(),
    callback: () => void this.createPublicEndpoint(),
  }));
  protected readonly done: Action = {
    label: 'Done',
    variant: 'success',
    callback: () => {
      this.made.set(null);
      this.madePublicEndpoint.set(null);
      void this.leaving.overview.go();
    },
    outcomes: [this.leaving.overview],
  };

  constructor() {
    followChanged(this.live, this.nodes);
    inject(DestroyRef).onDestroy(() => {
      this.made.set(null);
      this.madePublicEndpoint.set(null);
    });
  }

  protected setName(name: string): void {
    this.name.set(name);
    this.nameRefusal.set(null);
  }

  protected setOutside(event: Event): void {
    this.outside.set((event.target as HTMLInputElement).checked);
    this.outsideRefusal.set(null);
  }

  protected setPeName(name: string): void {
    this.peName.set(name);
    this.peNameRefusal.set(null);
  }

  protected setPeAddresses(addresses: string): void {
    this.peAddresses.set(addresses);
    this.peAddressesRefusal.set(null);
  }

  protected setPeOutside(event: Event): void {
    this.peOutside.set((event.target as HTMLInputElement).checked);
    this.peOutsideRefusal.set(null);
  }

  protected takenBack(invite: JoinTokenAnswer): void {
    const joined = !!this.targets().find(({ target }) => target === invite.node.target)?.joinedAt;
    this.made.set(null);
    this.back.set({ target: invite.node.target, unjoined: !joined });
    this.removed.set(null);
    this.deleteRefusal.set(null);
    this.nodes.reload();
  }

  private async removeFromList(): Promise<void> {
    const target = this.back()?.target;
    if (!target || this.deletePending()) return;
    this.deleteRefusal.set(null);
    this.deletePending.set(true);
    try {
      await this.deleting.run({ path: { node: target } });
      this.back.set(null);
      this.removed.set(target);
      if (this.target() === target) this.target.set('');
      this.nodes.reload();
    } catch (error) {
      this.deleteRefusal.set(nodesRefusal(error));
    } finally {
      this.deletePending.set(false);
    }
  }

  protected async createPublicEndpoint(): Promise<void> {
    if (this.pePending()) return;
    const name = this.peName().trim();
    const badName = nameProblem(name);
    this.peNameRefusal.set(badName);
    const parsedAddresses = parsePublicIpv4Addresses(this.peAddresses());
    this.peAddressesRefusal.set('problem' in parsedAddresses ? parsedAddresses.problem : null);
    if (badName || 'problem' in parsedAddresses) return;
    const managementPort = portOf(this.pePort());
    if (managementPort === null) {
      this.peRefusal.set('The management port is a number from 1 to 65535.');
      return;
    }
    this.peRefusal.set(null);
    this.peOutsideRefusal.set(null);
    this.pePending.set(true);
    try {
      const made = await this.creatingPublicEndpoint.run({
        body: {
          name,
          addresses: [...parsedAddresses.value],
          managementPort,
          ttlMinutes: this.peLifetime(),
          outside: this.peOutside(),
        },
      });
      if (made?.line || made?.sshFallback) {
        this.madePublicEndpoint.set(made);
        this.setPeName('');
        this.setPeAddresses('');
      } else {
        this.peRefusal.set('The control service of the nodes answered no command to run.');
      }
    } catch (error) {
      const nameError = refusedName(error);
      if (nameError) this.peNameRefusal.set(nameError);
      else
        (outsideUnavailable(error) ? this.peOutsideRefusal : this.peRefusal).set(
          nodesRefusal(error),
        );
    } finally {
      this.pePending.set(false);
    }
  }

  protected async invite(): Promise<void> {
    if (this.pending()) return;
    const chosen = this.target();
    const target = chosen || this.name().trim();
    this.nameRefusal.set(chosen ? null : nameProblem(target));
    if (this.nameRefusal()) return;
    const memoryLimitMb = memoryOf(this.memory());
    if (memoryLimitMb === null) {
      this.refusal.set(`The memory limit is a number of MB from ${MEMORY.min} to ${MEMORY.max}.`);
      return;
    }
    this.refusal.set(null);
    this.outsideRefusal.set(null);
    this.back.set(null);
    this.removed.set(null);
    this.deleteRefusal.set(null);
    this.pending.set(true);
    try {
      const made = await this.creating.run({
        body: {
          target,
          ...(chosen ? {} : { create: true }),
          ttlMinutes: this.lifetime(),
          memoryLimitMb,
          ...(this.outside() ? { outside: true } : {}),
        },
      });
      if (made?.line) {
        this.made.set(made);
        // The node is there from now on, so another invite is for that one.
        this.target.set(target);
        this.setName('');
      } else this.refusal.set('The control service of the nodes answered no line to run.');
    } catch (error) {
      const name = chosen ? null : refusedName(error);
      if (name) this.nameRefusal.set(name);
      else
        (outsideUnavailable(error) ? this.outsideRefusal : this.refusal).set(nodesRefusal(error));
    } finally {
      this.pending.set(false);
    }
  }
}
