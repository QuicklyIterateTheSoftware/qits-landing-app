import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { qitsResource } from '@qits/angular';
import { followChanged, readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import type { ListedAgent } from './agents.consumes';
import { followAgents } from './agents-live';
import { ACTIVE_AGENTS } from './agents.operations';
import { followSessionNames } from './session-names';
import { AGENT_STATUS_EVENTS, WORKSPACE_REFRESH_DEBOUNCE_MS } from './workspace-events';

/**
 * Holds the root `ActiveAgents` instance once it has been instantiated (by `Shell` or another
 * consumer), allowing zero-N+1 readers like `AgentNames` to look up live agents in memory without
 * eagerly instantiating `ActiveAgents` where the shell is not mounted (qits-6103).
 */
@Injectable({ providedIn: 'root' })
export class ActiveAgentsHandle {
  readonly current = signal<ActiveAgents | null>(null);
}

/**
 * The ACTIVE agents of all projects with their waits and attention (epic qits-1681, qits-5418): one
 * root service holding one `qitsResource` over `ACTIVE_AGENTS`, in the browser only (the server
 * render has no session to send). The sidebar's agents menu (which reads it again on each opening,
 * `resource.reload()`), the Agents page, an agent's page and the Assignee field share it. A failed
 * read again keeps the agents shown.
 *
 * Staleness (qits-5603): the live stream of qits-workspaces (`followAgents`) names the agents that
 * changed → the agents, at most every 2 s, and once when the stream is ready again. While there is no
 * stream (`isAway`): the resource's `refreshOn`, `AGENT_STATUS_EVENTS` of any project, debounced 1 s.
 * And `SESSION_NAME_EVENTS`, 15 s later (`followSessionNames`). A wait's request gates follow `RELEASE_REQUEST_EVENTS` through
 * `ProjectReleaseRequests`, an item's status and block `WORK_EVENTS` wherever the work is followed,
 * not this. No timer.
 */
@Injectable({ providedIn: 'root' })
export class ActiveAgents {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly live = followAgents();

  readonly resource = qitsResource(
    readSettled(ACTIVE_AGENTS, () => this.live()),
    () => (this.browser ? { query: { state: 'ACTIVE' as const } } : undefined),
    {
      refreshOn: {
        names: AGENT_STATUS_EVENTS,
        when: () => isAway(this.live()),
        debounceMs: WORKSPACE_REFRESH_DEBOUNCE_MS,
      },
    },
  );

  constructor() {
    inject(ActiveAgentsHandle).current.set(this);
    followChanged(this.live, this.resource);
    followSessionNames(this.resource, () => this.agents().some((agent) => agent.sessionName));
  }

  /** The agents, as the service orders them; none until it answered. */
  readonly agents = computed((): readonly ListedAgent[] =>
    this.resource.hasValue() ? (this.resource.value()?.agents ?? []) : [],
  );
}
