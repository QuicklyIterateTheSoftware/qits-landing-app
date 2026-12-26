import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import {
  buildStateOf,
  buildWord,
  foldFolderNote,
  PREPARER,
  PREPARER_EXPLAINED,
  readJob,
} from '$core/release-requests/release-builds';
import type { FoldPipeline, RunStep } from '$core/release-requests/release-builds.consumes';
import type { StepState } from '$core/release-requests/release-lifecycle';
import {
  formatInstant,
  formatRelativeTime,
  shortShaOrNone,
} from '$core/release-requests/release-request-model';
import { plainText } from '$core/release/ansi';
import { NO_LIVE_TESTS, type LiveStepTests } from '$core/release/live-step-tests';
import { isLiveStep } from '$core/release/release-steps';
import { Chip, type ChipTone } from '$ui/components/chip/chip';
import { Popover } from '$ui/components/popover/popover';
import { TestCountView } from '$ui/components/test-count/test-count';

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
 * One run of one of a request's worktrees at a fold, as the Builds tab lists it (qits-4009): the
 * worktree's name (`Fold build`, `Automation: CLI tapes`; its move number in the title), "attempt k
 * of n" when the worktree ran more than once at that commit, the commit and when the run was made,
 * then its jobs (qits-4253, `readJob`), each a group of its own: its title on a line (`Checkout · on
 * the node's preparer`, by the phases of its steps and its place; the word "preparer" is explained in
 * a popover, on hover, focus or a tap), then its steps, wrapping below it. Each step is a chip that
 * opens the step's page with its terminal output (`open-fold-step`), and beside it how many tests the
 * step ran (`ui-test-count`, qits-5228).
 *
 * A job's skipped steps fold into one line (`3 steps kept from the fold build`, `4 steps skipped`);
 * opened, it lists them as links with the service's own sentence. A release working in the fold
 * build's folder says so above its jobs, or that it prepares again (`foldFolderNote`).
 *
 * Marks (qits-2141): the run is an entity by `id`; its values are marked by the fields they come
 * from.
 */
@Component({
  selector: 'app-worktree-run',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, Popover, QitsEntity, QitsExit, QitsField, TestCountView],
  host: { class: 'block' },
  template: `
    <div [qitsEntity]="run()" entityKey="id" data-run>
      <div class="flex flex-wrap items-baseline gap-2 text-xs">
        <span
          class="font-semibold"
          [title]="'move ' + run().generation"
          [fieldOf]="run()"
          [qitsField]="marks.worktree"
          data-worktree-label
          >{{ label() }}</span
        >
        @if (attempt()) {
          <span class="text-fg-muted" [fieldOf]="run()" [qitsField]="marks.generation" data-attempt
            >attempt {{ attempt() }} of {{ of() }}</span
          >
        }
        <span
          class="font-mono text-fg-muted"
          [title]="run().sha ?? ''"
          [fieldOf]="run()"
          [qitsField]="marks.pipelineSha"
          >at {{ short(run().sha) }}</span
        >
        <span
          class="text-fg-muted"
          [title]="instant(run().createdAt)"
          [fieldOf]="run()"
          [qitsField]="marks.created"
          >{{ ago(run().createdAt) }}</span
        >
      </div>
      @if (!run().jobs?.length) {
        <p class="m-0 text-xs text-fg-muted">No jobs ran.</p>
      }
      @if (folder(); as folder) {
        <p
          class="m-0 mt-0.5 text-xs text-fg-soft"
          [fieldOf]="run()"
          [qitsField]="marks.jobs"
          data-fold-folder
        >
          {{ folder }}
        </p>
      }
      @for (job of jobs(); track job.id) {
        <div class="mt-1 text-xs" role="group" [attr.aria-label]="job.title" data-job>
          <div class="font-semibold" [fieldOf]="run()" [qitsField]="marks.jobs" data-job-title>
            {{ job.work }}
            @if (job.where) {
              <span class="font-normal text-fg-soft"
                >· {{ job.where }}
                @if (job.inPreparer) {
                  <ui-popover #popover tapToOpen
                    ><span
                      class="cursor-help underline decoration-dotted underline-offset-2"
                      tabindex="0"
                      [attr.aria-describedby]="popover.panelId()"
                      data-preparer
                      >{{ preparer }}</span
                    ><span popover-content class="text-xs">{{ explained }}</span></ui-popover
                  >
                }
              </span>
            }
          </div>
          @if (job.steps.length) {
            <ul class="m-0 mt-0.5 flex list-none flex-wrap items-center gap-1 p-0">
              @for (step of job.steps; track step.id) {
                <li class="flex flex-wrap items-center gap-x-1">
                  <a
                    class="no-underline hover:underline"
                    [qitsExit]="opening.step"
                    [exitParams]="{ slug: slug(), stepRunId: '' + step.id }"
                    [title]="'Step ' + step.id + ': its terminal output'"
                    data-step-link
                  >
                    <ui-chip
                      [label]="(step.step ?? '') + ' ' + word(step.state)"
                      [tone]="tone(step.state)"
                      [fieldOf]="run()"
                      [qitsField]="marks.jobs"
                    />
                  </a>
                  @if (testsOf(step); as tests) {
                    <ui-test-count
                      class="mr-1 text-fg-soft"
                      [tests]="tests"
                      [live]="live(step.state)"
                      [fieldOf]="run()"
                      [qitsField]="marks.jobs"
                      data-tests
                    />
                  }
                </li>
              }
            </ul>
          }
          @if (job.skippedLine) {
            <details class="mt-0.5" data-skipped>
              <summary
                class="cursor-pointer text-fg-muted"
                [fieldOf]="run()"
                [qitsField]="marks.jobs"
              >
                {{ job.skippedLine }}
              </summary>
              @for (group of job.skipped; track group.why) {
                <div class="mt-0.5 pl-3" data-skipped-group>
                  <ul class="m-0 flex list-none flex-wrap gap-x-3 gap-y-0.5 p-0">
                    @for (step of group.steps; track step.id) {
                      <li>
                        <a
                          class="text-accent no-underline hover:underline"
                          [qitsExit]="opening.step"
                          [exitParams]="{ slug: slug(), stepRunId: '' + step.id }"
                          [title]="'Step ' + step.id + ': why it was skipped'"
                          [fieldOf]="run()"
                          [qitsField]="marks.jobs"
                          data-step-link
                          >{{ step.step }}</a
                        >
                      </li>
                    }
                  </ul>
                  @if (group.why) {
                    <p
                      class="m-0 wrap-anywhere text-fg-soft"
                      [fieldOf]="run()"
                      [qitsField]="marks.jobs"
                      data-why
                    >
                      {{ plain(group.why) }}
                    </p>
                  }
                </div>
              }
            </details>
          }
        </div>
      }
    </div>
  `,
})
export class WorktreeRun {
  /** The run: one move of the worktree, its jobs and their steps. */
  readonly run = input.required<FoldPipeline>();
  /** What the worktree is called. */
  readonly label = input.required<string>();
  /** Which attempt at this commit; 0 when the worktree ran once. */
  readonly attempt = input(0);
  /** How many times the worktree ran at this commit. */
  readonly of = input(1);
  /** The open project's slug, for the steps' pages. */
  readonly slug = input('');
  /** The running steps' test counts that are newer than the run's own (qits-5228). */
  readonly liveTests = input<LiveStepTests>(NO_LIVE_TESTS);

  /** A step chip opens the step's page, with its terminal output (qits-4009). */
  protected readonly opening = outcomes('open-fold-step', {
    step: exit('projects/:slug/releases/builds/:stepRunId'),
  });

  /** The run's jobs, as the tab reads them. */
  protected readonly jobs = computed(() => (this.run().jobs ?? []).map(readJob));
  /** What a release says of the fold build's folder. */
  protected readonly folder = computed(() => foldFolderNote(this.run()));

  protected readonly preparer = PREPARER;
  protected readonly explained = PREPARER_EXPLAINED;
  protected readonly plain = plainText;
  protected readonly short = shortShaOrNone;
  protected readonly instant = formatInstant;
  protected readonly ago = (iso: string | null | undefined) => formatRelativeTime(iso);
  protected readonly word = buildWord;
  protected readonly marks = MARKS;

  protected readonly live = isLiveStep;

  /** The step's test count, the newest that was read. */
  protected testsOf(step: RunStep) {
    return this.liveTests().get(step.id ?? 0) ?? step.tests;
  }

  protected tone(word: string | null | undefined): ChipTone {
    return TONES[buildStateOf(word)];
  }
}

/** What the line derives from a run rather than shows as is. */
const MARKS = {
  worktree: { derived: ['worktreeKind', 'worktreeName', 'worktreeLabel', 'generation'] },
  generation: { derived: ['generation'] },
  pipelineSha: { derived: ['sha'] },
  created: { derived: ['createdAt'] },
  jobs: { derived: ['jobs'] },
} as const;
