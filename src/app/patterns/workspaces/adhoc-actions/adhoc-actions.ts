import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import { exit, outcomes, qitsMutation } from '@qits/angular';
import { harnessName } from '$core/agent-configuration/harness-names';
import { utcMinute } from '$core/projects/release-requests';
import { WORKER_HARNESSES, type Harness } from '$core/work/workers';
import {
  ADHOC_CANCEL_TRANSITION,
  ADHOC_KEEP,
  ADHOC_REMOVE,
  ADHOC_RESOLVE,
  ADHOC_STOP,
  ADHOC_TRANSITION,
} from '$core/workspaces/adhoc-actions.operations';
import { identifierOf } from '$core/workspaces/agent-labels';
import { describeRefusal, outcomeOf, sentence, type Refusal } from '$core/workspaces/refusals';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';

/** Harness transition or handover-only decommission state on an ad-hoc agent (qits-5989). */
export interface AdhocTransition {
  readonly targetHarness?: string | null;
  readonly status?: string | null;
  readonly requestedAt?: string | null;
  readonly requestedBy?: string | null;
  readonly automatic?: boolean | null;
  readonly handover?: string | null;
  readonly handoverAt?: string | null;
  readonly replacementAgentId?: string | null;
  readonly failureReason?: string | null;
  readonly completedAt?: string | null;
}

/** An ad-hoc agent, cut to what its verbs need. */
export interface AdhocTarget {
  readonly agentId?: string | null;
  readonly name?: string | null;
  readonly displayName?: string | null;
  readonly harness?: string | null;
  readonly runState?: string | null;
  /** The removal its leader asked for, with the agent resolving its work first (qits-5852). */
  readonly removal?: { readonly askedAt?: string; readonly keptBecause?: string } | null;
  /** Harness transition or handover-only decommission (qits-5989). */
  readonly transition?: AdhocTransition | null;
}

type Verb = 'stop' | 'remove' | 'resolve' | 'keep' | 'transition' | 'cancel-transition';

/** What the service did not do for a verb that it refused. */
const NOT_DONE: Record<Verb, string> = {
  stop: 'was not stopped',
  remove: 'was not removed',
  resolve: 'was not told to resolve its work',
  keep: 'is still to be removed',
  transition: 'did not switch harness',
  'cancel-transition': 'is still switching harness',
};

/** The refusals of a removal that the agent itself can mend: work not pushed, or a turn or background work. */
const RESOLVABLE = ['AGENT_HAS_LEFTOVER_WORK', 'AGENT_BUSY'];

/** An agent whose verb was refused, and why. */
interface Refused {
  readonly agent: AdhocTarget;
  readonly refusal: Refusal;
}

/** A click this soon after the first is the second half of a double click, not a confirmation. */
const DOUBLE_CLICK_MS = 500;

const nameOf = (agent: AdhocTarget) =>
  agent.displayName || agent.name || `agent ${agent.agentId?.split('-')[0]}`;

/** With its identifier, `Ad hoc 1 (adhoc-red-fox)`: a removal is final, so nobody may take one for another. */
const fullNameOf = (agent: AdhocTarget) => {
  const identifier = identifierOf(agent);
  return identifier ? `${nameOf(agent)} (${identifier})` : nameOf(agent);
};

/**
 * The verbs a leader has on their ad-hoc agents (qits-5586), for one agent on its page, or for all
 * agents of an ad-hoc workspace on the workspace's (`whole`): its container stops with its last
 * running agent, and the workspace goes with its last agent, so ending all of them ends it.
 *
 * - **Stop**, while one runs, confirmed; a double click only asks.
 * - **Remove**, confirmed, first without force; the CLI calls it the same. What the service refuses
 *   with a 409 (work that was not pushed, a busy agent, a daemon that does not answer) is said in its
 *   words, and "Remove anyway" sends the refused ones again with `force`. Before it, "The agent
 *   resolves it" has a running agent push or discard what is left; the service removes it after that,
 *   and says in `removal` that this goes on, or why the agent stayed. "Keep it" calls it off,
 *   as a message does; what is typed in the Terminal tab does not, for that page knows no dialog
 *   from a prompt (qits-5852). The files of a removed
 *   workspace are deleted by the leader's CLI, which asks the service (qits-5784).
 *
 * The agents are asked one after the other, and one that is refused does not keep the others.
 * Starting one is not offered: that takes the leader's machine, so the page names the command. Every
 * run emits `changed`, so the page reads again. Shown to the leader only; the service refuses
 * everyone else. It writes through `qitsMutation`.
 */
@Component({
  selector: 'app-adhoc-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, AgentName],
  host: { class: 'block text-sm' },
  template: `
    @if (!removed()) {
      @if (kept().length) {
        <div
          class="flex flex-col gap-2 rounded-md border border-danger-line bg-danger-soft px-3 py-2"
          role="alert"
        >
          <p class="m-0 font-semibold text-danger-strong">The service refused the removal.</p>
          @for (one of kept(); track one.agent.agentId) {
            <p class="m-0 text-danger-strong">{{ why(one) }}</p>
          }
          @if (resolvable().length) {
            <p class="m-0 text-fg-soft">
              The agent can push or discard it, and is removed once nothing is left.
            </p>
          }
          <div class="flex flex-wrap gap-2">
            @if (resolvable().length) {
              <ui-action-button [action]="resolve()" />
            }
            <ui-action-button [action]="force()" />
            <ui-action-button [action]="cancel()" />
          </div>
        </div>
      } @else {
        <div class="flex flex-wrap items-center gap-2" role="group" [attr.aria-label]="group()">
          @if (running().length) {
            <ui-action-button [action]="stop()" />
          }
          @if (switchable()) {
            <ui-action-button [action]="switchHarness()" />
          }
          <ui-action-button [action]="remove()" />
          @if (confirming() && confirming() !== 'transition') {
            <ui-action-button [action]="cancel()" />
          }
        </div>
      }
      @if (confirming() === 'transition' && singleTarget(); as one) {
        <div
          class="mt-2 rounded-md border border-line-strong bg-surface-muted px-3 py-2 text-sm text-fg"
          role="alertdialog"
          [attr.aria-label]="'Switch ' + full(one) + ' to another harness?'"
          data-transition-confirm
        >
          <p class="m-0 font-semibold">Switch {{ full(one) }} to another harness?</p>
          <p class="mt-1 mb-0 text-fg-soft">
            It pushes its work and writes a structured handover. A replacement agent starts on the
            chosen harness in this workspace with that handover, and this agent is then removed.
          </p>
          <fieldset class="mt-2 m-0 border-0 p-0" [disabled]="pending() !== null">
            <legend class="p-0 text-xs font-semibold text-fg-soft">Target harness</legend>
            <div class="mt-1 flex flex-col gap-1">
              @for (harness of targetHarnesses(); track harness) {
                <label class="flex cursor-pointer items-baseline gap-2 py-0.5 text-sm">
                  <input
                    type="radio"
                    [name]="'adhoc-transition-' + (one.agentId ?? 'agent')"
                    class="m-0 shrink-0 translate-y-0.5"
                    [value]="harness"
                    [checked]="chosenHarness() === harness"
                    (change)="selectedHarness.set(harness)"
                  />
                  <span class="font-medium">{{ harnessName(harness) }}</span>
                </label>
              }
            </div>
          </fieldset>
          <label class="mt-2 block text-xs text-fg-soft">
            Why (optional)
            <input
              type="text"
              maxlength="500"
              class="mt-0.5 block h-8 w-full max-w-md rounded-md border border-line-strong bg-surface px-2 text-sm text-fg"
              [value]="transitionReason()"
              (input)="transitionReason.set(text($event))"
            />
          </label>
          <div class="mt-3 flex flex-wrap gap-2">
            <ui-action-button [action]="confirmSwitch()" />
            <ui-action-button [action]="cancel()" />
          </div>
        </div>
      }
      @for (one of leaving(); track one.agentId) {
        <p class="m-0 mt-1 max-w-[48rem] text-fg-soft" role="status" data-removal>
          {{ full(one) }} resolves what is not pushed, and is removed once nothing is left. “Keep
          it” or a message from its Chat tab calls that off; typing in its Terminal tab does not.
        </p>
      }
      @if (leaving().length) {
        <ui-action-button class="mt-1" [action]="keep()" />
      }
      @for (one of stayed(); track one.agentId) {
        <p class="m-0 mt-1 max-w-[48rem] text-danger" role="status" data-stayed>
          {{ full(one) }} was not removed: {{ one.removal?.keptBecause }}.
        </p>
      }
      @if (confirming(); as verb) {
        @if (verb === 'stop' || verb === 'remove') {
          <p class="m-0 mt-1 max-w-[48rem] text-fg-soft" role="status" data-confirm>
            {{ verb === 'stop' ? stopSays() : removeSays() }}
          </p>
        }
      }
    }
    @for (one of withTransition(); track one.agentId) {
      @if (one.transition; as tr) {
        <div
          class="mt-2 flex flex-col gap-1.5 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
          role="status"
          data-adhoc-transition
        >
          <p class="m-0 wrap-anywhere" [class.text-danger]="tr.status === 'FAILED'">
            {{ transitionLine(one, tr) }}
          </p>
          @if (tr.status === 'HANDOVER' && !removed()) {
            <div>
              <ui-action-button [action]="cancelTransition(one)" />
            </div>
          }
          @if (tr.replacementAgentId; as nextId) {
            <p class="m-0" data-replacement-link>
              Replacement agent:
              <app-agent-name
                [name]="nextId"
                [agentId]="nextId"
                [link]="{ exit: replacement.open, params: { agentId: nextId } }"
              />
            </p>
          }
          @if (tr.handover; as handover) {
            <details class="mt-1" open data-preserved-handover>
              <summary class="cursor-pointer text-xs font-semibold text-fg-soft">
                Preserved handover{{ tr.handoverAt ? ' (' + minute(tr.handoverAt) + ')' : '' }}
              </summary>
              <pre
                class="m-0 mt-1 max-h-96 overflow-auto rounded border border-line bg-surface p-2 font-sans text-xs whitespace-pre-wrap wrap-anywhere text-fg"
                >{{ handover }}</pre>
            </details>
          }
        </div>
      }
    }
    @if (problem(); as problem) {
      <p class="m-0 mt-1 text-danger" role="alert">{{ problem }}</p>
    }
  `,
})
export class AdhocActions {
  private readonly stopping = qitsMutation(ADHOC_STOP);
  private readonly removing = qitsMutation(ADHOC_REMOVE);
  private readonly resolving = qitsMutation(ADHOC_RESOLVE);
  private readonly keeping = qitsMutation(ADHOC_KEEP);
  private readonly transitioning = qitsMutation(ADHOC_TRANSITION);
  private readonly cancellingTransition = qitsMutation(ADHOC_CANCEL_TRANSITION);

  /** The agents the verbs are for. */
  readonly agents = input.required<readonly AdhocTarget[]>();

  /** Whether they are all agents of a workspace, which ends with them. */
  readonly whole = input(false);

  /** The leader's machine, where the files are. */
  readonly host = input<string | null | undefined>(null);

  /** True when showing a removed agent's preserved transition / handover only. */
  readonly removed = input(false);

  /** A verb was answered or refused: the page reads again. */
  readonly changed = output<void>();

  protected readonly replacement = outcomes('open-replacement-agent', {
    open: exit('agents/:agentId'),
  });

  protected readonly harnessName = harnessName;
  protected readonly minute = (instant: string) => utcMinute(instant);

  protected readonly pending = signal<Verb | null>(null);
  private readonly asking = signal<Verb | null>(null);
  private askedAt = 0;
  /** The verb asked about. */
  protected readonly confirming = this.asking.asReadonly();
  protected readonly selectedHarness = signal<Harness | null>(null);
  protected readonly transitionReason = signal('');
  private readonly refused = signal<readonly Refused[]>([]);
  /** The agents a removal was refused for, which force may remove; not one gone since. */
  protected readonly kept = computed(() =>
    this.refused().filter(({ agent }) =>
      this.agents().some(({ agentId }) => agentId === agent.agentId),
    ),
  );
  protected readonly problem = signal<string | null>(null);

  /** The refused agents that can resolve what refused their removal. */
  protected readonly resolvable = computed(() =>
    this.kept()
      .filter(({ agent, refusal }) => {
        const now = this.agents().find(({ agentId }) => agentId === agent.agentId);
        return now?.runState !== 'STOPPED' && RESOLVABLE.includes(refusal.code ?? '');
      })
      .map(({ agent }) => agent),
  );
  /** The agents that resolve their work and are removed then. */
  protected readonly leaving = computed(() =>
    this.agents().filter(({ removal }) => removal?.askedAt && !removal.keptBecause),
  );
  /** Those that stayed after all. */
  protected readonly stayed = computed(() =>
    this.agents().filter(({ removal }) => removal?.keptBecause),
  );

  /** Agents with a recorded harness transition or preserved handover. */
  protected readonly withTransition = computed(() =>
    this.agents().filter(
      ({ transition }) =>
        transition &&
        (transition.status !== 'CANCELLED' ||
          !!transition.handover ||
          !!transition.replacementAgentId),
    ),
  );

  /** The single target agent when not acting on a whole workspace. */
  protected readonly singleTarget = computed(() =>
    !this.whole() && this.agents().length === 1 ? this.agents()[0] : null,
  );

  /** Target harnesses other than the single agent's current harness. */
  protected readonly targetHarnesses = computed((): readonly Harness[] => {
    const current = this.singleTarget()?.harness;
    return WORKER_HARNESSES.filter((h) => h !== current);
  });

  /** The currently chosen target harness in the Switch harness confirmation. */
  protected readonly chosenHarness = computed((): Harness | null => {
    const picked = this.selectedHarness();
    const targets = this.targetHarnesses();
    if (picked && targets.includes(picked)) return picked;
    return targets[0] ?? null;
  });

  /** Whether Switch harness… is offered: single running agent not already removing or transitioning. */
  protected readonly switchable = computed(() => {
    const agent = this.singleTarget();
    if (!agent || agent.runState === 'STOPPED') return false;
    if (agent.removal?.askedAt && !agent.removal.keptBecause) return false;
    const status = agent.transition?.status;
    if (status === 'HANDOVER' || status === 'REPLACING') return false;
    return this.targetHarnesses().length > 0;
  });

  protected readonly running = computed(() =>
    this.agents().filter((agent) => agent.runState !== 'STOPPED'),
  );
  protected readonly group = computed(() => (this.whole() ? 'Workspace' : 'Agent'));

  protected readonly stopSays = computed(() =>
    this.whole()
      ? `Stops ${this.running().map(nameOf).join(', ')}, and the container with them. A turn in work is cut off; files and conversations stay.`
      : 'A turn in work is cut off; its files and its conversation stay. The container stops with its last running agent.',
  );

  protected readonly removeSays = computed(() => {
    const machine = this.host() || 'the leader’s machine';
    const files = `Its container and files on ${machine} are deleted within about a minute while it runs, else when a qits agents adhoc command next runs there. They stay there with an older qits, or when another installation of qits had the workspace too.`;
    const names = this.agents().map(fullNameOf).join(', ') || 'no agent';
    return this.whole()
      ? `Removes ${names} for good, and the workspace with them. ${files}`
      : `Removes ${names} for good: it cannot be restored. Its workspace goes with its last agent: ${files[0].toLowerCase()}${files.slice(1)}`;
  });

  protected readonly stop = computed(() => this.asked('stop', 'Stop', 'Stopping…'));
  protected readonly remove = computed(() => this.asked('remove', 'Remove', 'Removing…'));

  protected readonly switchHarness = computed((): Action => ({
    label: this.pending() === 'transition' ? 'Switching…' : 'Switch harness…',
    variant: 'muted',
    disabled: this.pending() !== null || !this.switchable(),
    callback: () => {
      this.problem.set(null);
      if (this.asking() === 'transition') {
        this.asking.set(null);
      } else {
        this.selectedHarness.set(null);
        this.transitionReason.set('');
        this.asking.set('transition');
      }
    },
  }));

  protected readonly confirmSwitch = computed((): Action => ({
    label: this.pending() === 'transition' ? 'Switching…' : 'Confirm switch',
    variant: 'success',
    disabled: this.pending() !== null || !this.chosenHarness(),
    callback: () => {
      const target = this.singleTarget();
      if (target) void this.run('transition', [target], false);
    },
  }));

  protected readonly force = computed((): Action => ({
    label: this.pending() === 'remove' ? 'Removing…' : 'Remove anyway',
    variant: 'danger',
    disabled: this.pending() !== null,
    callback: () =>
      void this.run(
        'remove',
        this.kept().map(({ agent }) => agent),
        true,
      ),
  }));

  protected readonly resolve = computed((): Action => ({
    label: this.pending() === 'resolve' ? 'Telling it…' : 'The agent resolves it',
    variant: 'success',
    disabled: this.pending() !== null,
    callback: () => void this.run('resolve', this.resolvable(), false),
  }));

  protected readonly keep = computed((): Action => ({
    label: this.pending() === 'keep' ? 'Keeping it…' : 'Keep it',
    variant: 'muted',
    disabled: this.pending() !== null,
    callback: () => void this.run('keep', this.leaving(), false),
  }));

  protected readonly cancel = computed((): Action => ({
    label: 'Cancel',
    variant: 'muted',
    disabled: this.pending() !== null,
    callback: () => {
      this.asking.set(null);
      this.refused.set([]);
    },
  }));

  constructor() {
    // Nothing is left to stop: the question is over, also when an agent starts again later.
    effect(() => {
      if (this.asking() === 'stop' && !this.running().length) this.asking.set(null);
      if (this.asking() === 'transition' && !this.switchable()) this.asking.set(null);
    });
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected cancelTransition(agent: AdhocTarget): Action {
    return {
      label: this.pending() === 'cancel-transition' ? 'Cancelling…' : 'Cancel transition',
      variant: 'muted',
      disabled: this.pending() !== null,
      callback: () => void this.run('cancel-transition', [agent], false),
    };
  }

  protected transitionLine(agent: AdhocTarget, tr: AdhocTransition): string {
    const who = fullNameOf(agent);
    const target = tr.targetHarness ? harnessName(tr.targetHarness) : null;
    const auto = tr.automatic ? ' (automatic weekly-quota handover)' : '';
    switch (tr.status) {
      case 'HANDOVER':
        return target
          ? `${who} is handing over to switch to ${target}${auto}.`
          : `${who} is writing its handover before decommissioning${auto}.`;
      case 'REPLACING':
        return target
          ? `${who} finished its handover and is starting the replacement on ${target}.`
          : `${who} finished its handover and is completing decommission.`;
      case 'COMPLETED':
        return target
          ? `${who} switched to ${target}${auto}.`
          : `${who} completed its handover and was decommissioned${auto}.`;
      case 'FAILED':
        return `${who} failed to switch harness${tr.failureReason ? `: ${tr.failureReason}` : ''}.`;
      default:
        return `${who} has a harness transition (${tr.status ?? 'unknown'}).`;
    }
  }

  protected why({ agent, refusal }: Refused): string {
    return `${fullNameOf(agent)}: ${refusal.message ?? describeRefusal(refusal)}`;
  }

  protected full(agent: AdhocTarget): string {
    return fullNameOf(agent);
  }

  private asked(verb: 'stop' | 'remove', label: string, busy: string): Action {
    const confirming = this.confirming() === verb;
    return {
      label: this.pending() === verb ? busy : confirming ? `Confirm ${verb}?` : label,
      variant: confirming ? 'danger' : 'muted',
      disabled: this.pending() !== null || !this.agents().length,
      callback: () => {
        this.problem.set(null);
        if (!confirming) {
          this.askedAt = Date.now();
          return this.asking.set(verb);
        }
        if (Date.now() - this.askedAt < DOUBLE_CLICK_MS) return;
        void this.run(verb, verb === 'stop' ? this.running() : this.agents(), false);
      },
    };
  }

  private async run(verb: Verb, agents: readonly AdhocTarget[], force: boolean): Promise<void> {
    if (this.pending()) return;
    this.asking.set(null);
    this.pending.set(verb);
    this.problem.set(null);
    const refused: Refused[] = [];
    for (const agent of agents) {
      const path = { id: agent.agentId ?? '' };
      const outcome =
        verb === 'remove'
          ? await outcomeOf(this.removing, { path, query: { force } })
          : verb === 'stop'
            ? await outcomeOf(this.stopping, { path })
            : verb === 'resolve'
              ? await outcomeOf(this.resolving, { path })
              : verb === 'transition'
                ? await outcomeOf(this.transitioning, {
                    path,
                    body: this.transitionReason().trim()
                      ? { harness: this.chosenHarness(), reason: this.transitionReason().trim() }
                      : { harness: this.chosenHarness() },
                  })
                : verb === 'cancel-transition'
                  ? await outcomeOf(this.cancellingTransition, { path })
                  : await outcomeOf(this.keeping, { path });
      if (!outcome.ok) refused.push({ agent, refusal: outcome });
    }
    this.pending.set(null);
    const forcible = (verb === 'remove' && !force) || verb === 'resolve';
    const conflicts = refused.filter(({ refusal }) => refusal.status === 409);
    // One that was told, or has a new refusal, needs no answer to the old one. Any other still does,
    // also when the call failed or the service is too old to know it.
    const settled = agents
      .map(({ agentId }) => agentId)
      .filter((id) => !refused.some((r) => r.agent.agentId === id && r.refusal.status !== 409));
    this.refused.update((before) => [
      ...(verb === 'resolve' ? before.filter(({ agent }) => !settled.includes(agent.agentId)) : []),
      ...(forcible ? conflicts : []),
    ]);
    const failed = refused.filter(({ refusal }) => !forcible || refusal.status !== 409);
    if (failed.length) {
      this.problem.set(
        failed
          .map(({ agent, refusal }) =>
            verb === 'keep' && refusal.status === 404
              ? `${nameOf(agent)} is already removed.`
              : verb === 'keep' && refusal.code === 'AGENT_REMOVED' && refusal.message
                ? sentence(refusal.message)
                : sentence(`${nameOf(agent)} ${NOT_DONE[verb]} — ${describeRefusal(refusal)}`),
          )
          .join(' '),
      );
    }
    this.changed.emit();
  }
}
