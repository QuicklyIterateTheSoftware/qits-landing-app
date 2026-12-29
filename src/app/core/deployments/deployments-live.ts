import type { Signal } from '@angular/core';
import { followSubject, idsOf, LiveChanges, type Followed } from '$core/events/live-subjects';

/** qits-deployments' live stream (`streamDeployments`), on its own origin. */
export const DEPLOYMENTS_LIVE_PATH = '/deployments/api/live';

/**
 * Follows the deployments of the project `slug` names, while the caller lives (qits-5603): the names
 * of the applications of which a deployment or a deployment request changed. While it is live, it
 * tells whatever `DEPLOYMENT_REQUEST_EVENTS` do, and also what no event does, such as a hold. Call it
 * in an injection context.
 */
export function followDeployments(
  slug: () => string | undefined,
): Signal<Followed<LiveChanges<string>> | undefined> {
  return followSubject(slug, (streams, name) =>
    streams.subject(
      'deployments',
      `${DEPLOYMENTS_LIVE_PATH}?project=${encodeURIComponent(name)}`,
      () => new LiveChanges(idsOf('deployments')),
    ),
  );
}
