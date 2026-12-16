import type { Consumed } from '@qits/angular';
import type { ListRepositoryReleaseRequestsResponses } from '../../api/release';

/**
 * What the Components page reads from qits-release-service's `listRepositoryReleaseRequests`
 * (`REPOSITORY_RELEASES`, qits-3653, qits-4011): one repository's open requests plus its last ten
 * finalized ones, from which its Components tile shows its open or last released request
 * (`last-release.ts`): its repository, state, version and id (shown while it has no version), when
 * it was opened, and its release time, which the service measures (`releaseSeconds`, qits-3996).
 */
export const LIST_REPOSITORY_RELEASES = [
  'requests[].id',
  'requests[].qualifiedId',
  'requests[].repoId',
  'requests[].state',
  'requests[].version',
  'requests[].createdAt',
  'requests[].releaseSeconds',
] as const;

/** One request of the repository, cut to what a tile reads. */
export type RepositoryRelease = NonNullable<
  Consumed<ListRepositoryReleaseRequestsResponses[200], typeof LIST_REPOSITORY_RELEASES>['requests']
>[number];
