import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, PLATFORM_ID } from '@angular/core';
import { qitsResource } from '@qits/angular';
import type { ListedAgent } from './agents.consumes';
import { ACTIVE_AGENTS } from './agents.operations';
import { followSessionNames } from './session-names';
import { AGENT_STATUS_EVENTS, WORKSPACE_REFRESH_DEBOUNCE_MS } from './workspace-events';

/**
 * The ACTIVE agents of all projects with their waits and attention (epic qits-1681, qits-5418): one
 * root service holding one `qitsResource` over `ACTIVE_AGENTS`, in the browser only (the server
 * render has no session to send). The sidebar's agents menu (which reads it again on each opening,
 * `resource.reload()`), the Agents page, an agent's page and the Assignee field share it. A failed
 * read again keeps the agents shown.
 *
 * Staleness (qits-1270): the resource's `refreshOn`, `AGENT_STATUS_EVENTS` of any project → the
 * agents, debounced 1 s; and `SESSION_NAME_EVENTS`, 15 s later (`followSessionNames`). A wait's request gates follow `RELEASE_REQUEST_EVENTS` through
 * `ProjectReleaseRequests`, an item's status and block `WORK_EVENTS` wherever the work is followed,
 * not this. No timer and no second stream.
 */
@Injectable({ providedIn: 'root' })
export class ActiveAgents {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly resource = qitsResource(
    ACTIVE_AGENTS,
    () => (this.browser ? { query: { state: 'ACTIVE' as const } } : undefined),
    {
      refreshOn: { names: AGENT_STATUS_EVENTS, debounceMs: WORKSPACE_REFRESH_DEBOUNCE_MS },
    },
  );

  constructor() {
    followSessionNames(this.resource, () => this.agents().some((agent) => agent.sessionName));
  }

  /** The agents, as the service orders them; none until it answered. */
  readonly agents = computed((): readonly ListedAgent[] =>
    this.resource.hasValue() ? (this.resource.value()?.agents ?? []) : [],
  );
}
