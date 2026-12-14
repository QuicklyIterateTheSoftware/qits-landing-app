import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import type { StepState } from '$core/release-requests/release-lifecycle';
import {
  attemptsOf,
  buildStateOf,
  buildWord,
  durationOf,
  foldsInOrder,
} from '$core/release-requests/release-builds';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import {
  formatInstant,
  formatRelativeTime,
  NONE,
  shortShaOrNone,
} from '$core/release-requests/release-request-model';
import { RELEASE_BUILDS } from '$core/release-requests/release-request.operations';
import { loadState } from '$core/resources/load-state';
import { Chip, type ChipTone } from '$ui/components/chip/chip';
import { Spinner } from '$ui/components/spinner/spinner';

/** A state's chip tone, as the lifecycle colours it. */
const TONES: Readonly<Record<StepState, ChipTone>> = {
  passed: 'ok',
  running: 'waiting',
  pending: 'neutral',
  failed: 'failed',
  cancelled: 'failed',
  skipped: 'neutral',
  unknown: 'waiting',
  'not-reported': 'neutral',
};

/**
 * A release request's Builds tab (qits-3929): every fold the request landed on, read through
 * `RELEASE_BUILDS` (`getReleaseRequestBuilds`), the current fold first and the earlier ones newest
 * first (`foldsInOrder`). Each fold shows its short sha, whether it is the current one, when it
 * landed, its build verdict, its release (stage, version and attempts), its phases (QA, PUBLISH,
 * DEPLOY) with their state and timings, and its build attempts (pipelines, newest first), each job
 * with its steps' states.
 *
 * The Overview shows only the request's own read, which the service scopes to the current fold; an
 * earlier fold's failure is history and lives here. An earlier fold's phase that never ran is
 * SKIPPED, one cut short CANCELLED, as the service words them.
 *
 * The read follows the request: its params read the request's fold, state and last change, so an
 * event that reads the request again reads its builds again too.
 *
 * Marks (qits-2141): the list is the builds read (`qitsEntityList`), each fold an entity by
 * `foldSha`, each phase by `phase`, each pipeline by `id`, each value its field or the fields it is
 * derived from.
 */
@Component({
  selector: 'app-release-builds',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <section
      class="rounded-md border border-line bg-surface px-3 py-2"
      aria-labelledby="builds-by-fold"
      [qitsEntityList]="builds"
    >
      <h2 id="builds-by-fold" class="m-0 mb-1 text-base font-semibold">Builds by fold</h2>
      <ui-spinner [state]="state()" class="min-h-8">
        <p
          class="m-0 py-2 text-sm text-fg-muted"
          data-no-builds
          [class]="answered() && !folds().length ? 'block' : 'hidden'"
        >
          Nothing has been folded yet, so nothing has been built.
        </p>
        <ol class="m-0 flex list-none flex-col gap-3 p-0">
          @for (fold of folds(); track fold.foldSha) {
            <li
              class="rounded border px-2 py-1.5 text-sm"
              [class]="fold.current ? 'border-accent' : 'border-line-subtle'"
              data-fold
              [qitsEntity]="fold"
              entityKey="foldSha"
            >
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="font-mono font-semibold"
                  [title]="fold.foldSha ?? ''"
                  [fieldOf]="fold"
                  [qitsField]="marks.foldSha"
                  data-fold-sha
                  >{{ short(fold.foldSha) }}</span
                >
                @if (fold.current) {
                  <ui-chip
                    label="current"
                    tone="ok"
                    data-current
                    [fieldOf]="fold"
                    [qitsField]="marks.current"
                  />
                } @else {
                  <span
                    class="text-xs text-fg-muted italic"
                    [fieldOf]="fold"
                    [qitsField]="marks.current"
                    >earlier fold</span
                  >
                }
                <span
                  class="text-xs text-fg-muted"
                  [title]="instant(fold.foldedAt)"
                  [fieldOf]="fold"
                  [qitsField]="marks.foldedAt"
                  >folded {{ fold.foldedAt ? ago(fold.foldedAt) : none }}</span
                >
                <span class="text-xs text-fg-soft">build</span>
                <ui-chip
                  data-verdict
                  [label]="word(fold.buildVerdict?.state, 'no verdict')"
                  [tone]="tone(fold.buildVerdict?.state)"
                  [fieldOf]="fold"
                  [qitsField]="marks.verdict"
                />
              </div>
              @if (fold.buildVerdict?.detail) {
                <p
                  class="m-0 mt-0.5 break-words text-fg-soft"
                  [fieldOf]="fold"
                  [qitsField]="marks.verdict"
                >
                  {{ fold.buildVerdict?.detail }}
                </p>
              }

              <p
                class="m-0 mt-1 flex flex-wrap items-center gap-2"
                data-release
                [fieldOf]="fold"
                [qitsField]="marks.release"
              >
                @if (fold.release; as release) {
                  <span class="text-xs text-fg-soft">release</span>
                  <ui-chip [label]="word(release.stage)" [tone]="tone(release.stage)" />
                  @if (release.version) {
                    <span class="font-mono text-xs">{{ release.version }}</span>
                  }
                  <span class="text-xs text-fg-muted" data-attempts>{{
                    attempts(release.attempts)
                  }}</span>
                  @if (release.detail) {
                    <span class="w-full break-words text-fg-soft">{{ release.detail }}</span>
                  }
                } @else {
                  <span class="text-xs text-fg-muted">No release at this fold yet.</span>
                }
              </p>

              <ul class="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
                @for (phase of fold.phases ?? []; track phase.phase) {
                  <li
                    class="flex flex-wrap items-baseline gap-2"
                    data-phase
                    [qitsEntity]="phase"
                    entityKey="phase"
                  >
                    <span class="w-20 font-semibold" [fieldOf]="phase" qitsField="phase">{{
                      phase.phase
                    }}</span>
                    <ui-chip
                      [label]="word(phase.state)"
                      [tone]="tone(phase.state)"
                      [fieldOf]="phase"
                      [qitsField]="marks.phaseState"
                    />
                    @if (phase.startedAt) {
                      <span
                        class="text-xs text-fg-muted"
                        [title]="instant(phase.startedAt)"
                        [fieldOf]="phase"
                        [qitsField]="marks.timing"
                        data-timing
                        >started {{ ago(phase.startedAt)
                        }}{{
                          duration(phase.startedAt, phase.finishedAt)
                            ? ', took ' + duration(phase.startedAt, phase.finishedAt)
                            : ''
                        }}</span
                      >
                    }
                    @if (phase.detail) {
                      <span
                        class="w-full break-words text-fg-soft"
                        [fieldOf]="phase"
                        qitsField="detail"
                        >{{ phase.detail }}</span
                      >
                    }
                  </li>
                }
              </ul>

              @if (fold.pipelines?.length) {
                <details class="mt-1" data-pipelines>
                  <summary
                    class="cursor-pointer text-xs text-fg-soft"
                    [fieldOf]="fold"
                    [qitsField]="marks.pipelines"
                  >
                    {{ fold.pipelines?.length }}
                    {{ fold.pipelines?.length === 1 ? 'build attempt' : 'build attempts' }}
                  </summary>
                  <ol class="m-0 mt-1 flex list-none flex-col gap-1 p-0 pl-3">
                    @for (pipeline of fold.pipelines ?? []; track pipeline.id) {
                      <li data-pipeline [qitsEntity]="pipeline" entityKey="id">
                        <div class="flex flex-wrap items-baseline gap-2 text-xs">
                          <span
                            class="font-semibold"
                            [fieldOf]="pipeline"
                            [qitsField]="marks.generation"
                            >move {{ pipeline.generation }}</span
                          >
                          <span
                            class="font-mono text-fg-muted"
                            [title]="pipeline.sha ?? ''"
                            [fieldOf]="pipeline"
                            [qitsField]="marks.pipelineSha"
                            >at {{ short(pipeline.sha) }}</span
                          >
                          <span
                            class="text-fg-muted"
                            [title]="instant(pipeline.createdAt)"
                            [fieldOf]="pipeline"
                            [qitsField]="marks.created"
                            >{{ ago(pipeline.createdAt) }}</span
                          >
                        </div>
                        @if (!pipeline.jobs?.length) {
                          <p class="m-0 text-xs text-fg-muted">No jobs ran.</p>
                        }
                        @for (job of pipeline.jobs ?? []; track job.id) {
                          <div class="mt-0.5 flex flex-wrap items-center gap-1 text-xs">
                            <span
                              class="font-semibold"
                              [fieldOf]="pipeline"
                              [qitsField]="marks.jobs"
                              >{{ job.name }}</span
                            >
                            @for (step of job.steps ?? []; track step.id) {
                              <ui-chip
                                [label]="(step.step ?? '') + ' ' + word(step.state)"
                                [tone]="tone(step.state)"
                                [fieldOf]="pipeline"
                                [qitsField]="marks.jobs"
                              />
                            }
                          </div>
                        }
                      </li>
                    }
                  </ol>
                </details>
              }
            </li>
          }
        </ol>
      </ui-spinner>
    </section>
  `,
})
export class ReleaseBuilds {
  /** The request on show: its repository, id, fold and last change address and time the read. */
  readonly request = input.required<ReleaseRequest>();

  protected readonly short = shortShaOrNone;
  protected readonly instant = formatInstant;
  protected readonly ago = (iso: string | null | undefined) => formatRelativeTime(iso);
  protected readonly none = NONE;
  protected readonly word = buildWord;
  protected readonly duration = durationOf;
  protected readonly attempts = attemptsOf;
  protected readonly marks = MARKS;

  protected tone(word: string | null | undefined): ChipTone {
    return TONES[buildStateOf(word)];
  }

  /** Every fold's builds, read again whenever the request on show changes. */
  protected readonly builds = qitsResource(RELEASE_BUILDS, () => {
    const request = this.request();
    const repoId = request.repoId ?? '';
    const requestId = request.id ?? '';
    // Read again for a new fold, state or change of the request: its builds move with it.
    void [request.mergedSha, request.state, request.updatedAt];
    return repoId && requestId ? { path: { repoId, requestId } } : undefined;
  });

  private readonly answer = computed(() =>
    this.builds.hasValue() ? this.builds.value() : undefined,
  );

  protected readonly answered = computed(() => this.answer() !== undefined);

  protected readonly folds = computed(() => foldsInOrder(this.answer()));

  protected readonly state = computed(() => loadState(this.builds));
}

/** What the tab derives from a fold, a phase and a pipeline rather than shows as is. */
const MARKS = {
  foldSha: { derived: ['foldSha'] },
  current: { derived: ['current'] },
  foldedAt: { derived: ['foldedAt'] },
  verdict: { derived: ['buildVerdict'] },
  release: { derived: ['release'] },
  phaseState: { derived: ['state'] },
  timing: { derived: ['startedAt', 'finishedAt'] },
  pipelines: { derived: ['pipelines'] },
  generation: { derived: ['generation'] },
  pipelineSha: { derived: ['sha'] },
  created: { derived: ['createdAt'] },
  jobs: { derived: ['jobs'] },
} as const;
