import { isPlatformBrowser } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  PLATFORM_ID,
  signal,
  viewChild,
  type Signal,
} from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsMutation, qitsResource } from '@qits/angular';
import { AGENT_CAPABILITIES } from '$core/agent-configuration/agent-configuration.operations';
import { harnessName } from '$core/agent-configuration/harness-names';
import { followChanges, readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import { pollWhile } from '$core/events/poll-while';
import { refreshOn } from '$core/events/refresh-on';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import { owedReload } from '$core/resources/owed-reload';
import {
  changedSincePass,
  inTickets,
  NEW_WORKER_REST_MS,
  nextWorkerInWords,
  passIsOld,
  sentence,
  WORKERS_EVENTS,
  WORKERS_ITEM_EVENTS,
  WORKERS_POLL_MS,
  WORKERS_READ_ONLY,
  workersReadFailure,
  workersRefusal,
  type WorkersRefusal,
} from '$core/work/workers';
import type { WorkQueueView } from '$core/work/workers.consumes';
import { WORK_QUEUE, WORKER_CREATE, WORKER_LIST } from '$core/work/workers.operations';
import { followAgents } from '$core/workspaces/agents-live';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { QueueItems } from '$patterns/work/queue-items/queue-items';
import { QueueSettings } from '$patterns/work/queue-settings/queue-settings';
import {
  WorkerEntry,
  type EndedWorker,
  type TransitionedWorker,
} from '$patterns/work/worker-entry/worker-entry';
import { WorkerQuotas } from '$patterns/work/worker-quotas/worker-quotas';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/**
 * The Workers page, at `/agents/workers` (qits-5552, moved under Agents in qits-6016): the
 * platform's workers, the agents
 * that do tickets by themselves, and the queue that gives them tickets. Both serve every project, so
 * the page is the same below each one.
 *
 * - **The next worker** (qits-5618), above all: its harness and after how many tickets it comes, or why
 *   none does, and which harnesses its turn went past. Hidden with a service that does not say it.
 * - **The quota** (`app-worker-quotas`, qits-5726): how much of each provider's usage limits is used, and
 *   what holds a harness back, also with the queue off. Hidden with a service that does not say it.
 * - **Settings** (`app-queue-settings`): off, trial or on, the numbers, and the harnesses of new workers.
 *   Beside each harness stands when nobody is signed in to it (`AGENT_CAPABILITIES`).
 * - **Workers** (`WORKER_LIST`, `app-worker-entry`): each with its open tickets, also with the queue
 *   off. **New worker** (`WORKER_CREATE`) and Decommission work with the queue off, too.
 * - **The queue** (`WORK_QUEUE`): what its last pass saw: what is in work, what comes next, what it
 *   leaves alone and why, and what it did or, in the trial, would do. In the trial the lists are what
 *   would be, too: they can hold tickets of a "new worker" that nobody made. Off, there is no pass, and the
 *   page says that instead of showing empty lists. A ticket in a worker's entry is not listed here again;
 *   of the next ones the list shows what one worker gets, of those left alone five, and the rest on demand.
 *
 * New worker rests for a second after an answer. Each press on it has a request key of its own, as an old key answers with the old worker,
 * also with one that has ended. **Try again**, offered while it is not known whether the worker was made,
 * sends the same key, so that it makes no second one.
 *
 * The app does not know the caller's roles: the first change that is refused with 403 takes every
 * control off the page, and the page says who may change it.
 *
 * Staleness (qits-5603): the live stream of qits-workspaces names an agent that changed (any: a worker
 * does not say which it is, `followAgents`) → both, at most every 2 s, and once when the stream is
 * ready again; `WORKERS_ITEM_EVENTS` → both, and while there is no stream (`isAway`) `WORKERS_EVENTS`.
 * Nothing tells of a pass, nor of what holds an ending worker, so both are read every `WORKERS_POLL_MS` while the page is visible, too. A
 * failed read again keeps what was shown, and says so; a pass that is long over is called old.
 */
@Component({
  selector: 'app-agents-workers-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    EmptyText,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsField,
    QueueItems,
    QueueSettings,
    Spinner,
    WorkerEntry,
    WorkerQuotas,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-6 pb-12">
      <app-page-layout title="Workers" [actions]="actions()">
        <p class="mt-0 mb-4 max-w-[48rem] text-sm text-fg-soft">
          Workers are agents that do tickets and epics by themselves. The queue gives them the next
          ones. Both serve all projects.
        </p>
        @if (readOnly()) {
          <p
            class="mt-0 mb-4 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="status"
            tabindex="-1"
            #readOnlyLine
            data-read-only
          >
            {{ readOnlyText }}
          </p>
        }
        @if (refusal(); as refused) {
          <div
            class="mb-4 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
            role="alert"
            data-refused
          >
            <p class="m-0 wrap-anywhere">{{ refused.text }}</p>
            @if (refused.detail) {
              <p class="mt-1 mb-0 text-xs wrap-anywhere">{{ refused.detail }}</p>
            }
            @if (refused.unknown) {
              <ui-action-button class="mt-2" [action]="again()" />
            }
          </div>
        }
        @if (made(); as name) {
          <p
            class="mt-0 mb-4 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
            role="status"
            data-made
          >
            {{ name }} is made and starts now.
            @if (queue(); as shown) {
              <span [qitsEntity]="shown" entityKey="mode"
                ><span [fieldOf]="shown" [qitsField]="marks.mode">{{
                  shown.mode === 'ON'
                    ? 'It gets tickets when the queue has some for it. Without one, the queue may end it after an hour.'
                    : 'It waits for tickets that somebody assigns to it, because the queue is not on.'
                }}</span></span
              >
            }
          </p>
        }
        @if (transitioned(); as moved) {
          <div
            class="mb-4 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
            role="status"
            tabindex="-1"
            #transitionedLine
            data-transitioned
          >
            <p class="m-0">
              {{ moved.name }} is switching to
              {{
                moved.transitionTarget ? harnessName(moved.transitionTarget) : 'another harness'
              }}. It hands over its work first, then a replacement worker starts.
            </p>
            @if (moved.openItems.length) {
              <p class="mt-1 mb-0">These tickets move to the replacement worker:</p>
              <app-queue-items
                label="Tickets moving to the replacement worker"
                [items]="moved.openItems"
                [holders]="false"
              />
            }
          </div>
        }
        @if (ended(); as end) {
          <div
            class="mb-4 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
            role="status"
            tabindex="-1"
            #endedLine
            data-ended
          >
            <p class="m-0">
              @if (end.force) {
                {{ end.worker.name }} was ended by force.
              } @else {
                {{ end.worker.name }} gets nothing more and hands over. Then it ends.
              }
            </p>
            @if (end.worker.leftOver) {
              <p class="mt-1 mb-0 text-danger-strong wrap-anywhere">
                Left behind: {{ end.worker.leftOver }}
              </p>
            }
            @if (end.worker.openItems.length) {
              <p class="mt-1 mb-0">
                {{ end.force ? 'These tickets are' : 'After that, these tickets are' }} unassigned
                and come first in the queue:
              </p>
              <app-queue-items
                label="Unassigned tickets"
                [items]="end.worker.openItems"
                [holders]="false"
              />
            }
            @if (mode() === 'ON') {
              <p class="mt-1 mb-0">The queue is on, so a new worker may follow by itself.</p>
            }
          </div>
        }

        @if (queue(); as shown) {
          @if (nextWorker(); as said) {
            <div
              class="mb-6 rounded-md border border-line bg-surface-muted px-3 py-2 text-fg"
              [qitsEntity]="shown"
              entityKey="mode"
              data-next-worker
            >
              <p
                class="m-0 font-semibold wrap-anywhere"
                [fieldOf]="shown"
                [qitsField]="marks.nextWorker"
              >
                {{ said }}
              </p>
              @for (passed of shown.nextWorker.passedOver; track passed.harness) {
                <p
                  class="mt-1 mb-0 text-sm text-warning-strong wrap-anywhere"
                  [fieldOf]="shown"
                  [qitsField]="marks.passedOver"
                  data-passed-over
                >
                  {{ harnessName(passed.harness) }} is passed over:
                  {{ sentence(inTickets(passed.reason)) }}
                </p>
              }
              @if (shown.mode === 'DRY') {
                <p class="mt-1 mb-0 text-sm text-fg-soft" data-next-trial>
                  In the trial it is not made.
                </p>
              }
            </div>
          }
          <app-worker-quotas [qitsEntityList]="queueRead" [queue]="shown" [now]="now()" />
        }

        <div class="flex flex-col gap-10">
          <section aria-labelledby="settings-heading">
            <h2 id="settings-heading" class="m-0 mb-2 text-lg font-semibold">Settings</h2>
            <ui-load-failure
              class="mb-2"
              [message]="queueFailure()"
              [class.hidden]="!queueFailure()"
              (retry)="reload()"
            />
            <ui-spinner
              class="min-h-32"
              [state]="queueState()"
              [class.hidden]="queueState() === 'error'"
            >
              @if (queue(); as shown) {
                <app-queue-settings
                  [qitsEntityList]="queueRead"
                  [queue]="shown"
                  [readOnly]="readOnly()"
                  [signedOut]="signedOut()"
                  (changedTo)="hasChanged($event)"
                  (forbidden)="forbid()"
                />
              }
            </ui-spinner>
          </section>

          <section aria-labelledby="workers-heading">
            <h2 id="workers-heading" class="m-0 mb-2 text-lg font-semibold">Workers</h2>
            @if (list()?.enabled === false) {
              <p class="mt-0 mb-2 text-sm text-warning-strong" role="status" data-switched-off>
                Workers are switched off on this platform, so no new one can be made.
              </p>
            }
            <ui-load-failure
              class="mb-2"
              [message]="workersFailure()"
              [class.hidden]="!workersFailure()"
              (retry)="reload()"
            />
            <ui-spinner
              class="min-h-16"
              [state]="workersState()"
              [class.hidden]="workersState() === 'error'"
            >
              @if (list()?.workers?.length) {
                <ul
                  class="m-0 flex list-none flex-col gap-3 p-0"
                  aria-label="Workers"
                  [qitsEntityList]="workers"
                >
                  @for (worker of list()?.workers; track worker.id) {
                    <li
                      app-worker-entry
                      [worker]="worker"
                      [mode]="mode()"
                      [queued]="queued().get(worker.id)"
                      [targetPerWorker]="queue()?.settings?.targetPerWorker"
                      [readOnly]="readOnly()"
                      [signedOut]="signedOut()"
                      [quotas]="queue()?.quotas ?? []"
                      (ended)="hasEnded($event)"
                      (transitioned)="hasTransitioned($event)"
                      (forbidden)="forbid()"
                    ></li>
                  }
                </ul>
              } @else {
                <p uiEmptyText class="m-0 text-sm text-fg-muted">There is no worker.</p>
              }
            </ui-spinner>
          </section>

          @if (queue(); as shown) {
            <div [qitsEntityList]="queueRead">
              <section aria-labelledby="queue-heading" [qitsEntity]="shown" entityKey="mode">
                <h2 id="queue-heading" class="m-0 mb-1 text-lg font-semibold">The queue</h2>
                @if (shown.mode === 'OFF') {
                  <p class="m-0 text-sm text-fg-soft" data-queue-off>
                    The queue is off, so it plans nothing and there is nothing to show here. Workers
                    keep the tickets they have.
                  </p>
                } @else if (!shown.passedAt) {
                  <p class="m-0 text-sm text-fg-soft" role="status" data-no-pass>
                    The queue has not looked at the tickets yet. That takes up to half a minute.
                  </p>
                } @else {
                  <p
                    class="mt-0 mb-1 text-xs text-fg-muted"
                    [fieldOf]="shown"
                    [qitsField]="marks.passedAt"
                    data-passed
                  >
                    As of {{ minute(shown.passedAt) }}.
                    @if (waitsForPass()) {
                      The settings changed after that: they count from the next look on.
                    }
                  </p>
                  @if (old()) {
                    <p class="mt-0 mb-2 text-sm text-warning-strong" role="status" data-old>
                      These lists are old: the queue looks every half minute, and it has not for
                      more than five minutes.
                    </p>
                  }
                  @if (shown.mode === 'DRY') {
                    <p class="mt-0 mb-2 text-sm text-fg-soft" data-trial>
                      This is the trial: nothing of it is done. The lists show how it would be.
                    </p>
                  }
                  <h3 class="mt-4 mb-1 text-sm font-semibold">
                    <span [fieldOf]="shown" [qitsField]="marks.mode">{{
                      shown.mode === 'DRY' ? 'Would be in work' : 'In work'
                    }}</span
                    >: <span [fieldOf]="shown" [qitsField]="marks.open">{{ shown.open }}</span>
                  </h3>
                  @if (shown.note) {
                    <p
                      class="mt-0 mb-1 text-sm text-fg-soft wrap-anywhere"
                      role="status"
                      [fieldOf]="shown"
                      [qitsField]="marks.note"
                      data-queue-note
                    >
                      {{ inTickets(shown.note) }}
                    </p>
                  }
                  @if (shown.items.length) {
                    @if (withWorkers(); as told) {
                      <p
                        class="mt-0 mb-1 text-sm text-fg-soft"
                        [fieldOf]="shown"
                        [qitsField]="marks.items"
                        data-with-workers
                      >
                        {{ told }}
                      </p>
                    }
                    @if (elsewhere().length) {
                      <app-queue-items
                        [label]="shown.mode === 'DRY' ? 'Would be in work' : 'In work'"
                        [items]="elsewhere()"
                      />
                    }
                  } @else {
                    <p uiEmptyText class="m-0 text-sm text-fg-muted">Nothing is in work.</p>
                  }

                  <h3 class="mt-6 mb-1 text-sm font-semibold">
                    Next:
                    <span [fieldOf]="shown" qitsField="waiting">{{ shown.waiting }}</span>
                  </h3>
                  @if (shown.next.length) {
                    <p
                      class="mt-0 mb-1 text-sm text-fg-soft"
                      [fieldOf]="shown"
                      [qitsField]="marks.taken"
                      data-taken
                    >
                      {{ taken(shown) }}
                    </p>
                    <app-queue-items
                      label="Next"
                      [items]="shown.next"
                      [first]="shown.settings.perWorker"
                    />
                    @if (shown.waiting > shown.next.length) {
                      <p class="mt-1 mb-0 text-xs text-fg-muted" data-more>
                        The list ends after the first
                        <span [fieldOf]="shown" [qitsField]="marks.next">{{
                          shown.next.length
                        }}</span
                        >.
                      </p>
                    }
                  } @else {
                    <p uiEmptyText class="m-0 text-sm text-fg-muted">Nothing waits.</p>
                  }

                  <h3 class="mt-6 mb-1 text-sm font-semibold">
                    Left alone, and why:
                    <span [fieldOf]="shown" [qitsField]="marks.heldUp">{{
                      shown.heldUp.length
                    }}</span>
                  </h3>
                  @if (shown.heldUp.length) {
                    <app-queue-items
                      label="Left alone"
                      [items]="shown.heldUp"
                      [first]="leftAloneFirst"
                    />
                  } @else {
                    <p uiEmptyText class="m-0 text-sm text-fg-muted">Nothing is left alone.</p>
                  }

                  <h3
                    class="mt-6 mb-1 text-sm font-semibold"
                    [fieldOf]="shown"
                    [qitsField]="marks.mode"
                    data-actions-heading
                  >
                    {{ shown.mode === 'DRY' ? 'What it would do now' : 'What it did last' }}
                  </h3>
                  @if (shown.actions.length) {
                    <ul class="m-0 list-none p-0 text-sm" aria-label="Actions">
                      @for (action of shown.actions; track $index) {
                        <li
                          class="flex flex-wrap gap-x-3 border-b border-line-subtle py-1.5 last:border-b-0"
                          [qitsEntity]="action"
                          entityKey="at"
                        >
                          @if (shown.mode === 'ON') {
                            <span
                              class="text-xs leading-5 whitespace-nowrap text-fg-muted"
                              [fieldOf]="action"
                              [qitsField]="marks.at"
                              >{{ minute(action.at) }}</span
                            >
                          }
                          <span
                            class="min-w-0 wrap-anywhere"
                            [fieldOf]="action"
                            [qitsField]="marks.text"
                            >{{ inTickets(action.text) }}</span
                          >
                        </li>
                      }
                    </ul>
                  } @else {
                    <p uiEmptyText class="m-0 text-sm text-fg-muted">Nothing.</p>
                  }
                }
              </section>
            </div>
          }
        </div>
      </app-page-layout>
    </div>
  `,
})
export class AgentsWorkersPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly injector = inject(Injector);
  private readonly readOnlyLine = viewChild<ElementRef<HTMLElement>>('readOnlyLine');
  private readonly endedLine = viewChild<ElementRef<HTMLElement>>('endedLine');
  private readonly transitionedLine = viewChild<ElementRef<HTMLElement>>('transitionedLine');

  /** The live stream of the agents. */
  private readonly live = followAgents();

  /** In the browser only: the server render holds no token. */
  protected readonly queueRead = qitsResource(
    readSettled(WORK_QUEUE, () => this.live()),
    () => (this.browser ? {} : undefined),
    { showsReloadError: true },
  );
  protected readonly workers = qitsResource(
    readSettled(WORKER_LIST, () => this.live()),
    () => (this.browser ? {} : undefined),
    { showsReloadError: true },
  );

  protected readonly queue = computed(() =>
    this.queueRead.hasValue() ? this.queueRead.value() : undefined,
  );
  protected readonly list = computed(() =>
    this.workers.hasValue() ? this.workers.value() : undefined,
  );
  protected readonly mode = computed(() => this.queue()?.mode);
  /** Read only where the service has the setting; the page works without the answer. */
  protected readonly capabilities = qitsResource(AGENT_CAPABILITIES, () =>
    this.hasHarnesses() ? {} : undefined,
  );
  private readonly hasHarnesses = computed(() => !!harnessesOf(this.queue()).length);

  /**
   * The harnesses that nobody is signed in to, as their last report said. One that the queue would
   * take next is signed in, whatever an older report says; one that was never probed is not known.
   */
  protected readonly signedOut = computed((): ReadonlySet<string> => {
    const reports = this.capabilities.hasValue() ? this.capabilities.value()?.harnesses : undefined;
    const next = this.queue()?.nextWorker?.harness;
    return new Set(
      (reports ?? [])
        .filter(
          ({ harness, authenticated, shipped }) => !shipped && !authenticated && harness !== next,
        )
        .map(({ harness }) => harness),
    );
  });

  protected readonly nextWorker = computed(() => {
    const queue = this.queue();
    return queue ? nextWorkerInWords(queue) : '';
  });

  protected readonly queueState = computed(() => loadState(this.queueRead));
  protected readonly workersState = computed(() => loadState(this.workers));

  /** Why the last read failed, the first or a later one; empty when it did not. */
  protected readonly queueFailure = computed(() => failureOf('The queue', this.queueRead));
  protected readonly workersFailure = computed(() => failureOf('The workers', this.workers));

  /** What the queue knows of each worker, by its id. */
  protected readonly queued = computed(
    () => new Map((this.queue()?.workers ?? []).map((worker) => [worker.id, worker])),
  );

  /** The tickets in work that no worker's entry on the page shows; all while the workers are not known. */
  protected readonly elsewhere = computed(() => {
    const shown = new Set(
      (this.list()?.workers ?? []).flatMap(({ openItems }) =>
        openItems.map(({ qualifiedId }) => qualifiedId),
      ),
    );
    return (this.queue()?.items ?? []).filter(({ qualifiedId }) => !shown.has(qualifiedId));
  });

  /** Says how many tickets in work only the workers' entries show; empty for none. */
  protected readonly withWorkers = computed(() => {
    const rest = this.elsewhere().length;
    const left = (this.queue()?.items.length ?? 0) - rest;
    if (!left) return '';
    const which = rest ? `${left} of them` : left === 1 ? 'It' : 'All of them';
    return `${which} ${left === 1 ? 'stands' : 'stand'} with the workers above${rest ? ', the others here' : ''}.`;
  });

  /** The time of the last read, against which the pass and the resets are judged. */
  protected readonly now = signal(Date.now());
  protected readonly old = computed(() => {
    const queue = this.queue();
    return !!queue && passIsOld(queue, this.now());
  });
  protected readonly waitsForPass = computed(() => {
    const queue = this.queue();
    return !!queue && changedSincePass(queue);
  });

  protected readonly marks = {
    passedAt: { derived: ['passedAt'] },
    mode: { derived: ['mode'] },
    next: { derived: ['next'] },
    open: { derived: ['open'] },
    at: { derived: ['at'] },
    note: { derived: ['note'] },
    items: { derived: ['items'] },
    heldUp: { derived: ['heldUp'] },
    taken: { derived: ['mode', 'waiting', 'settings.perWorker'] },
    text: { derived: ['text'] },
    nextWorker: {
      derived: [
        'mode',
        'waiting',
        'nextWorker.harness',
        'nextWorker.itemsLeft',
        'nextWorker.reason',
      ],
    },
    passedOver: { derived: ['nextWorker.passedOver'] },
  } as const;
  protected readonly inTickets = inTickets;
  protected readonly sentence = sentence;
  protected readonly harnessName = harnessName;
  protected readonly leftAloneFirst = 5;
  protected readonly minute = (instant: string) => utcMinute(instant);
  protected readonly readOnlyText = WORKERS_READ_ONLY;

  /** A change was refused for the caller's role. */
  protected readonly readOnly = signal(false);

  private readonly creating = qitsMutation(WORKER_CREATE, { offline: 'online-only' });
  protected readonly busy = signal(false);
  /** Just answered: see {@link NEW_WORKER_REST_MS}. */
  private readonly resting = signal(false);
  private restTimer: ReturnType<typeof setTimeout> | undefined;
  /** The key of the last press on New worker; Try again sends it again. */
  private requestKey = '';
  protected readonly made = signal<string | null>(null);
  protected readonly ended = signal<EndedWorker | null>(null);
  protected readonly transitioned = signal<TransitionedWorker | null>(null);
  protected readonly refusal = signal<WorkersRefusal | null>(null);

  protected readonly actions = computed((): readonly Action[] =>
    this.readOnly()
      ? []
      : [
          {
            label: this.busy() ? 'Making it…' : 'New worker',
            variant: 'success',
            disabled: this.busy() || this.resting() || this.list()?.enabled === false,
            callback: () => void this.create(),
          },
        ],
  );

  protected readonly again = computed((): Action => ({
    label: 'Try again',
    variant: 'muted',
    disabled: this.busy(),
    callback: () => void this.create(true),
  }));

  private readonly rereadQueue = owedReload(this.queueRead);
  private readonly rereadWorkers = owedReload(this.workers);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.restTimer));
    refreshOn({
      names: WORKERS_EVENTS,
      when: ({ name }) => isAway(this.live()) || WORKERS_ITEM_EVENTS.includes(name ?? ''),
      refresh: () => this.reload(),
    });
    followChanges(this.live, () => this.reload());
    pollWhile({ active: () => true, everyMs: WORKERS_POLL_MS, refresh: () => this.reload() });
  }

  /** How many of the next tickets one worker gets. */
  protected taken({ mode, waiting, settings: { perWorker } }: WorkQueueView): string {
    const takes = `The next worker ${mode === 'DRY' ? 'would take' : 'takes'}`;
    if (waiting <= perWorker) return `${takes} ${waiting === 1 ? 'it' : 'all of them'}.`;
    return `${takes} the first${perWorker === 1 ? '' : ` ${perWorker}`}.`;
  }

  protected reload(): void {
    this.now.set(Date.now());
    this.rereadQueue();
    this.rereadWorkers();
  }

  protected forbid(): void {
    this.readOnly.set(true);
    this.refusal.set(null);
    this.focus(this.readOnlyLine);
  }

  protected hasChanged(queue: WorkQueueView): void {
    this.queueRead.set(queue);
    this.reload();
  }

  protected hasEnded(ended: EndedWorker): void {
    this.said();
    this.ended.set(ended);
    this.focus(this.endedLine);
    this.reload();
  }

  protected hasTransitioned(worker: TransitionedWorker): void {
    this.said();
    this.transitioned.set(worker);
    this.focus(this.transitionedLine);
    this.reload();
  }

  protected async create(again = false): Promise<void> {
    if (this.busy() || (!again && this.resting())) return;
    this.busy.set(true);
    this.said();
    if (!again) this.requestKey = crypto.randomUUID();
    try {
      const worker = await this.creating.run({ body: { requestKey: this.requestKey } });
      this.made.set(worker?.name ?? 'The worker');
    } catch (failure) {
      const refusal = workersRefusal('create', failure);
      if (refusal.forbidden) this.forbid();
      else this.refusal.set(refusal);
    } finally {
      this.busy.set(false);
      this.rest();
    }
    this.reload();
  }

  private rest(): void {
    this.resting.set(true);
    clearTimeout(this.restTimer);
    this.restTimer = setTimeout(() => this.resting.set(false), NEW_WORKER_REST_MS);
  }

  /** The control that was pressed is gone: the focus goes to what the page says instead. */
  private focus(line: Signal<ElementRef<HTMLElement> | undefined>): void {
    afterNextRender(() => line()?.nativeElement.focus(), { injector: this.injector });
  }

  /** Takes back what the page said about the last action. */
  private said(): void {
    this.made.set(null);
    this.ended.set(null);
    this.transitioned.set(null);
    this.refusal.set(null);
  }
}

/** The harnesses set for new workers; none from a service before qits-5618. */
function harnessesOf(queue: WorkQueueView | undefined): readonly string[] {
  return (queue?.settings.harnesses as readonly string[] | undefined) ?? [];
}

/** Why the last read of `what` failed, in words; empty when it did not. */
function failureOf(
  what: string,
  read: { status(): string; error(): unknown; reloadError(): unknown },
): string {
  if (read.status() === 'error') return workersReadFailure(what, read.error());
  return read.reloadError() === undefined
    ? ''
    : `${workersReadFailure(what, read.reloadError())} What you see is from before.`;
}
