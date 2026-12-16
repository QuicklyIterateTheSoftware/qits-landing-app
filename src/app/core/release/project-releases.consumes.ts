import type { Consumed } from '@qits/angular';
import type { ListProjectLastReleasesResponses } from '../../api/release';

/**
 * What the Components page reads from qits-release-service's `listProjectLastReleases`
 * (`PROJECT_RELEASES`, qits-3653, qits-4011): each repository's open or last released request,
 * which its Components tile shows (`last-release.ts`): its repository, state,
 * version and id (shown while it has no version), when it was opened, and its release time, which
 * the service measures (`releaseSeconds`, qits-3996).
 */
export const LIST_PROJECT_RELEASES = [
  'requests[].id',
  'requests[].qualifiedId',
  'requests[].repoId',
  'requests[].state',
  'requests[].version',
  'requests[].createdAt',
  'requests[].releaseSeconds',
] as const;

/** One request of the project, cut to what a tile reads. */
export type ProjectRelease = NonNullable<
  Consumed<ListProjectLastReleasesResponses[200], typeof LIST_PROJECT_RELEASES>['requests']
>[number];
