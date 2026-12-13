import type { Consumed } from '@qits/angular';
import type { ListProjectReleaseRequestsResponses } from '../../api/release';

/**
 * What the Components page reads from qits-release-service's `listProjectReleaseRequests`
 * (`PROJECT_RELEASES`, qits-3653): every request of the project, from which a Components tile shows
 * its repository's open or last released request (`last-release.ts`): its repository, state,
 * version and id (shown while it has no version), and the times its working time is made of:
 * opened, build verdict set, approved, and merged to main.
 */
export const LIST_PROJECT_RELEASES = [
  'requests[].id',
  'requests[].qualifiedId',
  'requests[].repoId',
  'requests[].state',
  'requests[].version',
  'requests[].createdAt',
  'requests[].attemptStartedAt',
  'requests[].attemptFinishedAt',
  'requests[].buildVerdict.updatedAt',
  'requests[].approvalRequired',
  'requests[].approvedAt',
  'requests[].mergedToMainAt',
] as const;

/** One request of the project, cut to what a tile reads. */
export type ProjectRelease = NonNullable<
  Consumed<ListProjectReleaseRequestsResponses[200], typeof LIST_PROJECT_RELEASES>['requests']
>[number];
