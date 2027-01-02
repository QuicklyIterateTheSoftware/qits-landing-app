import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
  type Signal,
} from '@angular/core';
import { QitsEntity, QitsField, qitsMutation, type Consumed } from '@qits/angular';
import type { EndWorkerResponses, TransitionWorkerResponses } from '../../../api/projects';
import { harnessName } from '$core/agent-configuration/harness-names';
import { utcMinute } from '$core/projects/release-requests';
import {
  mayForce,
  WORKER_HARNESSES,
  workerMemory,
  workerOomKills,
  workersRefusal,
  workerState,
  type Harness,
  type QueueMode,
  type WorkersRefusal,
  inTickets,
  readableName,
  sentence,
} from '$core/work/workers';
import type {
  END_WORKER,
  QueuedWorker,
  TRANSITION_WORKER,
  WorkerEntry as Worker,
  WorkerQuota,
} from '$core/work/workers.consumes';
import { WORKER_END, WORKER_TRANSITION } from '$core/work/workers.operations';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import { QueueItems } from '$patterns/work/queue-items/queue-items';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { EmptyText } from '$ui/components/spinner/empty-text';

/** A worker that was asked to end, or was ended by force. */
export interface EndedWorker {
  readonly worker: Consumed<EndWorkerResponses[200], typeof END_WORKER>;
  readonly force: boolean;
}

/** A worker that started switching to another harness. */
export type TransitionedWorker = Consumed<TransitionWorkerResponses[200], typeof TRANSITION_WORKER>;

/** What is asked before it is done. */
type Asking = 'end' | 'force' | 'transition' | null;

/**
 * One worker of the Workers page (qits-5552): what it is doing, its open tickets, why it gets no
 * more, and, once it was asked to end, what still holds it.
 *
 * **Decommission…** asks first, and names the tickets that become unassigned. It is orderly: the
 * worker hands over before it ends. **End by force…** is a question of its own, offered where the
 * orderly end was asked for or cannot work (`mayForce`), and says that unpushed work can be lost.
 * Both say that a new worker may follow while the queue is on. A question whose worker changes under
 * it goes on showing what is true now: its tickets are the worker's.
 */
@Component({
  selector: 'li[app-worker-entry]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, AgentName, Chip, EmptyText, QitsEntity, QitsField, QueueItems],
  host: { class: 'block rounded-md border border-line bg-surface p-3' },
  template: `
    <div
      class="flex flex-col gap-2"
      [qitsEntity]="worker()"
      entityKey="id"
      [attr.data-worker]="worker().name"
    >
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3
          class="m-0 text-sm font-semibold"
          [fieldOf]="worker()"
          [qitsField]="{ derived: ['name', 'id'] }"
        >
          <app-agent-name [name]="worker().name" [agentId]="worker().id" [lazy]="true" />
        </h3>
        <!-- None from a service before qits-5618. -->
        @if (worker().harness) {
          <span
            class="text-sm text-fg-soft"
            [fieldOf]="worker()"
            [qitsField]="{ derived: ['harness'] }"
            data-harness
            >{{ harnessName(worker().harness) }}</span
          >
        }
        <ui-chip
          [label]="shown().label"
          [tone]="shown().tone"
          [fieldOf]="worker()"
          [qitsField]="{
            derived: [
              'state',
              'runState',
              'activity',
              'startRefusal',
              'waitsForQuota',
              'transitionStatus',
            ],
          }"
        />
        @if (queued(); as known) {
          @if (targetPerWorker(); as target) {
            <span
              class="text-sm text-fg-soft"
              [fieldOf]="known"
              [qitsField]="{ derived: ['had'] }"
              data-progress
              >{{ known.had }}/{{ target }} tickets</span
            >
          }
        }
        @if (memory(); as size) {
          <span
            class="text-sm text-fg-soft"
            [fieldOf]="worker()"
            [qitsField]="{ derived: ['memoryMb', 'memoryTargetMb'] }"
            data-memory
            >{{ size }}</span
          >
        }
        @if (oomKills(); as oom) {
          <span
            class="text-sm text-danger"
            [fieldOf]="worker()"
            [qitsField]="{ derived: ['oomKills', 'lastOomMemoryMb'] }"
            data-oom
            >{{ oom }}</span
          >
        }
        @if (!readOnly()) {
          <div class="ml-auto flex flex-wrap gap-2">
            @if (switchable()) {
              <button
                type="button"
                #switchButton
                [class]="button"
                [attr.aria-label]="'Switch harness of ' + worker().name"
                [attr.aria-expanded]="asking() === 'transition'"
                [disabled]="busy()"
                (click)="ask('transition')"
              >
                Switch harness…
              </button>
            }
            @if (worker().state !== 'ENDING') {
              <button
                type="button"
                #endButton
                [class]="button"
                data-qits-state="decommission"
                [attr.aria-label]="'Decommission ' + worker().name"
                [attr.aria-expanded]="asking() === 'end'"
                [disabled]="busy()"
                (click)="ask('end')"
              >
                Decommission…
              </button>
            }
            @if (forcible()) {
              <button
                type="button"
                #forceButton
                [class]="button"
                data-qits-state="force"
                [attr.aria-label]="'End ' + worker().name + ' by force'"
                [attr.aria-expanded]="asking() === 'force'"
                [disabled]="busy()"
                (click)="ask('force')"
              >
                End by force…
              </button>
            }
          </div>
        }
      </div>

      @if (worker().startRefusal; as why) {
        <p
          class="m-0 text-sm text-danger wrap-anywhere"
          [fieldOf]="worker()"
          [qitsField]="{ derived: ['startRefusal'] }"
        >
          {{ why }}
        </p>
      }
      @if (worker().transitionStatus) {
        <p
          class="m-0 text-sm text-warning-strong wrap-anywhere"
          role="status"
          [fieldOf]="worker()"
          [qitsField]="{ derived: ['transitionStatus', 'transitionTarget'] }"
          data-transition
        >
          {{ transitioning() }}
        </p>
      }
      @if (worker().state === 'ENDING') {
        <p
          class="m-0 text-sm text-warning-strong wrap-anywhere"
          [fieldOf]="worker()"
          [qitsField]="{ derived: ['endingAt', 'endingBy', 'heldBecause'] }"
          data-ending
        >
          @if (endingActor(); as actor) {
            {{ endingPrefix() }}, asked by
            <app-agent-name [name]="actor.name" [agentId]="null" [resolveByName]="actor.resolve" />.
          } @else {
            {{ endingPrefix() }}.
          }
          {{ endingHolds() }}
        </p>
      }
      @if (queued(); as known) {
        @if (known.waitsFor) {
          <p
            class="m-0 text-sm text-fg-soft wrap-anywhere"
            [fieldOf]="known"
            [qitsField]="{ derived: ['waitsFor', 'waitsSince'] }"
            data-waits
          >
            {{ waits(known) }}
          </p>
        }
        <!-- A line above says it already of a worker that ends or does not start. -->
        @if (known.note && worker().state !== 'ENDING' && !worker().startRefusal) {
          <p
            class="m-0 text-sm text-fg-soft wrap-anywhere"
            [fieldOf]="known"
            [qitsField]="{ derived: ['note'] }"
            data-note
          >
            {{ more(known) }}
          </p>
        }
      }

      @if (asking(); as asked) {
        <div
          [class]="
            asked === 'transition'
              ? 'rounded-md border border-line-strong bg-surface-muted px-3 py-2 text-sm text-fg'
              : 'rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-fg'
          "
          role="alertdialog"
          tabindex="-1"
          #dialog
          [attr.aria-label]="question()"
          [attr.aria-describedby]="'worker-question-' + worker().id"
          (keydown.escape)="close()"
          [attr.data-asking]="asked"
        >
          <p
            class="m-0 font-semibold"
            [fieldOf]="worker()"
            [qitsField]="{ derived: ['name', 'state', 'transitionStatus', 'harness'] }"
          >
            {{ question() }}
          </p>
          <div [id]="'worker-question-' + worker().id">
            @if (asked === 'transition') {
              <p class="mt-1 mb-0">
                It gets nothing more, pushes its work and hands over. Once it ends, a replacement
                worker starts on the chosen harness and takes over its open tickets.
              </p>
              <fieldset class="mt-2 m-0 border-0 p-0" [disabled]="busy()" data-target-harnesses>
                <legend class="p-0 text-xs font-semibold text-fg-soft">Target harness</legend>
                <div class="mt-1 flex flex-col gap-1">
                  @for (harness of targetHarnesses(); track harness) {
                    <label class="flex cursor-pointer items-baseline gap-2 py-0.5 text-sm">
                      <input
                        type="radio"
                        [name]="'worker-transition-' + worker().id"
                        class="m-0 shrink-0 translate-y-0.5"
                        [value]="harness"
                        [checked]="chosenHarness() === harness"
                        (change)="selectedHarness.set(harness)"
                      />
                      <span
                        class="min-w-0 wrap-anywhere"
                        [fieldOf]="worker()"
                        [qitsField]="{ derived: ['harness'] }"
                      >
                        <span class="font-medium">{{ harnessName(harness) }}</span>
                        @if (harnessNote(harness); as note) {
                          <span
                            [class]="note.warning ? 'text-warning-strong' : 'text-fg-soft'"
                            [attr.data-harness-status]="harness"
                          >
                            – {{ note.text }}</span
                          >
                        }
                      </span>
                    </label>
                  }
                </div>
              </fieldset>
              @if (worker().openItems.length) {
                <p class="mt-2 mb-0">These tickets move to the replacement worker:</p>
                <app-queue-items
                  label="Tickets moving to the replacement worker"
                  [items]="worker().openItems"
                  [holders]="false"
                  data-moving
                />
              } @else {
                <p uiEmptyText="loaded" class="mt-2 mb-0">It holds no open ticket.</p>
              }
            } @else {
              @if (asked === 'force') {
                <p class="mt-1 mb-0">
                  It ends at once and hands nothing over. Work that it has not pushed can be lost.
                </p>
              } @else {
                <p class="mt-1 mb-0">
                  It gets nothing more, pushes its work and writes on each ticket where it stands.
                  Then it ends. That cannot be taken back.
                </p>
              }
              @if (worker().openItems.length) {
                <p class="mt-2 mb-0">
                  These tickets become unassigned and come first in the queue:
                </p>
                <app-queue-items
                  label="Tickets that become unassigned"
                  [items]="worker().openItems"
                  [holders]="false"
                  data-released
                />
              } @else {
                <p uiEmptyText="loaded" class="mt-2 mb-0">It holds no open ticket.</p>
              }
              @if (mode() === 'ON') {
                <p class="mt-2 mb-0" data-may-follow>
                  The queue is on, so a new worker may follow by itself.
                </p>
              }
            }
          </div>
          <label class="mt-2 block text-xs text-fg-soft">
            Why (optional)
            <input
              type="text"
              maxlength="500"
              class="mt-0.5 block h-8 w-full max-w-md rounded-md border border-line-strong bg-surface px-2 text-sm text-fg"
              [value]="reason()"
              (input)="reason.set(text($event))"
            />
          </label>
          <div class="mt-3 flex flex-wrap gap-2">
            <ui-action-button
              [action]="confirm()"
              [fieldOf]="worker()"
              [qitsField]="{
                derived: ['state', 'runState', 'startRefusal', 'transitionStatus', 'harness'],
              }"
            />
            <ui-action-button [action]="keep()" />
          </div>
        </div>
      }
      @if (refusal(); as refused) {
        <p class="m-0 text-sm text-danger wrap-anywhere" role="alert">
          {{ refused.text }} {{ refused.detail }}
        </p>
      }

      @if (asking()) {
        <!-- The question lists them. -->
      } @else if (worker().openItems.length) {
        <app-queue-items
          [label]="'Open tickets of ' + worker().name"
          [items]="worker().openItems"
          [holders]="false"
        />
      } @else {
        <p uiEmptyText class="m-0 text-sm text-fg-muted">It holds no open ticket.</p>
      }
      <p
        class="m-0 text-xs text-fg-muted wrap-anywhere"
        [fieldOf]="worker()"
        [qitsField]="{ derived: ['createdBy', 'createdAt', 'node', 'lastActivityAt'] }"
        data-facts
      >
        @if (createdActor(); as actor) {
          Made by
          <app-agent-name [name]="actor.name" [agentId]="null" [resolveByName]="actor.resolve" />{{
            factsTail()
          }}
        } @else {
          Made by the queue{{ factsTail() }}
        }
      </p>
    </div>
  `,
})
export class WorkerEntry {
  readonly worker = input.required<Worker>();

  /** What the queue's last pass knew of it: why it gets no more, and what it waits for. */
  readonly queued = input<QueuedWorker | undefined>(undefined);

  /** Lifetime target of tickets per worker from queue settings; undefined while not known. */
  readonly targetPerWorker = input<number | undefined>(undefined);

  /** The queue's mode; undefined while it is not known. */
  readonly mode = input<QueueMode | undefined>(undefined);

  /** The caller may change nothing. */
  readonly readOnly = input(false);

  /** Harnesses that nobody is signed in to. */
  readonly signedOut = input<ReadonlySet<string>>(new Set());

  /** Provider quota entries, shown beside target harnesses. */
  readonly quotas = input<readonly WorkerQuota[]>([]);

  /** It was asked to end, or was ended. */
  readonly ended = output<EndedWorker>();

  /** It started switching to another harness. */
  readonly transitioned = output<TransitionedWorker>();

  /** The service refused it for the caller's role. */
  readonly forbidden = output<void>();

  private readonly end = qitsMutation(WORKER_END, { offline: 'online-only' });
  private readonly transition = qitsMutation(WORKER_TRANSITION, { offline: 'online-only' });

  protected readonly button =
    'inline-flex h-8 cursor-pointer items-center rounded-md border border-line-strong bg-surface px-3 text-sm font-semibold text-fg-soft hover:bg-surface-muted hover:text-fg disabled:cursor-default disabled:opacity-60 aria-expanded:bg-surface-active';

  protected readonly harnessName = harnessName;
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  private readonly switchButton = viewChild<ElementRef<HTMLElement>>('switchButton');
  private readonly endButton = viewChild<ElementRef<HTMLElement>>('endButton');
  private readonly forceButton = viewChild<ElementRef<HTMLElement>>('forceButton');

  protected readonly asked = signal<Asking>(null);
  protected readonly selectedHarness = signal<Harness | null>(null);
  protected readonly reason = signal('');
  protected readonly busy = signal(false);
  protected readonly refusal = signal<WorkersRefusal | null>(null);

  protected readonly shown = computed(() => workerState(this.worker()));
  protected readonly memory = computed(() => workerMemory(this.worker()));
  protected readonly oomKills = computed(() => workerOomKills(this.worker()));
  protected readonly forcible = computed(() => mayForce(this.worker()));

  /** Harnesses other than the worker's own. */
  protected readonly targetHarnesses = computed((): readonly Harness[] =>
    WORKER_HARNESSES.filter((h) => h !== this.worker().harness),
  );

  /** Whether Switch harness… is offered for this worker. */
  protected readonly switchable = computed(
    () =>
      this.worker().state !== 'ENDING' &&
      this.worker().state !== 'ENDED' &&
      !this.worker().transitionStatus &&
      this.targetHarnesses().length > 0,
  );

  /** The target harness currently chosen in the Switch harness dialog. */
  protected readonly chosenHarness = computed((): Harness | null => {
    const picked = this.selectedHarness();
    const targets = this.targetHarnesses();
    if (picked && targets.includes(picked)) return picked;
    const usable = targets.find((h) => !this.signedOut().has(h) && !this.isHeldBack(h));
    return usable ?? targets[0] ?? null;
  });

  /** The open question, as long as its action is still there to be done. */
  protected readonly asking = computed((): Asking => {
    const asked = this.asked();
    if (this.readOnly()) return null;
    if (asked === 'end' && this.worker().state === 'ENDING') return null;
    if (asked === 'force' && !this.forcible()) return null;
    if (asked === 'transition' && !this.switchable()) return null;
    return asked;
  });

  protected readonly question = computed(() => {
    switch (this.asking()) {
      case 'force':
        return `End ${this.worker().name} by force?`;
      case 'transition':
        return `Switch ${this.worker().name} to another harness?`;
      default:
        return `Decommission ${this.worker().name}?`;
    }
  });

  protected readonly transitioning = computed(() => {
    const { transitionTarget, transitionStatus } = this.worker();
    const target = transitionTarget ? harnessName(transitionTarget) : 'another harness';
    if (transitionStatus === 'SPAWNING') {
      return `Switching to ${target} — starting the replacement worker and moving its open tickets.`;
    }
    return `Switching to ${target} — handing over its work before starting the replacement.`;
  });

  protected readonly endingPrefix = computed(() => {
    const { endingAt } = this.worker();
    return `It is ending${endingAt ? ` since ${utcMinute(endingAt)}` : ''}`;
  });

  protected readonly endingActor = computed(() => {
    const { endingBy } = this.worker();
    if (!endingBy) return null;
    return { name: readableName(endingBy), resolve: !endingBy.startsWith('tok-') };
  });

  protected readonly endingHolds = computed(() => {
    const { heldBecause } = this.worker();
    return heldBecause
      ? `What still holds it: ${sentence(inTickets(heldBecause))}`
      : 'It hands over its tickets and then goes.';
  });

  protected readonly createdActor = computed(() => {
    const { createdBy } = this.worker();
    if (!createdBy) return null;
    return { name: readableName(createdBy), resolve: !createdBy.startsWith('tok-') };
  });

  protected readonly factsTail = computed(() => {
    const { createdAt, node, lastActivityAt } = this.worker();
    return `, ${[
      utcMinute(createdAt),
      node ? `on ${node}` : 'on no node yet',
      lastActivityAt ? `last sign of life ${utcMinute(lastActivityAt)}` : 'no sign of life yet',
    ].join(' · ')}`;
  });

  protected readonly confirm = computed((): Action => {
    if (this.asking() === 'transition') {
      return {
        label: this.busy() ? 'Sending…' : 'Switch harness',
        variant: 'success',
        disabled: this.busy() || !this.chosenHarness(),
        callback: () => void this.sendTransition(),
      };
    }
    const force = this.asking() === 'force';
    return {
      label: this.busy() ? 'Sending…' : force ? 'End it by force' : 'Decommission it',
      variant: 'danger',
      disabled: this.busy(),
      callback: () => void this.send(force),
    };
  });

  protected readonly keep = computed((): Action => ({
    label: 'Keep it',
    variant: 'muted',
    disabled: this.busy(),
    callback: () => this.close(),
  }));

  constructor() {
    // A question whose action went away meanwhile does not come back by itself.
    effect(() => {
      if (this.asked() && !this.asking()) this.asked.set(null);
    });
  }

  protected more({ note }: QueuedWorker): string {
    return `${this.mode() === 'DRY' ? 'In the trial it gets' : 'It gets'} no more tickets: ${sentence(inTickets(note ?? ''))}`;
  }

  protected waits({ waitsFor, waitsSince }: QueuedWorker): string {
    // The label last: it is a text of its own, and may end with a time or a verb.
    return `Waiting${waitsSince ? ` since ${utcMinute(waitsSince)}` : ''} for: ${waitsFor}`;
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  /** Sign-in and quota summary beside a target harness option. */
  protected harnessNote(
    harness: Harness,
  ): { readonly text: string; readonly warning: boolean } | null {
    const parts: string[] = [];
    let warning = false;
    if (this.signedOut().has(harness)) {
      parts.push('not signed in');
      warning = true;
    }
    const relevant = this.quotas().filter((q) => q.harness === harness && q.counts);
    const held = relevant.find((q) => q.heldBecause || q.heldUntil);
    if (held) {
      parts.push(`held back (${Math.round(held.usedPercent)}% ${quotaWindowLabel(held.window)})`);
      warning = true;
    } else if (relevant.length) {
      const highest = relevant.reduce((a, b) => (b.usedPercent > a.usedPercent ? b : a));
      parts.push(`${Math.round(highest.usedPercent)}% ${quotaWindowLabel(highest.window)} used`);
    }
    return parts.length ? { text: parts.join(', '), warning } : null;
  }

  private isHeldBack(harness: Harness): boolean {
    return this.quotas().some(
      (q) => q.harness === harness && q.counts && (q.heldBecause || q.heldUntil),
    );
  }

  protected ask(what: Asking): void {
    this.refusal.set(null);
    this.asked.set(this.asked() === what ? null : what);
    if (this.asked() === 'transition') this.selectedHarness.set(null);
    if (this.asked()) this.focus(this.dialog);
  }

  /** Keeps the worker, and goes back to the button that asked. */
  protected close(): void {
    if (this.busy()) return;
    const from =
      this.asked() === 'force'
        ? this.forceButton
        : this.asked() === 'transition'
          ? this.switchButton
          : this.endButton;
    this.asked.set(null);
    this.focus(from);
  }

  private focus(target: Signal<ElementRef<HTMLElement> | undefined>): void {
    afterNextRender(() => target()?.nativeElement.focus(), { injector: this.injector });
  }

  private async sendTransition(): Promise<void> {
    const harness = this.chosenHarness();
    if (this.busy() || !harness) return;
    this.busy.set(true);
    this.refusal.set(null);
    try {
      const reason = this.reason().trim();
      const worker = await this.transition.run({
        path: { workerId: this.worker().id },
        body: reason ? { harness, reason } : { harness },
      });
      this.asked.set(null);
      this.reason.set('');
      if (worker) this.transitioned.emit(worker);
    } catch (failure) {
      const refusal = workersRefusal('transition', failure);
      if (refusal.forbidden) this.forbidden.emit();
      else {
        this.refusal.set(refusal);
        this.focus(this.dialog);
      }
    } finally {
      this.busy.set(false);
    }
  }

  private async send(force: boolean): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.refusal.set(null);
    try {
      const reason = this.reason().trim();
      const worker = await this.end.run({
        path: { workerId: this.worker().id },
        body: reason ? { force, reason } : { force },
      });
      this.asked.set(null);
      this.reason.set('');
      if (worker) this.ended.emit({ worker, force });
    } catch (failure) {
      const refusal = workersRefusal('end', failure);
      if (refusal.forbidden) this.forbidden.emit();
      else {
        this.refusal.set(refusal);
        // Its button could not hold the focus while it was sending.
        this.focus(this.dialog);
      }
    } finally {
      this.busy.set(false);
    }
  }
}

/** Human-readable name for a provider quota window. */
function quotaWindowLabel(window: string): string {
  switch (window) {
    case 'WEEKLY':
      return 'weekly';
    case 'FIVE_HOUR':
      return '5-hour';
    default:
      return window.toLowerCase();
  }
}
