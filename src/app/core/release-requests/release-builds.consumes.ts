import type { GetReleaseRequestBuildsResponses } from '../../api/release';
import type { Consumed } from '@qits/angular';

/**
 * What the Builds tab reads of qits-release's `getReleaseRequestBuilds` (qits-3929): every fold
 * the request landed on, the current one first, with its build verdict, its release (one per
 * fold, `attempts` its tries), its phases (QA, PUBLISH, DEPLOY) as they stand or ended at that
 * fold, and its runs (`pipelines`: one per move of a worktree, newest first; the worktree's kind,
 * name and label, qits-4009), each with its jobs: where a job runs (`place`: `PREPARER` or
 * `CONTAINER`) and its steps by phase, name and state, with the service's own sentence (`detail`,
 * such as why a step was skipped; qits-4253) and the tests it ran (`tests`, qits-5228; no recording of
 * the builds holds a count yet, so the pact does not bind it).
 *
 * The answer also holds each fold's one `pipeline` (qits-4251), its jobs without the worktree they
 * belong to around them. The tab reads `pipelines`: it groups by worktree, and it alone holds a move
 * whose planning failed, which has no job.
 * `RELEASE_BUILDS` declares this list as its `consumes`, and its pact spec binds exactly these
 * fields.
 */
export const GET_RELEASE_REQUEST_BUILDS = [
  'currentFoldSha',
  'folds[].foldSha',
  'folds[].current',
  'folds[].foldedAt',
  'folds[].buildVerdict.state',
  'folds[].buildVerdict.detail',
  'folds[].release.stage',
  'folds[].release.version',
  'folds[].release.attempts',
  'folds[].release.detail',
  'folds[].phases[].phase',
  'folds[].phases[].state',
  'folds[].phases[].startedAt',
  'folds[].phases[].finishedAt',
  'folds[].phases[].detail',
  'folds[].pipelines[].id',
  'folds[].pipelines[].worktreeId',
  'folds[].pipelines[].worktreeKind',
  'folds[].pipelines[].worktreeName',
  'folds[].pipelines[].worktreeLabel',
  'folds[].pipelines[].generation',
  'folds[].pipelines[].sha',
  'folds[].pipelines[].createdAt',
  'folds[].pipelines[].jobs[].id',
  'folds[].pipelines[].jobs[].name',
  'folds[].pipelines[].jobs[].place',
  'folds[].pipelines[].jobs[].steps[].id',
  'folds[].pipelines[].jobs[].steps[].phase',
  'folds[].pipelines[].jobs[].steps[].step',
  'folds[].pipelines[].jobs[].steps[].state',
  'folds[].pipelines[].jobs[].steps[].detail',
  'folds[].pipelines[].jobs[].steps[].tests.run',
  'folds[].pipelines[].jobs[].steps[].tests.failed',
  'folds[].pipelines[].jobs[].steps[].tests.skipped',
  'folds[].pipelines[].jobs[].steps[].tests.expected',
] as const;

/** The builds answer, cut to what the tab reads. */
export type ReleaseBuilds = Consumed<
  GetReleaseRequestBuildsResponses[200],
  typeof GET_RELEASE_REQUEST_BUILDS
>;

/** One fold of the request and what ran for it. */
export type FoldBuild = NonNullable<ReleaseBuilds['folds']>[number];

/** One phase of a fold (QA, PUBLISH, DEPLOY). */
export type FoldPhase = NonNullable<FoldBuild['phases']>[number];

/** One run of a fold: one move of one of the request's worktrees (qits-4009). */
export type FoldPipeline = NonNullable<FoldBuild['pipelines']>[number];

/** One job of a run: its steps run one after the other in one place (qits-4253). */
export type RunJob = NonNullable<FoldPipeline['jobs']>[number];

/** One step of a job. */
export type RunStep = NonNullable<RunJob['steps']>[number];
