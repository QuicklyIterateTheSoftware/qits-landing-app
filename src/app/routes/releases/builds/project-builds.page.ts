import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { followChanged, readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import { projectQuery, ProjectScope } from '$core/projects/project-scope';
import { SelectedProject } from '$core/projects/selected-project';
import { followProjects } from '$core/release/release-live';
import { aboutProjectSteps, RELEASE_STEP_EVENTS } from '$core/release/release-step-events';
import type { ProjectReleaseSteps, ReleaseStepRow } from '$core/release/release-steps.consumes';
import { PROJECT_RELEASE_STEPS } from '$core/release/release-steps.operations';
import { liveStepTests, readRunningSteps } from '$core/release/live-step-tests';
import { countsTests } from '$core/release/step-tests';
import {
  endedAs,
  filtered,
  formatMb,
  isLiveStep,
  overdue,
  QUEUE_GROUPS,
  queueForecast,
  requestRefOf,
  stepTarget,
  STATE_FILTERS,
  stepDuration,
  stepFiltersOf,
  stepQueryOf,
  stepSections,
  stepStateLabel,
  stepTone,
  worktreeAndPlace,
} from '$core/release/release-steps';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import { ticking } from '$core/time/clock';
import { ProjectFilter } from '$patterns/projects/project-filter/project-filter';
import { ProjectTag } from '$patterns/projects/project-tag/project-tag';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { TestCountView } from '$ui/components/test-count/test-count';

/** No steps yet. */
const NO_STEPS: ProjectReleaseSteps = {
  steps: [],
  counts: { running: 0, next: 0, waiting: 0, finished: 0 },
};

/**
 * The open project's builds, at `/releases/builds` (qits-3953, replacing the CI
 * pages qits-3382 removed): every step run of its release requests across its repositories, as
 * qits-release runs them. Running now, then Next (`#1`, `#2`, … : the order qits-system grants
 * the release leases), then Waiting (each with the reason it waits), then Stopped (the steps of a
 * request that does not move by itself, a REJECTED one, each with its request's reason:
 * qits-3973), then the newest finished. The
 * order is the service's (`listReleaseSteps`); the page only cuts it into its groups
 * (`stepSections`) and never sorts.
 *
 * Each row: the step's state, its place (`#n`), phase and step (opening the step's page with its
 * log, `open-release-step`), its request's qualified id (the request's page,
 * `open-build-request`), repository, and its worktree by kind with where its job runs (`release
 * 2026.1222.2044 · on the preparer`, qits-4253; the raw name in the title); then its target, the memory it asks for and
 * holds, when it was queued, started and ended, how long it ran against what it usually takes, how
 * many tests it ran (`ui-test-count`, qits-5228), and what the queue predicts; then why it waits, or how it ended (exit code, OOM, failure).
 *
 * "Project" (`app-project-filter`, qits-5892) chooses whose steps it shows, all projects' by default,
 * in one queue and one read; a row then says its project. The other filters are the query, sent to the service as they are: `?state=` (a group, `LIVE`, or
 * `FAILED`), `?repository=` (a name), `?request=` (a qualified id; the request page's Builds link
 * sets it). A change writes the URL, so a filter can be bookmarked and Back undoes it.
 *
 * States: loading, a failed read with Retry, "Nothing has run yet", and "No step
 * matches" with a link that clears the filters.
 *
 * Staleness (qits-5566): the projects' live stream of qits-release names the requests that changed
 * → the steps, at most every 2 s, and once when the stream is ready again (`followChanged`); with
 * `?request=` only that one counts. While there is no stream (`isAway`): `RELEASE_STEP_EVENTS` (`ReleaseRequestStepChanged`,
 * `ReleaseRequestStateChanged`, `ReleaseRequestChanged`, with or without the `shadow.` prefix)
 * naming one of the projects (`aboutProjectSteps`) → the steps, debounced 1 s. The page's clock
 * moves (`ticking`) once a second while a step is live, for the elapsed times and the predictions.
 * No event tells a running step's test count: while one runs that may have tests, the running steps
 * alone are read every 10 s for it (`liveStepTests`).
 */
@Component({
  selector: 'app-project-builds-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    LoadFailure,
    PageLayoutComponent,
    ProjectFilter,
    ProjectTag,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    RouterLink,
    Spinner,
    TestCountView,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Builds">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          Every step of the release requests, in the order they run: what runs now, what runs next,
          what waits and why, and what finished last. The preparer is one container per node that
          checks out code and runs the platform’s own steps for every request.
        </p>
        <app-project-filter class="mb-4" />
        <div class="mb-3 flex flex-wrap items-center gap-2 text-sm" role="search">
          <nav class="flex flex-wrap gap-1" aria-label="State">
            @for (option of states; track option.key) {
              <a
                class="flex h-7 items-center rounded-md border px-2 text-xs font-semibold no-underline"
                [class]="filters().state === option.key ? on : off"
                [attr.aria-current]="filters().state === option.key ? 'true' : null"
                [routerLink]="[]"
                [queryParams]="{ state: option.key || null }"
                queryParamsHandling="merge"
                >{{ option.label }}</a
              >
            }
          </nav>
          <input
            type="search"
            class="h-7 min-w-48 rounded-md border border-line bg-surface px-2 text-sm"
            placeholder="Repository"
            aria-label="Filter by repository"
            list="builds-repositories"
            [value]="filters().repository"
            (change)="filterRepository($any($event.target).value)"
          />
          <datalist id="builds-repositories">
            @for (name of repositories(); track name) {
              <option [value]="name"></option>
            }
          </datalist>
          @if (filters().request; as request) {
            <span
              class="inline-flex h-7 items-center gap-1 rounded-md border border-accent-line bg-accent-soft px-2 text-xs font-semibold text-accent"
              data-request-filter
            >
              {{ request }}
              <a
                class="text-accent no-underline hover:underline"
                [routerLink]="[]"
                [queryParams]="{ request: null }"
                queryParamsHandling="merge"
                [attr.aria-label]="'Show every request, not only ' + request"
                >×</a
              >
            </span>
          }
        </div>
        <ui-load-failure
          message="The builds could not be read."
          [class.hidden]="state() !== 'error' || scope.unknown().length"
          (retry)="retry()"
        />
        <ui-spinner [state]="state()" class="min-h-48" [class.hidden]="state() === 'error'">
          <div class="flex flex-col gap-6" [qitsEntityList]="steps">
            <p
              class="m-0 text-sm text-fg-muted"
              [class.hidden]="!any()"
              [fieldOf]="answer()"
              [qitsField]="marks.counts"
              data-counts
            >
              {{ counts() }}
            </p>
            @for (group of groups; track group.group) {
              @let section = sections().get(group.group) ?? [];
              @if (section.length) {
                <section
                  [attr.aria-labelledby]="'builds-' + group.group"
                  [attr.data-group]="group.group"
                >
                  <h2 [id]="'builds-' + group.group" class="mt-0 mb-2 text-base font-semibold">
                    {{ group.label }}
                  </h2>
                  <ol class="m-0 flex list-none flex-col gap-2 p-0">
                    @for (step of section; track step.id) {
                      <li
                        class="rounded-md border px-3 py-2 text-sm"
                        [class]="rowClass(step)"
                        [qitsEntity]="step"
                        entityKey="id"
                        data-step
                      >
                        <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <ui-chip
                            [label]="stateLabel(step.state)"
                            [tone]="tone(step.state)"
                            [fieldOf]="step"
                            [qitsField]="marks.state"
                          />
                          @if (step.queue?.group === 'NEXT' && step.queue?.position) {
                            <span
                              class="font-mono text-xs font-semibold text-warning-strong"
                              [fieldOf]="step"
                              [qitsField]="marks.position"
                              data-position
                              >#{{ step.queue?.position }}</span
                            >
                          }
                          <a
                            class="font-semibold wrap-anywhere text-accent no-underline hover:underline"
                            [qitsExit]="opening.step"
                            [exitParams]="{ stepRunId: '' + step.id }"
                            [fieldOf]="step"
                            [qitsField]="marks.title"
                            >{{ step.phase }} · {{ step.step }}</a
                          >
                          @if ((step.attempt ?? 1) > 1) {
                            <span
                              class="text-xs text-fg-muted"
                              [fieldOf]="step"
                              [qitsField]="marks.attempt"
                              >attempt {{ step.attempt }}</span
                            >
                          }
                          <a
                            class="font-mono text-xs text-accent no-underline hover:underline"
                            [qitsExit]="requesting.request"
                            [exitParams]="{ requestId: ref(step) }"
                            [fieldOf]="step"
                            [qitsField]="marks.request"
                            >{{ ref(step) }}</a
                          >
                          <app-project-tag
                            [fieldOf]="step"
                            qitsField="projectSlug"
                            [slug]="step.projectSlug"
                          />
                          <span
                            class="text-xs wrap-anywhere text-fg-soft"
                            [fieldOf]="step"
                            [qitsField]="marks.repository"
                            >{{ step.repository }}</span
                          >
                          <span
                            class="text-xs wrap-anywhere text-fg-muted"
                            [attr.title]="step.worktree"
                            [fieldOf]="step"
                            [qitsField]="marks.worktree"
                            data-worktree
                            >{{ worktree(step) }}</span
                          >
                        </div>
                        <div
                          class="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs text-fg-muted"
                        >
                          <span [fieldOf]="step" [qitsField]="marks.target" data-target
                            >on {{ target(step, 'no target yet') }}</span
                          >
                          @if (step.memoryMb || step.memoryHeldMb) {
                            <span [fieldOf]="step" [qitsField]="marks.memory" data-memory
                              >asks {{ mb(step.memoryMb) }}
                              @if (step.memoryHeldMb) {
                                · holds {{ mb(step.memoryHeldMb) }}
                              }
                            </span>
                          }
                          <span
                            [attr.title]="instant(step.queuedAt)"
                            [fieldOf]="step"
                            [qitsField]="marks.queuedAt"
                            >queued {{ ago(step.queuedAt) }}</span
                          >
                          @if (step.startedAt) {
                            <span
                              [attr.title]="instant(step.startedAt)"
                              [fieldOf]="step"
                              [qitsField]="marks.startedAt"
                              >started {{ ago(step.startedAt) }}</span
                            >
                          }
                          @if (step.finishedAt) {
                            <span
                              [attr.title]="instant(step.finishedAt)"
                              [fieldOf]="step"
                              [qitsField]="marks.finishedAt"
                              >ended {{ ago(step.finishedAt) }}</span
                            >
                          }
                          @if (duration(step) !== '–') {
                            <span
                              class="tabular-nums"
                              [class.text-warning-strong]="late(step)"
                              [fieldOf]="step"
                              [qitsField]="marks.duration"
                              data-duration
                              >{{ duration(step) }}</span
                            >
                          }
                          @if (tests(step); as tests) {
                            <ui-test-count
                              [tests]="tests"
                              [live]="live(step.state)"
                              [fieldOf]="step"
                              [qitsField]="marks.tests"
                              data-tests
                            />
                          }
                          @if (forecast(step); as forecast) {
                            <span [fieldOf]="step" [qitsField]="marks.forecast" data-forecast>{{
                              forecast
                            }}</span>
                          }
                        </div>
                        @if (step.queue?.reason; as reason) {
                          <p
                            class="mt-1 mb-0 text-xs wrap-anywhere text-fg-soft"
                            [fieldOf]="step"
                            [qitsField]="marks.reason"
                            data-reason
                          >
                            {{ reason }}
                          </p>
                        }
                        @if (ended(step); as ended) {
                          <p
                            class="mt-1 mb-0 text-xs font-semibold"
                            [class]="step.state === 'FAILED' ? 'text-danger' : 'text-fg-soft'"
                            [fieldOf]="step"
                            [qitsField]="marks.ended"
                            data-ended
                          >
                            {{ ended }}
                          </p>
                        }
                      </li>
                    }
                  </ol>
                </section>
              }
            }
          </div>
          <p
            class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
            [class]="state() === 'loaded' && !any() && !isFiltered() ? 'block' : 'hidden'"
            data-empty
          >
            Nothing has run yet.
          </p>
          <p
            class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
            [class]="state() === 'loaded' && !any() && isFiltered() ? 'block' : 'hidden'"
            data-no-match
          >
            No step matches.
            <a
              class="text-accent no-underline hover:underline"
              [routerLink]="[]"
              [queryParams]="{ state: null, repository: null, request: null }"
              queryParamsHandling="merge"
              >Clear filters</a
            >
          </p>
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class ProjectBuildsPage {
  private readonly selected = inject(SelectedProject);
  protected readonly scope = inject(ProjectScope);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  /** A step's page, with its log. */
  protected readonly opening = outcomes('open-release-step', {
    step: exit('releases/builds/:stepRunId'),
  });
  /** A step's request. */
  protected readonly requesting = outcomes('open-build-request', {
    request: exit('releases/requests/:requestId'),
  });

  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  /** The filters the query names. */
  protected readonly filters = computed(() => stepFiltersOf(this.query()));
  protected readonly isFiltered = computed(() => filtered(this.filters()));

  /** The projects' one live stream. */
  private readonly stream = followProjects(this.scope.asked);

  /** The projects' steps in one read, as the filters ask; read again after a step or request changed. */
  protected readonly steps = qitsResource(
    readSettled(PROJECT_RELEASE_STEPS, () => this.stream()),
    () => {
      const projects = this.scope.asked();
      return projects && { query: { ...projectQuery(projects), ...stepQueryOf(this.filters()) } };
    },
    {
      refreshOn: {
        names: RELEASE_STEP_EVENTS,
        when: (event) => isAway(this.stream()) && aboutProjectSteps(event, this.scope.asked()),
      },
    },
  );

  constructor() {
    followChanged(this.stream, this.steps, (ids) => {
      const request = this.filters().request;
      return !request || !request.includes('-rr-') || ids.includes(request);
    });
  }

  protected readonly answer = computed(
    (): ProjectReleaseSteps => (this.steps.hasValue() ? this.steps.value() : undefined) ?? NO_STEPS,
  );

  /** The steps cut into their groups, each in the answer's order. */
  protected readonly sections = computed(
    () =>
      new Map(
        stepSections(this.answer().steps ?? []).map((section) => [section.group, section.steps]),
      ),
  );

  protected readonly any = computed(() => (this.answer().steps ?? []).length > 0);

  /** The repositories the answer names, for the repository field's suggestions. */
  protected readonly repositories = computed(() => [
    ...new Set((this.answer().steps ?? []).map((step) => step.repository ?? '').filter(Boolean)),
  ]);

  /** Whether a step is live: the clock ticks only then. */
  private readonly anyLive = computed(() =>
    (this.answer().steps ?? []).some((step) => isLiveStep(step.state)),
  );

  /** The time the elapsed times and predictions are counted to. */
  private readonly now = ticking(() => this.anyLive());

  /** The running steps' test counts, read again while one runs that may have tests (qits-5228). */
  private readonly liveTests = liveStepTests({
    shown: this.answer,
    active: () => (this.answer().steps ?? []).some(countsTests),
    read: async () => {
      const projects = this.scope.asked();
      const { repository, request } = stepQueryOf(this.filters());
      return projects && readRunningSteps(projects, { repository, request });
    },
  });

  protected readonly state = computed((): LoadState => {
    const scope = this.scope.state();
    return scope === 'loaded' ? loadState(this.steps) : scope;
  });

  /** Reads again what failed: the project list, which the page waits for, or the steps. */
  protected retry(): void {
    if (this.selected.listState() === 'error') this.selected.projects.reload();
    else this.steps.reload();
  }

  /**
   * The counts line: `1 running · 2 next · 3 waiting · 10 finished`, with `· 2 stopped` after
   * waiting when the answer holds STOPPED steps (qits-3973). Those are live, and the service
   * answers every live step, so the rows count them exactly.
   */
  protected readonly counts = computed(() => {
    const counts = this.answer().counts;
    const stopped = (this.answer().steps ?? []).filter(
      (step) => step.queue?.group === 'STOPPED',
    ).length;
    return [
      `${counts?.running ?? 0} running`,
      `${counts?.next ?? 0} next`,
      `${counts?.waiting ?? 0} waiting`,
      ...(stopped ? [`${stopped} stopped`] : []),
      `${counts?.finished ?? 0} finished`,
    ].join(' · ');
  });

  protected readonly marks = MARKS;
  /** The groups, in the order they are shown, with their headings. */
  protected readonly groups = QUEUE_GROUPS;
  protected readonly states = STATE_FILTERS;
  protected readonly on = 'border-accent-line bg-accent-soft text-accent';
  protected readonly off = 'border-line bg-surface text-fg-soft';
  protected readonly stateLabel = stepStateLabel;
  protected readonly live = isLiveStep;
  protected readonly tone = stepTone;
  protected readonly worktree = worktreeAndPlace;
  protected readonly mb = formatMb;
  protected readonly ref = requestRefOf;
  protected readonly target = stepTarget;
  protected readonly instant = formatInstant;
  protected readonly ended = endedAs;

  /** The time now; reading the clock re-draws the times once a second while a step is live. */
  private at(): number {
    this.now();
    return Date.now();
  }

  protected ago(iso: string | null | undefined): string {
    return formatRelativeTime(iso, this.at());
  }

  protected duration(step: ReleaseStepRow): string {
    return stepDuration(step, this.at());
  }

  protected late(step: ReleaseStepRow): boolean {
    return overdue(step, this.at());
  }

  /** The step's test count, the newest that was read. */
  protected tests(step: ReleaseStepRow) {
    return this.liveTests().get(step.id ?? 0) ?? step.tests;
  }

  protected forecast(step: ReleaseStepRow): string {
    return queueForecast(step.queue, this.at());
  }

  /** A failed step's row is ringed in the danger colour; a running one in the warning colour. */
  protected rowClass(step: ReleaseStepRow): string {
    if (step.state === 'FAILED') return 'border-danger-line bg-surface';
    if (step.queue?.group === 'RUNNING') return 'border-warning-line bg-surface';
    return 'border-line bg-surface';
  }

  /** `?repository=`: the field's text, empty dropping it. */
  protected filterRepository(text: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { repository: text.trim() || null },
      queryParamsHandling: 'merge',
    });
  }
}

/** The data marks of what a row derives from its step (each a class constant, as the rule reads). */
const MARKS = {
  counts: { derived: ['counts'] },
  state: { derived: ['state'] },
  position: { derived: ['queue.position', 'queue.group'] },
  title: { derived: ['phase', 'step', 'id'] },
  attempt: { derived: ['attempt'] },
  request: { derived: ['requestQualifiedId'] },
  repository: { derived: ['repository'] },
  worktree: { derived: ['worktree', 'worktreeKind', 'place'] },
  target: { derived: ['targetName', 'startedAt'] },
  memory: { derived: ['memoryMb', 'memoryHeldMb'] },
  queuedAt: { derived: ['queuedAt'] },
  startedAt: { derived: ['startedAt'] },
  finishedAt: { derived: ['finishedAt'] },
  duration: { derived: ['state', 'startedAt', 'durationSeconds', 'expectedSeconds'] },
  tests: { derived: ['tests', 'state'] },
  forecast: { derived: ['queue.group', 'queue.predictedStartAt', 'queue.predictedFinishAt'] },
  reason: { derived: ['queue.reason'] },
  ended: { derived: ['state', 'exitCode', 'oomKilled', 'failure'] },
} as const;
