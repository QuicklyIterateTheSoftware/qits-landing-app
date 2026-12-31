import type { Signal } from '@angular/core';
import type { QitsRefreshOn } from '@qits/angular';
import {
  followSubject,
  idsOf,
  isAway,
  LiveChanges,
  type Followed,
} from '$core/events/live-subjects';
import { NODES_EVENTS } from './nodes-events';

/** nodes-control's live stream of the nodes that changed (nodes-104), on its own origin. */
export const NODES_LIVE_PATH = '/nodes/api/live?of=nodes';

/** The nodes that changed, by id, as a page's reads follow them. */
export type FollowedNodes = Signal<Followed<LiveChanges<string>> | undefined>;

/** What only the stream without `of` has: a nodes-control from before `of=nodes` sends that one. */
const OTHER_STREAM: ReadonlySet<string> = new Set(['node', 'container', 'service']);

/**
 * Follows the nodes, while the caller lives and `active` holds (nodes-104, qits-6098): one stream
 * for the tab. While it is live, it tells whatever `NODES_EVENTS` do. The ids are not read: a
 * removed node may be missing among them, and one node's change can show at another. Of containers,
 * services, memory, devices and deployments it tells nothing. Call it in an injection context.
 */
export function followNodes(active: () => boolean = () => true): FollowedNodes {
  return followSubject(
    () => (active() ? NODES_LIVE_PATH : undefined),
    (streams, path) =>
      streams.subject(
        'nodes',
        path,
        () => new LiveChanges(idsOf('nodes'), ({ kind }) => OTHER_STREAM.has(kind)),
      ),
  );
}

/**
 * The `refreshOn` of a read that follows `nodes`: `names`, of which `NODES_EVENTS` count only while no
 * stream tells the same.
 */
export function nodesRefresh(
  nodes: FollowedNodes,
  names: readonly string[] = NODES_EVENTS,
  debounceMs?: number,
): QitsRefreshOn {
  const told: ReadonlySet<string> = new Set(NODES_EVENTS);
  return { names, debounceMs, when: ({ name }) => !told.has(name) || isAway(nodes()) };
}
