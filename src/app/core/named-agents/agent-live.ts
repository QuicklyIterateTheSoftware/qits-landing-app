import type { Signal } from '@angular/core';
import type { QitsDomainEvent } from '@qits/angular';
import { rowsAsEvents } from '$core/events/row-events';
import { followSubject, LiveChanges, type Followed } from '$core/events/live-subjects';
import { PROJECTS_LIVE_PATH } from '$core/projects/projects-live';
import { NAMED_AGENT_STATE_CHANGED } from './named-agents';

/**
 * Follows the state of the named agent `name`, while the caller lives (qits-5603), on qits-projects'
 * live stream: its rows have the fields of `NamedAgentStateChanged` and are handed on as that event,
 * the first of each connection with the state as it is now. Call it in an injection context.
 */
export function followNamedAgent(
  name: () => string | undefined,
): Signal<Followed<LiveChanges<QitsDomainEvent>> | undefined> {
  return followSubject(name, (streams, agent) =>
    streams.subject(
      'projects',
      `${PROJECTS_LIVE_PATH}?agent=${encodeURIComponent(agent)}`,
      () => new LiveChanges(rowsAsEvents('agent', NAMED_AGENT_STATE_CHANGED)),
    ),
  );
}
