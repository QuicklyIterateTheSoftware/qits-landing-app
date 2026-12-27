import { isPlatformBrowser } from '@angular/common';
import { plainText } from '$core/release/ansi';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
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
  stay,
} from '@qits/angular';
import { requestStateLabel } from '$core/projects/release-request-states';
import { SelectedProject } from '$core/projects/selected-project';
import {
  aboutProjectSteps,
  aboutStep,
  RELEASE_STEP_EVENTS,
} from '$core/release/release-step-events';
import { followStep } from '$core/release/live-reads';
import { followRequest } from '$core/release/release-live';
import { liveStepTests, readStep } from '$core/release/live-step-tests';
import { countsTests, failedTests } from '$core/release/step-tests';
import type { ReleaseStep } from '$core/release/release-steps.consumes';
import {
  CANCEL_RELEASE_STEP,
  PROJECT_RELEASE_STEP,
  RERUN_RELEASE_STEP,
} from '$core/release/release-steps.operations';
import {
  cancelRefusal,
  endedAs,
  formatMb,
  formatUntil,
  isLiveStep,
  overdue,
  queueChip,
  requestRefOf,
  stepParams,
  stepTarget,
  rerunNote,
  rerunRefusal,
  stepDuration,
  stepStateLabel,
  stepTone,
} from '$core/release/release-steps';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { refusedBy } from '$core/release-requests/release-request-writes';
import { isMissing } from '$core/resources/resource-family';
import { loadState } from '$core/resources/load-state';
import { ticking } from '$core/time/clock';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { StepLog } from '$patterns/release-requests/step-log/step-log';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { TestCountView } from '$ui/components/test-count/test-count';

/**
 * One step run of the open project, at `/projects/<slug>/releases/builds/<stepRunId>` (qits-3953):
 * the step, its place in the queue, its facts and its log, and Cancel or Rerun.
 *
 * - Header: the state, its place (`running`, `next #2`, `waiting`), phase and step, attempt.
 * - Why it is not running (the queue's reason), how it ended (exit code, OOM, failure, detail), or
 *   why it was skipped (its detail, qits-4253).
 * - Facts: its request (the request's page, `open-build-step-request`), repository, worktree,
 *   target, memory asked for and held, queued, started, ended, how long it ran against what it
 *   usually takes, how many tests it ran (`ui-test-count`, qits-5228), and the predicted start and
 *   finish.
 * - Failed tests: the first 20 names its count has, and how many more there are.
 * - Log: `app-step-log`, live while the step runs, the stored tail after.
 * - Cancel (a live step; the first press asks for an optional reason and "Confirm cancel?") and
 *   Rerun (an ended step: runs again the pipeline that holds it, then opens the step the service
 *   answers). A refusal is said as the service gives it; a 409 is explained (`cancelRefusal`,
 *   `rerunRefusal`).
 *
 * Reads the step through its project (`PROJECT_RELEASE_STEP`, `getProjectReleaseStep`), in the
 * browser only. A 404 is "No step <id> in this project".
 *
 * Staleness (qits-5566): the live stream of the step's request at qits-release → the step, when its
 * own row changed, and while it has not started when its request's did (its place in the queue;
 * `followStep`). While there is no stream: while the step is live, `RELEASE_STEP_EVENTS` naming the open project
 * (`aboutProjectSteps`: another step's start moves this one's place in the queue); once it ended,
 * only events of its own step or request (`aboutStep`) → the step, debounced 1 s. The log follows
 * its own step's events (`app-step-log`). The clock moves (`ticking`) while the step is live. No event
 * tells its test count: while it runs and may have tests, the step alone is read every 10 s for it
 * (`liveStepTests`), which leaves the step on show, and so its log, as it is.
 */
@Component({
  selector: 'app-build-step-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsExit,
    QitsField,
    Spinner,
    StepLog,
    TestCountView,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Build step" [actions]="actions()">
        <p class="mt-0 mb-4 text-sm">
          <a
            class="font-semibold text-accent no-underline hover:underline"
            [qitsExit]="leaving.back"
            [exitParams]="{ slug: slug() }"
            [exitCurrent]="null"
            data-back
            >← Builds</a
          >
        </p>
        @if (cancelling_()) {
          <div class="mb-3 flex flex-wrap items-center justify-end gap-2">
            <input
              class="h-8 min-w-48 rounded-md border border-line-strong px-2 text-sm"
              type="text"
              [value]="reason()"
              (input)="reason.set($any($event.target).value)"
              placeholder="Why (optional)"
              aria-label="Reason for cancelling this step"
            />
          </div>
        }
        @if (refusal(); as refusal) {
          <p class="mt-0 mb-3 text-right text-sm text-danger" role="alert" data-refusal>
            {{ refusal }}
          </p>
        }
        @if (note(); as note) {
          <p class="mt-0 mb-3 text-right text-sm text-fg-soft" role="status" data-note>
            {{ note }}
          </p>
        }
        <ui-load-failure
          message="This build step could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="read.reload()"
        />
        @if (missing()) {
          <p class="m-0 px-3 py-8 text-center text-sm text-fg-muted" data-missing>
            No step {{ stepRunId() }} in this project.
            <a
              class="text-accent no-underline hover:underline"
              [qitsExit]="leaving.back"
              [exitParams]="{ slug: slug() }"
              [exitCurrent]="null"
              >Back to Builds</a
            >
          </p>
        }
        <ui-spinner
          [state]="state()"
          class="min-h-48"
          [class.hidden]="state() === 'error' || missing()"
        >
          @if (shown(); as step) {
            <article [qitsEntity]="step" entityKey="id" data-step>
              <header class="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <ui-chip
                  [label]="stateLabel(step.state)"
                  [tone]="tone(step.state)"
                  [fieldOf]="step"
                  [qitsField]="marks.state"
                />
                @if (place(step); as place) {
                  <ui-chip
                    [label]="place.label"
                    [tone]="place.tone"
                    [fieldOf]="step"
                    [qitsField]="marks.place"
                    data-place
                  />
                }
                <h2
                  class="m-0 text-lg font-semibold wrap-anywhere"
                  [fieldOf]="step"
                  [qitsField]="marks.title"
                >
                  {{ step.phase }} · {{ step.step }}
                </h2>
                @if ((step.attempt ?? 1) > 1) {
                  <span class="text-sm text-fg-muted" [fieldOf]="step" qitsField="attempt"
                    >attempt {{ step.attempt }}</span
                  >
                }
              </header>

              @if (step.queue?.reason; as reason) {
                <p
                  class="mt-0 mb-4 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-fg"
                  role="status"
                  [fieldOf]="step"
                  [qitsField]="marks.reason"
                  data-reason
                >
                  {{ reason }}
                </p>
              }
              @if (ended(step) || (saysWhy(step.state) && step.detail)) {
                <div
                  class="mt-0 mb-4 rounded-md border px-3 py-2 text-sm"
                  [class]="
                    step.state === 'FAILED'
                      ? 'border-danger-line bg-danger-soft text-fg'
                      : 'border-line bg-surface-muted text-fg-soft'
                  "
                  role="status"
                  data-ended
                >
                  @if (ended(step); as ended) {
                    <p class="m-0 font-semibold" [fieldOf]="step" [qitsField]="marks.ended">
                      {{ ended }}
                    </p>
                  }
                  @if (step.detail) {
                    <p
                      class="mt-1 mb-0 wrap-anywhere"
                      [fieldOf]="step"
                      [qitsField]="{ derived: ['detail'] }"
                    >
                      {{ plain(step.detail) }}
                    </p>
                  }
                </div>
              }

              <dl
                class="mt-0 mb-6 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm"
                aria-label="Facts"
                data-facts
              >
                <dt class="text-fg-muted">Request</dt>
                <dd class="m-0" [fieldOf]="step" [qitsField]="marks.request">
                  <a
                    class="font-mono text-accent no-underline hover:underline"
                    [qitsExit]="requesting.request"
                    [exitParams]="{ slug: slug(), requestId: ref(step) }"
                    data-request
                    >{{ ref(step) }}</a
                  >
                  <span class="text-fg-soft"> · {{ requestStateLabel(step.requestState) }}</span>
                </dd>
                <dt class="text-fg-muted">Repository</dt>
                <dd class="m-0 wrap-anywhere" [fieldOf]="step" qitsField="repository">
                  {{ step.repository }}
                </dd>
                <dt class="text-fg-muted">Worktree</dt>
                <dd class="m-0 wrap-anywhere" [fieldOf]="step" [qitsField]="marks.worktree">
                  <span class="text-fg-soft">{{ (step.worktreeKind ?? '').toLowerCase() }}</span>
                  <span class="font-mono text-xs"> {{ step.worktree }}</span>
                </dd>
                <dt class="text-fg-muted">Target</dt>
                <dd class="m-0" [fieldOf]="step" [qitsField]="marks.target" data-target>
                  {{ target(step, 'not placed yet') }}
                </dd>
                <dt class="text-fg-muted">Memory</dt>
                <dd class="m-0" [fieldOf]="step" [qitsField]="marks.memory" data-memory>
                  asks {{ mb(step.memoryMb) }} · holds {{ mb(step.memoryHeldMb) }}
                </dd>
                <dt class="text-fg-muted">Queued</dt>
                <dd
                  class="m-0"
                  [title]="instant(step.queuedAt)"
                  [fieldOf]="step"
                  [qitsField]="marks.queuedAt"
                >
                  {{ ago(step.queuedAt) }}
                </dd>
                @if (step.startedAt) {
                  <dt class="text-fg-muted">Started</dt>
                  <dd
                    class="m-0"
                    [title]="instant(step.startedAt)"
                    [fieldOf]="step"
                    [qitsField]="marks.startedAt"
                  >
                    {{ ago(step.startedAt) }}
                  </dd>
                }
                @if (step.finishedAt) {
                  <dt class="text-fg-muted">Ended</dt>
                  <dd
                    class="m-0"
                    [title]="instant(step.finishedAt)"
                    [fieldOf]="step"
                    [qitsField]="marks.finishedAt"
                  >
                    {{ ago(step.finishedAt) }}
                  </dd>
                }
                <dt class="text-fg-muted">Duration</dt>
                <dd
                  class="m-0 tabular-nums"
                  [class.text-warning-strong]="late(step)"
                  [fieldOf]="step"
                  [qitsField]="marks.duration"
                  data-duration
                >
                  {{ duration(step) }}
                </dd>
                @if (tests(); as tests) {
                  <dt class="text-fg-muted">Tests</dt>
                  <dd class="m-0" [fieldOf]="step" [qitsField]="marks.tests" data-tests>
                    <ui-test-count [tests]="tests" [live]="live(step.state)" />
                  </dd>
                }
                @if (
                  until(step.queue?.predictedStartAt) &&
                  (step.queue?.group === 'NEXT' || step.queue?.group === 'WAITING')
                ) {
                  <dt class="text-fg-muted">Predicted start</dt>
                  <dd
                    class="m-0"
                    [title]="instant(step.queue?.predictedStartAt)"
                    [fieldOf]="step"
                    [qitsField]="marks.predictedStart"
                    data-predicted-start
                  >
                    {{ until(step.queue?.predictedStartAt) }}
                  </dd>
                }
                @if (until(step.queue?.predictedFinishAt) && step.queue?.group !== 'FINISHED') {
                  <dt class="text-fg-muted">Predicted finish</dt>
                  <dd
                    class="m-0"
                    [title]="instant(step.queue?.predictedFinishAt)"
                    [fieldOf]="step"
                    [qitsField]="marks.predictedFinish"
                    data-predicted-finish
                  >
                    {{ until(step.queue?.predictedFinishAt) }}
                  </dd>
                }
              </dl>

              @if (failed().names.length) {
                <section class="mb-6" aria-labelledby="build-step-failed-tests" data-failed-tests>
                  <h2 id="build-step-failed-tests" class="mt-0 mb-2 text-base font-semibold">
                    Failed tests
                  </h2>
                  <div class="rounded-md border border-danger-line bg-danger-soft px-3 py-2">
                    <ul
                      class="m-0 flex list-none flex-col gap-1 p-0 font-mono text-xs"
                      [fieldOf]="step"
                      [qitsField]="marks.failedTests"
                    >
                      @for (name of failed().names; track $index) {
                        <li class="wrap-anywhere">{{ name }}</li>
                      }
                    </ul>
                    @if (failed().more; as more) {
                      <p
                        class="mt-1 mb-0 text-xs text-fg-soft"
                        [fieldOf]="step"
                        [qitsField]="marks.failedTests"
                        data-more-failed
                      >
                        and {{ more }} more
                      </p>
                    }
                  </div>
                </section>
              }

              <section aria-labelledby="build-step-log">
                <h2 id="build-step-log" class="mt-0 mb-2 text-base font-semibold">Log</h2>
                <app-step-log [step]="step" [fieldOf]="step" [qitsField]="marks.log" />
              </section>
            </article>
          }
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class BuildStepPage {
  private readonly selected = inject(SelectedProject);
  private readonly route = inject(ActivatedRoute);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** "← Builds". */
  protected readonly leaving = outcomes('leave-release-step', {
    back: exit('projects/:slug/releases/builds'),
  });
  /** The step's request. */
  protected readonly requesting = outcomes('open-build-step-request', {
    request: exit('projects/:slug/releases/requests/:requestId'),
  });
  /** Cancel, confirmed: the page stays, with the step as the cancel left it, or the refusal. */
  protected readonly cancelling = outcomes('cancel-release-step', {
    cancelled: stay(),
    refused: stay(),
  });
  /** Rerun: the step the service answers, or the page kept with the refusal. */
  protected readonly rerunning = outcomes('rerun-release-step', {
    started: exit('projects/:slug/releases/builds/:stepRunId'),
    refused: stay(),
  });

  private readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });

  /** The step run the address names. */
  protected readonly stepRunId = computed(() => this.params().get('stepRunId') ?? '');
  protected readonly slug = computed(() => this.selected.slug() ?? '');

  /** The open project's slug, in the browser only: the read waits for it. */
  private readonly projectId = computed(() =>
    this.browser ? this.selected.project()?.slug : undefined,
  );

  /** The step, read again after the events that can change it. */
  protected readonly read = qitsResource(
    PROJECT_RELEASE_STEP,
    () => {
      const projectId = this.projectId();
      const stepRunId = Number(this.stepRunId());
      return projectId && Number.isSafeInteger(stepRunId)
        ? { path: { projectId, stepRunId } }
        : undefined;
    },
    {
      refreshOn: {
        names: RELEASE_STEP_EVENTS,
        when: (event) => {
          if (this.stream()?.mode() === 'live') return false;
          const step = this.shown();
          if (step && isLiveStep(step.state)) {
            return aboutProjectSteps(event, this.projectId());
          }
          return aboutStep(event, {
            stepRunId: this.stepRunId(),
            requestQualifiedId: step?.requestQualifiedId,
          });
        },
      },
    },
  );

  private readonly cancel_ = qitsMutation(CANCEL_RELEASE_STEP);
  private readonly rerun_ = qitsMutation(RERUN_RELEASE_STEP);

  /** The step as shown: the answer, only for the step the address names. */
  protected readonly shown = computed((): ReleaseStep | undefined => {
    const step = this.read.hasValue() ? this.read.value()?.step : undefined;
    return step && String(step.id) === this.stepRunId() ? step : undefined;
  });

  /** The live stream of the step's request, once the step's first read names it. */
  private readonly stream = followRequest(() => this.shown()?.requestQualifiedId ?? undefined);

  constructor() {
    followStep(
      this.stream,
      this.read,
      () => this.stepRunId(),
      () => this.shown(),
    );
  }

  protected readonly missing = computed(() => isMissing(this.read));

  protected readonly state = computed((): LoadState =>
    isMissing(this.read) ? 'loading' : loadState(this.read),
  );

  /** The time the elapsed time and the predictions are counted to. */
  private readonly now = ticking(() => isLiveStep(this.shown()?.state));

  /** The step's test count, read again while it runs and may have tests (qits-5228). */
  private readonly liveTests = liveStepTests({
    shown: this.shown,
    active: () => {
      const step = this.shown();
      return !!step && countsTests(step);
    },
    read: async () => {
      const projectId = this.projectId();
      const id = this.shown()?.id;
      return projectId && typeof id === 'number' ? readStep(projectId, id) : undefined;
    },
  });

  /** The newest count of the step; none while nothing was counted. */
  protected readonly tests = computed(() => {
    const step = this.shown();
    return this.liveTests().get(step?.id ?? 0) ?? step?.tests;
  });

  /** The failed tests that count names. */
  protected readonly failed = computed(() => failedTests(this.tests()));

  /** What Cancel or Rerun was refused with, in words. */
  protected readonly refusal = signal<string | null>(null);
  /** What a rerun said it runs again. */
  protected readonly note = signal<string | null>(null);
  /** Pressed once: Cancel shows the reason and asks for confirmation. */
  protected readonly cancelling_ = signal(false);
  protected readonly reason = signal('');
  private readonly busy = signal(false);

  /** Cancel on a live step; Rerun on an ended one. */
  protected readonly actions = computed((): readonly Action[] => {
    const step = this.shown();
    if (!step) return [];
    if (isLiveStep(step.state)) {
      return [
        {
          label: this.cancelling_() ? 'Confirm cancel?' : 'Cancel',
          variant: this.cancelling_() ? 'danger' : 'muted',
          disabled: this.busy(),
          outcomes: [this.cancelling.cancelled, this.cancelling.refused],
          callback: () => void this.cancel(),
        },
      ];
    }
    return [
      {
        label: 'Rerun',
        variant: 'muted',
        disabled: this.busy(),
        details: {
          title: 'Runs again the pipeline that holds this step',
          items: [
            'The steps before it run again too, as they make what it reads.',
            'Steps whose files did not change are skipped.',
          ],
        },
        outcomes: [this.rerunning.started, this.rerunning.refused],
        callback: () => void this.rerun(),
      },
    ];
  });

  protected readonly marks = MARKS;
  protected readonly stateLabel = stepStateLabel;
  protected readonly requestStateLabel = requestStateLabel;
  protected readonly live = isLiveStep;
  protected readonly tone = stepTone;
  protected readonly place = (step: ReleaseStep) => queueChip(step.queue);
  protected readonly mb = formatMb;
  protected readonly ref = requestRefOf;
  protected readonly target = stepTarget;
  protected readonly instant = formatInstant;
  protected readonly ended = endedAs;
  /** A failed or skipped step's detail says why, also when nothing else tells how it ended. */
  protected readonly saysWhy = (state: string | null | undefined) =>
    state === 'FAILED' || state === 'SKIPPED';
  protected readonly plain = plainText;

  /** The time now; reading the clock re-draws the times once a second while the step is live. */
  private at(): number {
    this.now();
    return Date.now();
  }

  protected ago(iso: string | null | undefined): string {
    return formatRelativeTime(iso, this.at());
  }

  protected until(iso: string | null | undefined): string {
    return formatUntil(iso, this.at());
  }

  protected duration(step: ReleaseStep): string {
    return stepDuration(step, this.at());
  }

  protected late(step: ReleaseStep): boolean {
    return overdue(step, this.at());
  }

  private async cancel(): Promise<void> {
    const step = this.shown();
    if (!step || this.busy()) return;
    if (!this.cancelling_()) {
      this.cancelling_.set(true);
      this.reason.set('');
      this.refusal.set(null);
      this.note.set(null);
      return;
    }
    this.cancelling_.set(false);
    this.busy.set(true);
    this.refusal.set(null);
    const reason = this.reason().trim();
    try {
      await this.cancel_.run({
        ...stepParams(step),
        body: reason ? { reason } : {},
      });
      this.cancelling.cancelled.reach();
    } catch (error) {
      const { status, message } = refusedBy(error);
      this.refusal.set(cancelRefusal(status, message));
      this.cancelling.refused.reach();
    } finally {
      this.busy.set(false);
      this.reason.set('');
      this.read.reload();
    }
  }

  private async rerun(): Promise<void> {
    const step = this.shown();
    if (!step || this.busy()) return;
    this.busy.set(true);
    this.refusal.set(null);
    this.note.set(null);
    let answer;
    try {
      answer = await this.rerun_.run(stepParams(step));
    } catch (error) {
      const { status, message } = refusedBy(error);
      this.refusal.set(rerunRefusal(status, message));
      this.rerunning.refused.reach();
      return;
    } finally {
      this.busy.set(false);
    }
    this.note.set(rerunNote(answer?.scope, answer?.detail));
    const next = answer?.step?.id ?? step.id ?? 0;
    if (String(next) === this.stepRunId()) this.read.reload();
    void this.rerunning.started.go({ slug: this.slug(), stepRunId: String(next) });
  }
}

/** The data marks of what the page derives from the step (each a class constant, as the rule reads). */
const MARKS = {
  queuedAt: { derived: ['queuedAt'] },
  startedAt: { derived: ['startedAt'] },
  finishedAt: { derived: ['finishedAt'] },
  state: { derived: ['state'] },
  place: { derived: ['queue.group', 'queue.position'] },
  title: { derived: ['phase', 'step'] },
  reason: { derived: ['queue.reason', 'queue.group', 'queue.position'] },
  ended: { derived: ['state', 'exitCode', 'oomKilled', 'failure'] },
  request: { derived: ['requestQualifiedId', 'requestState'] },
  worktree: { derived: ['worktreeKind', 'worktree'] },
  target: { derived: ['targetName', 'startedAt'] },
  memory: { derived: ['memoryMb', 'memoryHeldMb'] },
  duration: { derived: ['state', 'startedAt', 'durationSeconds', 'expectedSeconds'] },
  tests: { derived: ['tests', 'state'] },
  failedTests: { derived: ['tests'] },
  predictedStart: { derived: ['queue.predictedStartAt', 'queue.group'] },
  predictedFinish: { derived: ['queue.predictedFinishAt', 'queue.group'] },
  log: { derived: ['id', 'requestQualifiedId', 'state', 'logPath'] },
} as const;
