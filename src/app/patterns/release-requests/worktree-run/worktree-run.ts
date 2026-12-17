import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import { buildStateOf, buildWord } from '$core/release-requests/release-builds';
import type { FoldPipeline } from '$core/release-requests/release-builds.consumes';
import type { StepState } from '$core/release-requests/release-lifecycle';
import {
  formatInstant,
  formatRelativeTime,
  shortShaOrNone,
} from '$core/release-requests/release-request-model';
import { Chip, type ChipTone } from '$ui/components/chip/chip';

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
 * then each job with its steps. Each step is a chip that opens the step's page with its terminal
 * output (`open-fold-step`).
 *
 * Marks (qits-2141): the run is an entity by `id`; its values are marked by the fields they come
 * from.
 */
@Component({
  selector: 'app-worktree-run',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, QitsEntity, QitsExit, QitsField],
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
      @for (job of run().jobs ?? []; track job.id) {
        <div class="mt-0.5 flex flex-wrap items-center gap-1 text-xs">
          <span class="font-semibold" [fieldOf]="run()" [qitsField]="marks.jobs">{{
            job.name
          }}</span>
          @for (step of job.steps ?? []; track step.id) {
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

  /** A step chip opens the step's page, with its terminal output (qits-4009). */
  protected readonly opening = outcomes('open-fold-step', {
    step: exit('projects/:slug/releases/builds/:stepRunId'),
  });

  protected readonly short = shortShaOrNone;
  protected readonly instant = formatInstant;
  protected readonly ago = (iso: string | null | undefined) => formatRelativeTime(iso);
  protected readonly word = buildWord;
  protected readonly marks = MARKS;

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
