import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { QitsEntity, QitsField, qitsMutation } from '@qits/angular';
import {
  describeConflict,
  parseSwarmSubnet,
  refusedConflicts,
  type SwarmSubnetInput,
  swarmSubnetLabel,
  switchBlocker,
  switchLabel,
} from '$core/nodes/node-subnets';
import { NodeSubnetsRead } from '$core/nodes/node-subnets-read';
import { nodesRefusal } from '$core/nodes/nodes-refusals';
import type { NodeSubnetsEntry, SubnetConflictEntry } from '$core/nodes/nodes.consumes';
import { NODE_SWARM_CREATE, SWARM_SUBNET_PUT } from '$core/nodes/nodes.operations';
import { utcMinute } from '$core/projects/release-requests';
import { SubnetConflicts } from '$patterns/nodes/subnet-conflicts/subnet-conflicts';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { type LoadState, Spinner } from '$ui/components/spinner/spinner';

/** The two fields as they are typed. */
interface Draft {
  readonly subnet: string;
  readonly networkSize: string;
}

const FIELD =
  'h-9 w-full min-w-0 rounded-md border border-line-strong bg-surface px-2 font-mono text-sm text-fg';

const valueOf = (event: Event) => (event.target as HTMLInputElement).value;

/**
 * A joined node's Docker subnets (qits-5336, nodes-control's contract §18): the range of its swarm, its
 * Docker networks and the conflicts it is in. While it is in no swarm also the two steps to one of its
 * own: a subnet saved for it (`SWARM_SUBNET_PUT`), which changes nothing on the node, and the switch
 * (`NODE_SWARM_CREATE`), which cannot be undone from here.
 *
 * - The fields show what is saved, else the suggested subnet, until a person types: what is typed stays
 *   when the subnets are read again, and is given up only once it is saved.
 * - The switch uses what is saved, so it waits while the fields differ from that, and while the last
 *   read failed, as something else may be saved by now.
 * - It is asked first, with the saved subnet in words. The question is taken back as soon as another
 *   subnet is saved or the switch is not possible any more: nobody confirms what they did not read.
 * - The service decides: a conflicting subnet is stored too, and each refusal is said in its words.
 *
 * It reads nothing itself: the page provides `NodeSubnetsRead`, whose comment says what keeps it fresh.
 * Each write reads it again, a refused one too. Between a write and that read the answer of the write
 * is shown.
 */
@Component({
  selector: 'app-node-subnets',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, EmptyText, QitsEntity, QitsField, Spinner, SubnetConflicts],
  host: { class: 'block' },
  template: `
    <section aria-labelledby="subnets-heading">
      <h2 id="subnets-heading" class="m-0 mb-2 text-base font-semibold">Subnets</h2>
      @if (subnets.problem(); as problem) {
        <p class="mt-0 mb-2 text-sm text-warning-strong" role="status" data-subnets-problem>
          {{ problem }}
        </p>
      }
      @if (current(); as shown) {
        <div
          class="grid gap-5"
          [qitsEntity]="shown.node"
          entityKey="target"
          [entitySource]="subnets.resource"
        >
          @if (conflicts().length) {
            <div
              class="max-w-[45rem] rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm"
              data-conflicts
            >
              <p class="m-0 font-semibold text-danger-strong">Subnet conflict</p>
              <app-subnet-conflicts
                class="mt-1 text-danger-strong"
                label="Subnet conflicts"
                [conflicts]="conflicts()"
              />
            </div>
          }

          @if (shown.state === 'missing') {
            <p
              class="m-0 text-sm text-fg-muted"
              [fieldOf]="shown"
              qitsField="state"
              data-subnets-missing
            >
              Its agent has not reported its subnets.
            </p>
          } @else {
            <div>
              @if (shown.state === 'out-of-date') {
                <p
                  class="mt-0 mb-2 text-sm text-warning-strong italic"
                  [fieldOf]="shown"
                  [qitsField]="{ derived: ['state', 'reportedAt'] }"
                  data-as-of
                >
                  Out of date: as of
                  {{ minute(shown.reportedAt ?? undefined) || 'an unknown time' }}
                </p>
              }
              <dl class="m-0 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_minmax(0,1fr)]">
                <dt class="text-fg-muted">Swarm</dt>
                <dd
                  class="m-0 wrap-anywhere"
                  [fieldOf]="shown"
                  [qitsField]="{ derived: ['swarm.subnets', 'swarmState', 'state'] }"
                  data-swarm
                >
                  {{ swarmSubnet(shown) }}
                </dd>
                @if (shown.swarm; as swarm) {
                  <dt class="text-fg-muted">Size of each network</dt>
                  <dd
                    class="m-0"
                    [fieldOf]="shown"
                    [qitsField]="{ derived: ['swarm.networkSize'] }"
                    data-network-size
                  >
                    {{ swarm.networkSize === null ? 'not known' : '/' + swarm.networkSize }}
                  </dd>
                }
              </dl>

              <h3 class="mt-4 mb-1 text-sm font-semibold">Docker networks</h3>
              @if (shown.networks.length) {
                <div class="overflow-x-auto">
                  <table
                    class="border-collapse text-left text-sm tabular-nums"
                    aria-label="Docker networks"
                  >
                    <thead class="text-xs text-fg-muted">
                      <tr>
                        <th scope="col" class="py-1 pr-6 font-normal">Name</th>
                        <th scope="col" class="py-1 pr-6 font-normal">Driver</th>
                        <th scope="col" class="py-1 font-normal">Subnets</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (network of shown.networks; track $index) {
                        <tr
                          class="border-t border-line-subtle align-top"
                          [attr.data-network]="network.name"
                          [qitsEntity]="network"
                          entityKey="name"
                        >
                          <th
                            scope="row"
                            class="min-w-24 py-1 pr-6 font-mono font-normal wrap-anywhere"
                            [fieldOf]="network"
                            qitsField="name"
                          >
                            {{ network.name }}
                          </th>
                          <td class="py-1 pr-6" [fieldOf]="network" qitsField="driver">
                            {{ network.driver }}
                          </td>
                          <td
                            class="py-1"
                            [fieldOf]="network"
                            [qitsField]="{ derived: ['subnets'] }"
                          >
                            @for (subnet of network.subnets; track $index) {
                              <span class="block font-mono">{{ subnet }}</span>
                            } @empty {
                              <span class="text-fg-muted">no subnet</span>
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <p uiEmptyText="loaded" class="m-0 text-sm text-fg-muted">
                  It has no Docker network.
                </p>
              }
            </div>
          }

          @if (!inSwarm()) {
            <div>
              <h3 class="m-0 text-sm font-semibold">Subnet for a new swarm</h3>
              <p class="mt-0 mb-2 max-w-[45rem] text-xs text-fg-muted">
                It is only saved for a new swarm and changes nothing on the node yet. Only an
                administrator may save it, and switch the node.
              </p>
              <div class="flex flex-wrap items-end gap-3" role="group" aria-label="New swarm">
                <label class="grid w-52 gap-1 text-sm text-fg-soft">
                  Subnet
                  <input
                    [class]="field"
                    name="subnet"
                    type="text"
                    autocomplete="off"
                    spellcheck="false"
                    placeholder="172.16.0.0/20"
                    [value]="fields().subnet"
                    [disabled]="saving()"
                    [fieldOf]="shown"
                    [qitsField]="{ derived: ['setting.subnet'] }"
                    (input)="type({ subnet: value($event) })"
                    (keydown.enter)="save()"
                  />
                </label>
                <label class="grid w-32 gap-1 text-sm text-fg-soft">
                  Network size
                  <input
                    [class]="field"
                    name="networkSize"
                    type="text"
                    inputmode="numeric"
                    autocomplete="off"
                    placeholder="24"
                    [value]="fields().networkSize"
                    [disabled]="saving()"
                    [fieldOf]="shown"
                    [qitsField]="{ derived: ['setting.networkSize'] }"
                    (input)="type({ networkSize: value($event) })"
                    (keydown.enter)="save()"
                  />
                </label>
                <ui-action-button class="mb-0.5" [action]="saveAction()" />
              </div>
              <p class="mt-1 mb-0 max-w-[45rem] text-xs text-fg-muted">
                The network size is the prefix length of the subnet that each network of the swarm
                gets from it, 24 when left empty.
              </p>
              @if (saveRefusal(); as text) {
                <p
                  class="mt-2 mb-0 text-sm wrap-anywhere text-danger"
                  role="alert"
                  data-save-refusal
                >
                  {{ text }}
                </p>
              }
            </div>
          }

          @if (!inSwarm() || switchShown()) {
            <div>
              <h3 id="switch-heading" class="m-0 mb-1 text-sm font-semibold">Switch to swarm</h3>
              @if (switchShown(); as last) {
                <p
                  class="mt-0 mb-2 max-w-[45rem] text-sm wrap-anywhere"
                  [class]="last.state === 'failed' ? 'text-danger' : 'text-fg-soft'"
                  role="status"
                  [fieldOf]="shown"
                  [qitsField]="{
                    derived: [
                      'switch',
                      'switch.state',
                      'switch.problem',
                      'switch.subnet',
                      'switch.networkSize',
                    ],
                  }"
                  data-switch
                >
                  The last switch, with {{ last.subnet }} and networks of /{{ last.networkSize }}:
                  {{ switchText(last) }}
                </p>
              }
              @if (!inSwarm()) {
                @if (noDocker()) {
                  <p
                    class="m-0 text-sm text-fg-muted"
                    [fieldOf]="shown"
                    [qitsField]="{ derived: ['swarmState'] }"
                    data-no-swarm
                  >
                    It has no Docker that answers, so it cannot be switched to a swarm.
                  </p>
                } @else if (confirming(); as read) {
                  <div
                    class="max-w-[45rem] rounded-md border border-danger-line bg-danger-soft px-4 py-3 text-sm text-fg"
                    role="alertdialog"
                    aria-labelledby="switch-heading"
                    aria-describedby="switch-text"
                  >
                    <p
                      id="switch-text"
                      class="mt-0 mb-3 wrap-anywhere"
                      [fieldOf]="shown"
                      [qitsField]="{
                        derived: ['setting', 'setting.subnet', 'setting.networkSize'],
                      }"
                    >
                      {{ node() }} becomes the manager of a new swarm with the subnet
                      <strong>{{ read.subnet }}</strong
                      >, and each network of it gets a <strong>/{{ read.networkSize }}</strong
                      >. The subnet cannot be changed afterwards, and the node cannot leave the
                      swarm from here.
                    </p>
                    <div class="flex flex-wrap gap-2">
                      <ui-action-button [action]="confirmAction()" />
                      <ui-action-button [action]="cancel()" />
                    </div>
                  </div>
                } @else {
                  <div
                    class="flex flex-wrap items-center gap-x-3 gap-y-1"
                    [fieldOf]="shown"
                    [qitsField]="{
                      derived: ['setting', 'settingConflicts', 'state', 'swarmState', 'switch'],
                    }"
                  >
                    <ui-action-button [action]="askAction()" />
                    @if (blocker(); as reason) {
                      <span class="text-sm text-fg-soft" data-blocker>{{ reason }}</span>
                    }
                  </div>
                }
                @if (switchRefusal(); as refused) {
                  <p
                    class="mt-2 mb-0 max-w-[45rem] text-sm wrap-anywhere text-danger"
                    role="alert"
                    data-switch-refusal
                  >
                    {{ refused.text }}
                  </p>
                }
                @if (obstacles().length) {
                  <app-subnet-conflicts
                    class="mt-2 max-w-[45rem] text-sm text-danger"
                    label="What the saved subnet overlaps with"
                    [conflicts]="obstacles()"
                    data-setting-conflicts
                  />
                }
              }
            </div>
          }
        </div>
      } @else if (!subnets.problem()) {
        <ui-spinner class="min-h-12" [state]="state()">
          <p uiEmptyText class="m-0 text-sm text-fg-muted">Its subnets are not known.</p>
        </ui-spinner>
      }
    </section>
  `,
})
export class NodeSubnets {
  /** The node's name. */
  readonly node = input.required<string>();

  /** Its subnets as `NodeSubnetsRead.of` has them; undefined while it has none to show. */
  readonly entry = input.required<NodeSubnetsEntry | undefined>();
  /** The conflicts that name it. */
  readonly conflicts = input.required<readonly SubnetConflictEntry[]>();

  protected readonly subnets = inject(NodeSubnetsRead);

  protected readonly field = FIELD;
  protected readonly value = valueOf;
  protected readonly minute = utcMinute;
  protected readonly swarmSubnet = swarmSubnetLabel;
  protected readonly switchText = switchLabel;

  /** The node as last read; what a write answered stands over it until the next read. */
  protected readonly current = linkedSignal(() => this.entry());
  /** Of a node without an entry: whether the first answer is still to come. */
  protected readonly state = computed((): LoadState =>
    this.subnets.resource.hasValue() ? 'loaded' : 'loading',
  );

  protected readonly inSwarm = computed(() => {
    const entry = this.current();
    return !!entry && (entry.swarm !== null || entry.swarmState === 'active');
  });
  protected readonly noDocker = computed(() => {
    const entry = this.current();
    return !!entry && entry.state !== 'missing' && entry.swarmState === null;
  });
  /** The last switch. Of a node that is in its swarm one that is done says nothing more. */
  protected readonly switchShown = computed(() => {
    const last = this.current()?.switch ?? null;
    return this.inSwarm() && last?.state === 'done' ? null : last;
  });

  private readonly putting = qitsMutation(SWARM_SUBNET_PUT);
  private readonly creating = qitsMutation(NODE_SWARM_CREATE);

  /**
   * What a person typed and has not saved; null while the fields show what was read. It is this node's
   * alone: another node in the same page starts without it.
   */
  private readonly draft = linkedSignal<string, Draft | null>({
    source: this.node,
    computation: () => null,
  });
  protected readonly fields = computed((): Draft => {
    const from = this.current()?.setting ?? this.subnets.suggested();
    return (
      this.draft() ?? { subnet: from?.subnet ?? '', networkSize: `${from?.networkSize ?? 24}` }
    );
  });
  /** Whether the fields differ from what is saved. */
  private readonly unsaved = computed(() => {
    const draft = this.draft();
    if (!draft) return false;
    const typed = parseSwarmSubnet(draft.subnet, draft.networkSize);
    const saved = this.current()?.setting;
    return (
      'problem' in typed ||
      typed.value.subnet !== saved?.subnet ||
      typed.value.networkSize !== saved.networkSize
    );
  });
  protected readonly saving = signal(false);
  protected readonly saveRefusal = signal<string | null>(null);

  /** Why the switch cannot be pressed now, or null. */
  protected readonly blocker = computed((): string | null => {
    const entry = this.current();
    // Another subnet may be what helps against the conflicts of the saved one: saving it comes first.
    const other = switchBlocker(entry && { ...entry, settingConflicts: [] });
    if (other) return other;
    if (this.unsaved() || this.saving()) return 'Save the subnet first.';
    if (this.subnets.problem()) return 'What is saved now is not known: refresh first.';
    return switchBlocker(entry);
  });
  /**
   * What the person is asked to confirm: the saved subnet and size, as they read them. Another saved
   * one, or a reason against the switch, takes the question back.
   */
  protected readonly confirming = linkedSignal<string, SwarmSubnetInput | null>({
    source: () => {
      const saved = this.current()?.setting;
      return `${this.node()} ${saved?.subnet} ${saved?.networkSize} ${this.blocker()}`;
    },
    // Read again with the same outcome, the question stays.
    computation: (now, previous) => (previous?.source === now ? previous.value : null),
  });
  private readonly switching = signal(false);
  protected readonly switchRefusal = signal<{
    readonly text: string;
    readonly conflicts: readonly SubnetConflictEntry[];
  } | null>(null);
  /** What the saved subnet overlaps with, as last read and as a refused switch said, each once. */
  protected readonly obstacles = computed((): readonly SubnetConflictEntry[] => {
    const all = [
      ...(this.current()?.settingConflicts ?? []),
      ...(this.switchRefusal()?.conflicts ?? []),
    ];
    return [
      ...new Map(all.map((conflict) => [describeConflict(conflict), conflict] as const)).values(),
    ];
  });

  protected readonly saveAction = computed((): Action => ({
    label: this.saving() ? 'Saving…' : 'Save subnet',
    variant: 'success',
    disabled: this.saving() || this.switching(),
    callback: () => void this.save(),
  }));
  protected readonly askAction = computed((): Action => ({
    label: 'Switch to swarm…',
    variant: 'muted',
    disabled: this.blocker() !== null || this.switching(),
    callback: () => {
      const saved = this.current()?.setting;
      if (!saved || this.blocker()) return;
      this.switchRefusal.set(null);
      this.confirming.set({ subnet: saved.subnet, networkSize: saved.networkSize });
    },
  }));
  protected readonly confirmAction = computed((): Action => ({
    label: this.switching() ? 'Switching…' : `Switch ${this.node()} to swarm`,
    variant: 'danger',
    disabled: this.switching(),
    callback: () => void this.create(),
  }));
  protected readonly cancel = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.switching(),
    callback: () => this.confirming.set(null),
  }));

  /** Keeps what was typed; the same as is saved is nothing typed. */
  protected type(change: Partial<Draft>): void {
    const draft = { ...this.fields(), ...change };
    const saved = this.current()?.setting;
    const same = draft.subnet === saved?.subnet && draft.networkSize === `${saved.networkSize}`;
    this.draft.set(same ? null : draft);
  }

  protected async save(): Promise<void> {
    if (this.saving() || this.switching()) return;
    const { subnet, networkSize } = this.fields();
    const typed = parseSwarmSubnet(subnet, networkSize);
    if ('problem' in typed) {
      this.saveRefusal.set(typed.problem);
      return;
    }
    this.saveRefusal.set(null);
    this.switchRefusal.set(null);
    this.saving.set(true);
    try {
      const answer = await this.putting.run({ path: { node: this.node() }, body: typed.value });
      if (answer) {
        const { setting, settingConflicts } = answer;
        this.current.update((entry) => entry && { ...entry, setting, settingConflicts });
        this.draft.set(null);
      }
    } catch (error) {
      this.saveRefusal.set(nodesRefusal(error));
    } finally {
      this.saving.set(false);
    }
    this.subnets.reload();
  }

  private async create(): Promise<void> {
    const read = this.confirming();
    if (!read || this.switching()) return;
    this.switching.set(true);
    try {
      const answer = await this.creating.run({ path: { node: this.node() } });
      const requested = {
        ...read,
        state: answer?.switch?.state ?? ('requested' as const),
        problem: null,
        requestedAt: new Date().toISOString(),
        endedAt: null,
      };
      this.current.update((entry) => entry && { ...entry, switch: requested });
    } catch (error) {
      this.switchRefusal.set({
        text: nodesRefusal(error),
        conflicts: refusedConflicts(error),
      });
    } finally {
      this.confirming.set(null);
      this.switching.set(false);
    }
    this.subnets.reload();
  }
}
