import type { Consumed } from '@qits/angular';
import type {
  GetReleaseRequestResponses,
  GetReleaseRequestStepLogResponses,
  GetShadowSummaryResponses,
  ListProjectReleaseRequestsResponses,
  ListShadowPairsResponses,
} from '../../api/release';

/**
 * What the app reads from qits-release-service's answers (epic qits-3367, feature qits-3380, the
 * shadow run). `shadow-release.operations.ts` declares each list as its operation's `consumes`, so
 * nothing else can be read, and `shadow-release.operations.pact.spec.ts` binds the same lists. To
 * read another field, add it here.
 */

/**
 * `SHADOW_PAIRS` (`listShadowPairs`): the shadow run's pairs, one per Java release request the
 * service mirrors. The page finds its Java request's pair by `java.id`, and the lists their rows'
 * pairs the same way; each side's request, state and verdict, the times to verdict and why the
 * mirror is not whole (`detail`).
 */
export const LIST_SHADOW_PAIRS = [
  'pairs[].repoId',
  'pairs[].repoName',
  'pairs[].projectId',
  'pairs[].openedAt',
  'pairs[].java.id',
  'pairs[].java.qualifiedId',
  'pairs[].java.state',
  'pairs[].java.verdict',
  'pairs[].java.secondsToVerdict',
  'pairs[].release.id',
  'pairs[].release.qualifiedId',
  'pairs[].release.state',
  'pairs[].release.verdict',
  'pairs[].release.secondsToVerdict',
  'pairs[].release.buildState',
  'pairs[].same',
  'pairs[].detail',
] as const;

/** The pairs, cut to what the app reads. */
export type ShadowPairs = Consumed<ListShadowPairsResponses[200], typeof LIST_SHADOW_PAIRS>;

/** One pair. */
export type ShadowPair = ShadowPairs['pairs'][number];

/**
 * `SHADOW_SUMMARY` (`getShadowSummary`): the shadow run in sum, as the Shadow run page's head
 * shows it.
 */
export const GET_SHADOW_SUMMARY = [
  'pairs',
  'bothVerdicts',
  'sameVerdict',
  'differentVerdict',
  'java.medianSecondsToVerdict',
  'release.medianSecondsToVerdict',
  'releaseFirst',
] as const;

/** The summary, cut to what the app reads. */
export type ShadowSummary = Consumed<GetShadowSummaryResponses[200], typeof GET_SHADOW_SUMMARY>;

/**
 * `MIRROR_REQUEST` (`getReleaseRequest`): the mirror request and its standing checkout, as the
 * release request page's shadow panel shows them: the request's ids, state and sentence, its
 * fold's gates, the volume (read whole: its state, target, attempts and sentence), each worktree,
 * and each step run with its state, memory, target and times.
 */
export const GET_MIRROR_REQUEST = [
  'request.id',
  'request.qualifiedId',
  'request.state',
  'request.detail',
  'request.mergedSha',
  'request.qualityGates[].kind',
  'request.qualityGates[].label',
  'request.qualityGates[].state',
  'request.qualityGates[].detail',
  'checkout.volume',
  'checkout.worktrees[].id',
  'checkout.worktrees[].kind',
  'checkout.worktrees[].name',
  'checkout.worktrees[].branch',
  'checkout.worktrees[].generation',
  'checkout.worktrees[].sha',
  'checkout.worktrees[].state',
  'checkout.worktrees[].detail',
  'checkout.steps[].id',
  'checkout.steps[].worktreeId',
  'checkout.steps[].generation',
  'checkout.steps[].position',
  'checkout.steps[].phase',
  'checkout.steps[].step',
  'checkout.steps[].state',
  'checkout.steps[].attempt',
  'checkout.steps[].memoryMb',
  'checkout.steps[].targetId',
  'checkout.steps[].exitCode',
  'checkout.steps[].oomKilled',
  'checkout.steps[].detail',
  'checkout.steps[].startedAt',
  'checkout.steps[].finishedAt',
] as const;

/** The mirror request with its checkout, cut to what the panel reads. */
export type MirrorRequest = Consumed<GetReleaseRequestResponses[200], typeof GET_MIRROR_REQUEST>;

/**
 * `MIRROR_STEP_LOG` (`getReleaseRequestStepLog`): one page of a step's log: its text, whether
 * more is there, where the next page starts and whether it is the stored tail of a failed step.
 */
export const GET_MIRROR_STEP_LOG = ['text', 'truncated', 'next', 'source'] as const;

/** One page of a step's log. */
export type MirrorStepLog = Consumed<
  GetReleaseRequestStepLogResponses[200],
  typeof GET_MIRROR_STEP_LOG
>;

/**
 * `PROJECT_RELEASES` (`listProjectReleaseRequests?state=all`, qits-3653): every request of the
 * project, from which a Components tile shows its repository's open or last released request
 * (`last-release.ts`): its repository, state, version and id (shown while it has no version), and
 * the times its working time is made of: opened, build verdict set, approved, and merged to main.
 */
export const LIST_PROJECT_RELEASES = [
  'requests[].id',
  'requests[].qualifiedId',
  'requests[].repoId',
  'requests[].state',
  'requests[].version',
  'requests[].createdAt',
  'requests[].buildVerdict.updatedAt',
  'requests[].approvalRequired',
  'requests[].approvedAt',
  'requests[].mergedToMainAt',
] as const;

/** One request of the project, cut to what a tile reads. */
export type ProjectRelease = NonNullable<
  Consumed<ListProjectReleaseRequestsResponses[200], typeof LIST_PROJECT_RELEASES>['requests']
>[number];
