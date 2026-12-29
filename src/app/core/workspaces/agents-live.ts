import type { Signal } from '@angular/core';
import { followSubject, idsOf, LiveChanges, type Followed } from '$core/events/live-subjects';

/** qits-workspaces' live stream (`streamLive`), on its own origin. */
export const AGENTS_LIVE_PATH = '/workspaces/api/live';

/**
 * Follows the agents of all projects, while the caller lives (qits-5603): the ids of the agents that
 * changed, themselves, a wait of theirs or their workspace. One stream for the tab. While it is
 * live, it tells whatever qits-workspaces' events do (`WORKSPACE_EVENTS`), and also what no event
 * does, such as a container that stopped. Call it in an injection context.
 */
export function followAgents(): Signal<Followed<LiveChanges<string>> | undefined> {
  return followSubject(
    () => AGENTS_LIVE_PATH,
    (streams, path) => streams.subject('workspaces', path, () => new LiveChanges(idsOf('agents'))),
  );
}
