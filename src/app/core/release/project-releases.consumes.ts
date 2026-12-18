import type { Consumed } from '@qits/angular';
import type { ListProjectLastReleasesResponses } from '../../api/release';

/**
 * What the Components page reads from qits-release-service's `listProjectLastReleases`
 * (`PROJECT_RELEASES`, qits-3653, qits-4011): each repository's open or last released request,
 * which its Components tile shows (`last-release.ts`): its repository, state,
 * version and id (shown while it has no version), when it was opened, its finalized release time
 * (`releaseSeconds`, qits-3996), its repository's historical p95 release duration
 * (`p95ReleaseSeconds`, qits-4160), and its in-progress live timing (`timing`, qits-4160).
 */
export const LIST_PROJECT_RELEASES = [
  'requests[].id',
  'requests[].qualifiedId',
  'requests[].repoId',
  'requests[].state',
  'requests[].version',
  'requests[].createdAt',
  'requests[].releaseSeconds',
  'requests[].p95ReleaseSeconds',
  'requests[].timing.elapsedSeconds',
  'requests[].timing.activeStartedAt',
] as const;

/** One request of the project, cut to what a tile reads. */
export type ProjectRelease = NonNullable<
  Consumed<ListProjectLastReleasesResponses[200], typeof LIST_PROJECT_RELEASES>['requests']
>[number];
