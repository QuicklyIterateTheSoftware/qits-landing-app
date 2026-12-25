import type { Consumed } from '@qits/angular';
import type { ListRepositoryReleaseRequestsResponses } from '../../api/release';

/**
 * `REPOSITORY_RELEASE_REQUESTS` (qits-2506): one repository's release requests, in the order the
 * platform runs them (qits-3953: running, next, waiting, then ended newest first), as its Release
 * requests page lists them: each one's logical id and its project's slug, state, version, approval (state, by
 * whom, when; an agent by its id too), the branches it carries (`requestItems`), when it last changed and where it stands
 * in the queue (`queue`). The Commits page places a release on the branch by its commit
 * (`releasedSha`, or `mergedSha`) and its branches by theirs (`sources[].headSha`, qits-5175).
 */
export const LIST_REPOSITORY_RELEASE_REQUESTS = [
  'requests[].qualifiedId',
  'requests[].projectSlug',
  'requests[].state',
  'requests[].version',
  'requests[].approvalState',
  'requests[].approvedBy',
  'requests[].approvedByAgentId',
  'requests[].approvedAt',
  'requests[].sources[].name',
  'requests[].sources[].headSha',
  'requests[].mergedSha',
  'requests[].releasedSha',
  'requests[].updatedAt',
  'requests[].queue.group',
  'requests[].queue.position',
  'requests[].queue.reason',
  'requests[].queue.predictedStartAt',
  'requests[].queue.predictedFinishAt',
] as const;

/** One repository's release requests, cut to what the page reads. */
export type RepositoryReleaseRequests = Consumed<
  ListRepositoryReleaseRequestsResponses[200],
  typeof LIST_REPOSITORY_RELEASE_REQUESTS
>;

/** One of them. */
export type RepositoryReleaseRequest = NonNullable<RepositoryReleaseRequests['requests']>[number];
