import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { readAddressOf } from '$core/release-requests/release-request-writes';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import type { StepState } from '$core/release-requests/release-lifecycle';
import {
  attemptsOf,
  buildStateOf,
  buildWord,
  durationOf,
  foldsInOrder,
  worktreeRuns,
  type WorktreeRun,
} from '$core/release-requests/release-builds';
import type {
  FoldBuild,
  ReleaseBuilds as BuildsAnswer,
} from '$core/release-requests/release-builds.consumes';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import {
  formatInstant,
  formatRelativeTime,
  NONE,
  shortShaOrNone,
} from '$core/release-requests/release-request-model';
import { plainText } from '$core/release/ansi';
import { NO_LIVE_TESTS, type LiveStepTests } from '$core/release/live-step-tests';
import { RELEASE_BUILDS } from '$core/release-requests/release-request.operations';
import { loadState } from '$core/resources/load-state';
import { Chip, type ChipTone } from '$ui/components/chip/chip';
import { Spinner } from '$ui/components/spinner/spinner';
import { WorktreeRun as WorktreeRunLine } from '$patterns/release-requests/worktree-run/worktree-run';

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
 * DEPLOY) with their state and timings, and its worktrees' runs (qits-4009, `worktreeRuns`): one
 * row per worktree, named by it (`Fold build`, `Automation: CLI tapes`, `Release <version>`), the
 * running ones first, then those waiting to run, then the ended ones; "attempt k of n" only when the
 * same worktree ran again at that commit, the earlier attempts folded under the newest. Each job's
 * steps are chips, each opening the step's page with its terminal output (`open-fold-step`). Every
 * disclosure keeps its open or closed state while live reads draw the folds again (`opened`).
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
  imports: [Chip, QitsEntity, QitsEntityList, QitsField, Spinner, WorktreeRunLine],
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
          [class]="state() === 'loaded' && !folds().length ? 'block' : 'hidden'"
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
                  {{ plain(fold.buildVerdict?.detail) }}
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
                    <span class="w-full break-words text-fg-soft">{{ plain(release.detail) }}</span>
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
                        [qitsField]="{ derived: ['detail'] }"
                        >{{ plain(phase.detail) }}</span
                      >
                    }
                  </li>
                }
              </ul>

              @let rows = runsOf(fold);
              @if (rows.length) {
                <details
                  class="mt-1"
                  data-worktrees
                  [open]="isOpen(fold.foldSha ?? '', !!fold.current)"
                  (toggle)="toggled(fold.foldSha ?? '', $event)"
                >
                  <summary
                    class="cursor-pointer text-xs text-fg-soft"
                    [fieldOf]="fold"
                    [qitsField]="marks.pipelines"
                  >
                    {{ rows.length }} {{ rows.length === 1 ? 'worktree' : 'worktrees' }}
                  </summary>
                  <ol class="m-0 mt-1 flex list-none flex-col gap-1.5 p-0 pl-3">
                    @for (row of rows; track row.key) {
                      <li
                        data-worktree-run
                        [attr.data-standing]="row.standing"
                        [qitsEntity]="row.newest"
                        entityKey="id"
                      >
                        <app-worktree-run
                          [run]="row.newest"
                          [label]="row.label"
                          [attempt]="row.runs > 1 ? row.runs : 0"
                          [of]="row.runs"
                          [slug]="slug()"
                          [liveTests]="counts()"
                        />
                        @if (row.earlier.length) {
                          <details
                            class="mt-0.5 pl-3"
                            data-earlier
                            [open]="isOpen(fold.foldSha + ' ' + row.key, false)"
                            (toggle)="toggled(fold.foldSha + ' ' + row.key, $event)"
                          >
                            <summary
                              class="cursor-pointer text-xs text-fg-muted"
                              [fieldOf]="row.newest"
                              [qitsField]="marks.generation"
                            >
                              {{ row.earlier.length }} earlier
                              {{ row.earlier.length === 1 ? 'attempt' : 'attempts' }}
                            </summary>
                            @for (run of row.earlier; track run.id; let i = $index) {
                              <div
                                class="mt-0.5"
                                [qitsEntity]="run"
                                entityKey="id"
                                data-earlier-run
                              >
                                <app-worktree-run
                                  [run]="run"
                                  [label]="row.label"
                                  [attempt]="row.runs - 1 - i"
                                  [of]="row.runs"
                                  [slug]="slug()"
                                  [liveTests]="counts()"
                                />
                              </div>
                            }
                          </details>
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
  /** The open project's slug, for the steps' pages. */
  readonly slug = input('');
  /**
   * The running steps' test counts the page reads again (qits-5228); none from a page that does not.
   * The builds themselves are never read for a count.
   */
  readonly liveTests = input<LiveStepTests>(NO_LIVE_TESTS);

  /**
   * Which disclosures the reader opened or closed, by fold (and worktree): a live read draws the
   * folds again, and each keeps its state (qits-4009). One not touched yet is open for the
   * current fold's worktrees and closed for the rest.
   */
  private readonly opened = signal<ReadonlyMap<string, boolean>>(new Map());

  protected isOpen(key: string, otherwise: boolean): boolean {
    return this.opened().get(key) ?? otherwise;
  }

  protected toggled(key: string, event: Event): void {
    const open = (event.target as HTMLDetailsElement).open;
    this.opened.update((opened) =>
      opened.get(key) === open ? opened : new Map(opened).set(key, open),
    );
  }

  /** A fold's worktrees' runs, as the tab lists them. */
  protected runsOf(fold: FoldBuild): readonly WorktreeRun[] {
    return worktreeRuns(fold.pipelines);
  }

  protected readonly short = shortShaOrNone;
  protected readonly instant = formatInstant;
  protected readonly ago = (iso: string | null | undefined) => formatRelativeTime(iso);
  protected readonly none = NONE;
  protected readonly word = buildWord;
  protected readonly duration = durationOf;
  protected readonly attempts = attemptsOf;
  protected readonly marks = MARKS;
  protected readonly plain = plainText;

  protected tone(word: string | null | undefined): ChipTone {
    return TONES[buildStateOf(word)];
  }

  /** Every fold's builds, read again whenever the request on show changes. */
  protected readonly builds = qitsResource(RELEASE_BUILDS, () => {
    const request = this.request();
    // Read again for a new fold, state or change of the request: its builds move with it.
    void [request.mergedSha, request.state, request.updatedAt];
    return readAddressOf(request);
  });

  /**
   * The newest answer for the request on show: a read again keeps the folds drawn (and their
   * disclosures open) until it answers.
   */
  private readonly answer = linkedSignal<
    { readonly id: string; readonly value: BuildsAnswer | undefined },
    BuildsAnswer | undefined
  >({
    source: () => ({
      id: this.request().qualifiedId ?? '',
      value: this.builds.hasValue() ? this.builds.value() : undefined,
    }),
    computation: (next, previous) =>
      next.value ?? (previous && previous.source.id === next.id ? previous.value : undefined),
  });

  protected readonly folds = computed(() => foldsInOrder(this.answer()));

  /**
   * The counts shown over the builds' own. The page drops its counts when it reads the request
   * again, and the builds follow a moment later: until they answer, the last counts stay.
   */
  protected readonly counts = linkedSignal<
    { readonly answer: BuildsAnswer | undefined; readonly live: LiveStepTests },
    LiveStepTests
  >({
    source: () => ({ answer: this.answer(), live: this.liveTests() }),
    computation: ({ answer, live }, previous) =>
      previous && previous.source.answer === answer && !live.size ? previous.value : live,
  });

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
  worktree: { derived: ['worktreeKind', 'worktreeName', 'worktreeLabel', 'generation'] },
  generation: { derived: ['generation'] },
  pipelineSha: { derived: ['sha'] },
  created: { derived: ['createdAt'] },
  jobs: { derived: ['jobs'] },
} as const;
