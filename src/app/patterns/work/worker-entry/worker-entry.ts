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
import type { EndWorkerResponses } from '../../../api/projects';
import { harnessName } from '$core/agent-configuration/harness-names';
import { utcMinute } from '$core/projects/release-requests';
import {
  mayForce,
  workerMemory,
  workerOomKills,
  workersRefusal,
  workerState,
  type QueueMode,
  type WorkersRefusal,
  inTickets,
  readableName,
  sentence,
} from '$core/work/workers';
import type { END_WORKER, QueuedWorker, WorkerEntry as Worker } from '$core/work/workers.consumes';
import { WORKER_END } from '$core/work/workers.operations';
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

/** What is asked before it is done. */
type Asking = 'end' | 'force' | null;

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
  imports: [ActionButton, Chip, EmptyText, QitsEntity, QitsField, QueueItems],
  host: { class: 'block rounded-md border border-line bg-surface p-3' },
  template: `
    <div
      class="flex flex-col gap-2"
      [qitsEntity]="worker()"
      entityKey="id"
      [attr.data-worker]="worker().name"
    >
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 class="m-0 text-sm font-semibold" [fieldOf]="worker()" qitsField="name">
          {{ worker().name }}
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
            derived: ['state', 'runState', 'activity', 'startRefusal', 'waitsForQuota'],
          }"
        />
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
      @if (worker().state === 'ENDING') {
        <p
          class="m-0 text-sm text-warning-strong wrap-anywhere"
          [fieldOf]="worker()"
          [qitsField]="{ derived: ['endingAt', 'endingBy', 'heldBecause'] }"
          data-ending
        >
          {{ ending() }}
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
          class="rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-fg"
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
            [qitsField]="{ derived: ['name', 'state'] }"
          >
            {{ question() }}
          </p>
          <div [id]="'worker-question-' + worker().id">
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
              <p class="mt-2 mb-0">These tickets become unassigned and come first in the queue:</p>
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
              [qitsField]="{ derived: ['state', 'runState', 'startRefusal'] }"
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
        {{ facts() }}
      </p>
    </div>
  `,
})
export class WorkerEntry {
  readonly worker = input.required<Worker>();

  /** What the queue's last pass knew of it: why it gets no more, and what it waits for. */
  readonly queued = input<QueuedWorker | undefined>(undefined);

  /** The queue's mode; undefined while it is not known. */
  readonly mode = input<QueueMode | undefined>(undefined);

  /** The caller may change nothing. */
  readonly readOnly = input(false);

  /** It was asked to end, or was ended. */
  readonly ended = output<EndedWorker>();

  /** The service refused it for the caller's role. */
  readonly forbidden = output<void>();

  private readonly end = qitsMutation(WORKER_END, { offline: 'online-only' });

  protected readonly button =
    'inline-flex h-8 cursor-pointer items-center rounded-md border border-line-strong bg-surface px-3 text-sm font-semibold text-fg-soft hover:bg-surface-muted hover:text-fg disabled:cursor-default disabled:opacity-60 aria-expanded:bg-surface-active';

  protected readonly harnessName = harnessName;
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  private readonly endButton = viewChild<ElementRef<HTMLElement>>('endButton');
  private readonly forceButton = viewChild<ElementRef<HTMLElement>>('forceButton');

  protected readonly asked = signal<Asking>(null);
  protected readonly reason = signal('');
  protected readonly busy = signal(false);
  protected readonly refusal = signal<WorkersRefusal | null>(null);

  protected readonly shown = computed(() => workerState(this.worker()));
  protected readonly memory = computed(() => workerMemory(this.worker()));
  protected readonly oomKills = computed(() => workerOomKills(this.worker()));
  protected readonly forcible = computed(() => mayForce(this.worker()));

  /** The open question, as long as its action is still there to be done. */
  protected readonly asking = computed((): Asking => {
    const asked = this.asked();
    if (this.readOnly()) return null;
    if (asked === 'end' && this.worker().state === 'ENDING') return null;
    if (asked === 'force' && !this.forcible()) return null;
    return asked;
  });

  protected readonly question = computed(() =>
    this.asking() === 'force'
      ? `End ${this.worker().name} by force?`
      : `Decommission ${this.worker().name}?`,
  );

  protected readonly ending = computed(() => {
    const { endingAt, endingBy, heldBecause } = this.worker();
    const since = endingAt ? ` since ${utcMinute(endingAt)}` : '';
    const by = endingBy ? `, asked by ${readableName(endingBy)}` : '';
    const holds = heldBecause
      ? `What still holds it: ${sentence(inTickets(heldBecause))}`
      : 'It hands over its tickets and then goes.';
    return `It is ending${since}${by}. ${holds}`;
  });

  protected readonly facts = computed(() => {
    const { createdBy, createdAt, node, lastActivityAt } = this.worker();
    return [
      `Made by ${createdBy ? readableName(createdBy) : 'the queue'}, ${utcMinute(createdAt)}`,
      node ? `on ${node}` : 'on no node yet',
      lastActivityAt ? `last sign of life ${utcMinute(lastActivityAt)}` : 'no sign of life yet',
    ].join(' · ');
  });

  protected readonly confirm = computed((): Action => {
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

  protected ask(what: Asking): void {
    this.refusal.set(null);
    this.asked.set(this.asked() === what ? null : what);
    if (this.asked()) this.focus(this.dialog);
  }

  /** Keeps the worker, and goes back to the button that asked. */
  protected close(): void {
    if (this.busy()) return;
    const from = this.asked() === 'force' ? this.forceButton : this.endButton;
    this.asked.set(null);
    this.focus(from);
  }

  private focus(target: Signal<ElementRef<HTMLElement> | undefined>): void {
    afterNextRender(() => target()?.nativeElement.focus(), { injector: this.injector });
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
