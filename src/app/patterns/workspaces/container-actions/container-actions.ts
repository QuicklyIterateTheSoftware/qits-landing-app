import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import {
  QitsEntity,
  QitsEntityList,
  QitsField,
  qitsMutation,
  type QitsResourceRef,
} from '@qits/angular';
import { notRemoved } from '$core/workspaces/agent-lists';
import type { SlotAgent, SlotAgents, SlotDetail } from '$core/workspaces/agents.consumes';
import { placedOnNodes } from '$core/workspaces/agent-labels';
import {
  CONTAINER_DELETE,
  CONTAINER_ENSURE,
  CONTAINER_RECREATE,
  CONTAINER_STOP,
} from '$core/workspaces/container-actions.operations';
import {
  describeRefusal,
  outcomeOf,
  sentence,
  type ActionOutcome,
  type Refusal,
} from '$core/workspaces/refusals';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/** Which verb is waiting on the service: one Stop must not disable the wrong button's label. */
type Pending = 'start' | 'stop' | 'recreate' | 'give-up' | null;

/**
 * The verbs that end what the slot's agents are doing, and so are confirmed first; giving a
 * placement up loses `/workspace` too.
 */
type Confirmed = 'stop' | 'recreate' | 'give-up';

/** qits-workspaces' code for a start that no node has the memory for (qits-5341). */
const NO_SPACE = 'NO_SPACE_AVAILABLE';

/**
 * Why a verb did not work, as a sentence: a start no node has the memory for says so first, in
 * qits-workspaces' words (which name the best node's free memory), and that nothing waits; any other
 * refusal is the service's status and message.
 */
export function failureText(refusal: Refusal): string {
  if (refusal.code === NO_SPACE) {
    const words = refusal.message?.replace(/^no space available:?\s*/i, '') ?? '';
    return sentence(
      `No space available${words ? `: ${words}` : ''}. Nothing is queued: start it again later`,
    );
  }
  return sentence(`That did not work — ${describeRefusal(refusal)}`);
}

/** An agent of the slot, as the confirm names it. */
export type HostedAgent = Pick<SlotAgent, 'agentId' | 'entityId' | 'name' | 'displayName'>;

/** The slot's hosted agents' read (`SLOT_AGENTS`), as the page hands it over. */
export type HostedRead = QitsResourceRef<SlotAgents>;

/** The hosted agents before they are read: none. */
const NO_AGENTS: SlotAgents = { agents: [] };

/** How an agent reads in a sentence: its work item, else its name, else its id's first block. */
export function agentName(agent: HostedAgent | undefined, agentId: string): string {
  return agent?.entityId || agent?.displayName || agent?.name || `agent ${agentId.split('-')[0]}`;
}

/**
 * A slot's container verbs (epic qits-1230), ported from qits-workspaces-frontend's status strip,
 * on the workspace page only (epic qits-1667: the agent page has an agent's own verbs instead):
 * Start (`ensureContainer`) while it is not running, Stop while it is, and Recreate, which replaces
 * the container. Stop and Recreate end whatever the slot's agents are doing, so each asks first
 * ("Confirm stop?", "Confirm recreate?") and names the agents it affects, from the slot's list
 * (`hosted`, the page's `SLOT_AGENTS` read, its agents not removed). After the verb, the agents the
 * service says it affected (`affectedAgentIds` of the answer) are named. The service refuses a slot
 * whose runner is offline (409) and a recreate whose working tree it cannot prove clean (400); the
 * refusal is said below the buttons, in the service's words. A workspace placed through
 * nodes-control (`home: nodes`, qits-5341) also offers Give up placement, confirmed with a warning
 * that `/workspace` is lost (`deleteWorkspaceContainer`, which gives a nodes placement up), and a
 * start that no node has the memory for says "No space available" with the service's words. Every
 * answer, a refusal included, emits `changed`, so the page reads the slot again (a refused verb
 * still says the row is not what it looked like).
 *
 * The verbs write through `qitsMutation` over `container-actions.operations.ts` (qits-2146). What
 * it shows carries the data marks (qits-2141): the buttons are the slot (`qitsEntity`, by `id`),
 * their words derived from its `runtimeStatus`; the agents' lines name the hosted read as their
 * source, derived from its `agents`.
 */
@Component({
  selector: 'app-container-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, QitsEntity, QitsEntityList, QitsField],
  host: { class: 'block' },
  template: `
    <div
      class="flex flex-wrap items-center gap-2"
      role="group"
      aria-label="Container"
      [qitsEntity]="slot()"
      entityKey="id"
    >
      <ui-action-button
        [action]="toggle()"
        [fieldOf]="slot()"
        [qitsField]="{ derived: ['runtimeStatus'] }"
      />
      <ui-action-button [action]="recreate()" />
      @if (onNodes()) {
        <ui-action-button
          [action]="giveUp()"
          [fieldOf]="slot()"
          [qitsField]="{ derived: ['home'] }"
        />
      }
      @if (confirming()) {
        <ui-action-button [action]="cancel" />
      }
    </div>
    @if (confirming() === 'give-up') {
      <p
        class="m-0 mt-1 max-w-[48rem] text-sm text-danger"
        role="status"
        data-give-up-warning
        [qitsEntity]="slot()"
        entityKey="id"
        [fieldOf]="slot()"
        [qitsField]="{ derived: ['home', 'node'] }"
      >
        Giving the placement up ends the container on
        {{ slot().node ? 'node ' + slot().node : 'its node' }} for good, and
        <code class="font-mono text-xs">/workspace</code> is lost: the next start places the
        workspace anew, with an empty <code class="font-mono text-xs">/workspace</code>. Its old
        volume stays a week as an orphan of the node. Pushed branches are not affected.
      </p>
    } @else if (confirming(); as verb) {
      <p
        class="m-0 mt-1 text-sm text-fg-soft"
        role="status"
        data-confirm
        [qitsEntityList]="hosted()"
        [fieldOf]="answer()"
        [qitsField]="{ derived: ['agents'] }"
      >
        @if (agents().length) {
          {{ verb === 'stop' ? 'Stopping' : 'Recreating' }} the container affects
          {{ agents().length === 1 ? 'its agent' : 'its ' + agents().length + ' agents' }}:
          {{ hostedNames() }}.
        } @else {
          No agent is in this workspace.
        }
      </p>
    }
    @if (affected(); as affected) {
      <p
        class="m-0 mt-1 text-sm text-fg-soft"
        role="status"
        data-affected
        [qitsEntityList]="hosted()"
        [fieldOf]="answer()"
        [qitsField]="{ derived: ['agents'] }"
      >
        @if (affected.length) {
          Affected {{ affected.length === 1 ? 'agent' : 'agents' }}: {{ affectedNames() }}.
        } @else {
          The service says no agent was affected.
        }
      </p>
    }
    @if (unavailable()) {
      <p
        class="m-0 mt-1 text-sm text-fg-soft"
        [qitsEntity]="slot()"
        entityKey="id"
        [fieldOf]="slot()"
        [qitsField]="{ derived: ['runtimeStatus'] }"
      >
        The slot’s runner is offline; the container waits for it to come back.
      </p>
    }
    @if (failure(); as failure) {
      <p class="m-0 mt-1 text-sm text-danger" role="alert">{{ failure }}</p>
    }
  `,
})
export class ContainerActions {
  private readonly ensuring = qitsMutation(CONTAINER_ENSURE);
  private readonly stopping = qitsMutation(CONTAINER_STOP);
  private readonly recreating = qitsMutation(CONTAINER_RECREATE);
  private readonly deleting = qitsMutation(CONTAINER_DELETE);

  readonly slot = input.required<Pick<SlotDetail, 'id' | 'runtimeStatus' | 'home' | 'node'>>();

  /** Whether nodes-control placed its container, so the placement can be given up (qits-5341). */
  protected readonly onNodes = computed(() => placedOnNodes(this.slot()));

  /** The read of the agents the slot hosts, which a stop or recreate affects. */
  readonly hosted = input.required<HostedRead>();

  /** The hosted agents' answer; none until it answered. */
  protected readonly answer = computed(
    () => (this.hosted().hasValue() ? this.hosted().value() : undefined) ?? NO_AGENTS,
  );

  /** The agents the slot hosts, not removed. */
  protected readonly agents = computed((): readonly HostedAgent[] =>
    notRemoved(this.answer().agents),
  );

  /** A verb was answered (or refused): the page reads the slot again. */
  readonly changed = output<void>();

  protected readonly pending = signal<Pending>(null);
  protected readonly confirming = signal<Confirmed | null>(null);
  protected readonly failure = signal<string | null>(null);
  /** The agents the last stop or recreate affected, as the service answered; null before one. */
  protected readonly affected = signal<readonly string[] | null>(null);

  protected readonly hostedNames = computed(() =>
    this.agents()
      .map((agent) => agentName(agent, agent.agentId ?? ''))
      .join(', '),
  );

  protected readonly affectedNames = computed(() =>
    (this.affected() ?? [])
      .map((id) =>
        agentName(
          this.agents().find((agent) => agent.agentId === id),
          id,
        ),
      )
      .join(', '),
  );

  protected readonly running = computed(() => this.slot().runtimeStatus === 'RUNNING');
  protected readonly unavailable = computed(() => this.slot().runtimeStatus === 'UNAVAILABLE');

  protected readonly toggle = computed((): Action => {
    const running = this.running();
    const verb = running ? 'stop' : 'start';
    const confirming = running && this.confirming() === 'stop';
    return {
      label:
        this.pending() === verb
          ? running
            ? 'Stopping…'
            : 'Starting…'
          : confirming
            ? 'Confirm stop?'
            : running
              ? 'Stop'
              : 'Start',
      variant: confirming ? 'danger' : 'muted',
      disabled: this.pending() !== null,
      callback: () => void (running ? this.pressStop() : this.start()),
    };
  });

  protected readonly recreate = computed((): Action => ({
    label:
      this.pending() === 'recreate'
        ? 'Recreating…'
        : this.confirming() === 'recreate'
          ? 'Confirm recreate?'
          : 'Recreate',
    variant: this.confirming() === 'recreate' ? 'danger' : 'muted',
    disabled: this.pending() !== null,
    details: this.confirming()
      ? undefined
      : {
          title: 'Recreate the container',
          items: [
            'Throws the container away and starts a new one from the current image.',
            'Refused unless the working tree is provably clean.',
          ],
        },
    callback: () => void this.pressRecreate(),
  }));

  protected readonly giveUp = computed((): Action => ({
    label:
      this.pending() === 'give-up'
        ? 'Giving up…'
        : this.confirming() === 'give-up'
          ? 'Confirm: lose /workspace?'
          : 'Give up placement',
    variant: this.confirming() === 'give-up' ? 'danger' : 'muted',
    disabled: this.pending() !== null,
    details: this.confirming()
      ? undefined
      : {
          title: 'Give the placement up',
          items: [
            'Ends the container on its node for good: /workspace is lost.',
            'The next start places the workspace anew, on a node with the memory.',
          ],
        },
    callback: () => void this.pressGiveUp(),
  }));

  protected readonly cancel: Action = {
    label: 'Cancel',
    variant: 'muted',
    callback: () => this.confirming.set(null),
  };

  private start(): Promise<void> {
    return this.run('start', () => outcomeOf(this.ensuring, { path: { id: this.id() } }));
  }

  private async pressStop(): Promise<void> {
    if (this.confirm('stop')) return;
    await this.run(
      'stop',
      () => outcomeOf(this.stopping, { path: { id: this.id() } }),
      (slot) => slot.affectedAgentIds,
    );
  }

  private async pressRecreate(): Promise<void> {
    if (this.confirm('recreate')) return;
    await this.run(
      'recreate',
      () => outcomeOf(this.recreating, { path: { id: this.id() } }),
      (recreate) => recreate.affectedAgentIds,
    );
  }

  private async pressGiveUp(): Promise<void> {
    if (this.confirm('give-up')) return;
    await this.run('give-up', () => outcomeOf(this.deleting, { path: { id: this.id() } }));
  }

  /** Asks first: true while `verb` waits for its confirmation, false once it is confirmed. */
  private confirm(verb: Confirmed): boolean {
    if (this.confirming() !== verb) {
      this.confirming.set(verb);
      this.failure.set(null);
      this.affected.set(null);
      return true;
    }
    this.confirming.set(null);
    return false;
  }

  private id(): number {
    return this.slot().id ?? 0;
  }

  /** Runs a verb; `affected` reads the agents the answer names, for a stop or a recreate. */
  private async run<T>(
    verb: Exclude<Pending, null>,
    call: () => Promise<ActionOutcome<T>>,
    affected?: (value: T) => readonly string[] | undefined,
  ): Promise<void> {
    this.pending.set(verb);
    this.failure.set(null);
    this.affected.set(null);
    const outcome = await call();
    this.pending.set(null);
    if (!outcome.ok) {
      this.failure.set(failureText(outcome));
    } else if (affected) {
      this.affected.set(affected(outcome.value) ?? []);
    }
    this.changed.emit();
  }
}
