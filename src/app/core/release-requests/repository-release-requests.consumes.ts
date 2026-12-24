import type { Consumed } from '@qits/angular';
import type { ListRepositoryReleaseRequestsResponses } from '../../api/release';

/**
 * `REPOSITORY_RELEASE_REQUESTS` (qits-2506): one repository's release requests, in the order the
 * platform runs them (qits-3953: running, next, waiting, then ended newest first), as its Release
 * requests page lists them: each one's logical id and its project's slug, state, version, approval (state, by
 * whom, when), the branches it carries (`requestItems`), when it last changed and where it stands
 * in the queue (`queue`).
 */
export const LIST_REPOSITORY_RELEASE_REQUESTS = [
  'requests[].qualifiedId',
  'requests[].projectSlug',
  'requests[].state',
  'requests[].version',
  'requests[].approvalState',
  'requests[].approvedBy',
  'requests[].approvedAt',
  'requests[].sources[].name',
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
