import { ofProject } from './agent-lists';
import { isProject, type ProjectRef } from '$core/events/project-ref';
import { payloadOf, type PayloadIds, type WithPayload } from '$core/events/refresh-on';

/**
 * qits-workspaces' lifecycle events (qits-1236, its `qits-workspaces-events` vocabulary): an agent
 * placed in a slot, started, refused, requeued, obsolete, deferred, removed, or
 * its harness gone; a slot started, failed or removed. Each names its ids flat and top-level, as
 * strings: `agentId`, `workQualifiedId` (the agent's item, `<slug>-<n>`), `workspaceId` (the slot's row id, as a string) and `repositoryId`
 * (the wrapper). A field the row does not have (a queued agent's slot) is absent.
 *
 * Since epic qits-1681 also an agent's status: a wait opened, its subject moved, a wait closed, its
 * activity flipped, its attention changed. These five also name the agent's `projectSlug`. `AgentNudged` (qits-1460, the nudge an idle agent is handed) names only the
 * lifecycle events' four ids.
 */
export const WORKSPACE_EVENTS = [
  'AgentPlaced',
  'AgentStarted',
  'AgentStartRefused',
  'AgentRequeued',
  'AgentObsolete',
  'AgentCleanupDeferred',
  'AgentRemoved',
  'AgentHarnessExited',
  'WorkspaceStarted',
  'WorkspaceFailed',
  'WorkspaceRemoved',
  'AgentWaitOpened',
  'AgentWaitChanged',
  'AgentWaitClosed',
  'AgentActivityChanged',
  'AgentAttentionChanged',
  'AgentNudged',
] as const;

/**
 * The lifecycle events that can change an agent's harness (which command its terminal or chat
 * attaches to, and whether it runs): a start, a refused start, its exit, its
 * removal, and its slot's container starting, failing or going. A placement is not among them: it
 * gives the agent a slot, which the agent page reads (`loadAgent`), and the tab follows that slot.
 */
export const HARNESS_EVENTS = [
  'AgentStarted',
  'AgentStartRefused',
  'AgentHarnessExited',
  'AgentRemoved',
  'WorkspaceStarted',
  'WorkspaceFailed',
  'WorkspaceRemoved',
] as const satisfies readonly (typeof WORKSPACE_EVENTS)[number][];

/**
 * The lifecycle events that move a runner's slot counts (its live containers, its ACTIVE
 * workspaces): a slot started, failed or removed, and an agent placed (which may open a slot).
 * None names its runner, so a runner list cannot narrow them by id.
 */
export const SLOT_EVENTS = [
  'AgentPlaced',
  'WorkspaceStarted',
  'WorkspaceFailed',
  'WorkspaceRemoved',
] as const satisfies readonly (typeof WORKSPACE_EVENTS)[number][];

/**
 * The lifecycle events that move which work items have an ACTIVE placed agent (qits-workspaces'
 * open work-item workspaces, `listOpenWorkspaces`), the ACTIVE agents (`listAgents?state=ACTIVE`)
 * and an item's placed agents in every state (`listWorkItemWorkspaces`): placed, requeued (its
 * slot taken back), obsolete (no longer ACTIVE), removed. An agent's creation is not announced:
 * a queued agent shows only once it is placed.
 */
export const ACTIVE_AGENT_EVENTS = [
  'AgentPlaced',
  'AgentRequeued',
  'AgentObsolete',
  'AgentRemoved',
] as const satisfies readonly (typeof WORKSPACE_EVENTS)[number][];

/**
 * The events that can change a project's agents as `LIST_PROJECT_ACTIVE_AGENTS` reads them (epic
 * qits-1681): their waits (opened, the subject moved, closed), their activity, their attention, a
 * nudge, their start-up phase (qits-2007: the slot's container started, the agent's session
 * launched), and which agents are ACTIVE at all (`ACTIVE_AGENT_EVENTS`). The five status events
 * name the `projectSlug`; the nudge and the lifecycle events name only the agent, its item, its slot
 * and its repository.
 */
export const AGENT_STATUS_EVENTS = [
  'AgentWaitOpened',
  'AgentWaitChanged',
  'AgentWaitClosed',
  'AgentActivityChanged',
  'AgentAttentionChanged',
  'AgentNudged',
  'AgentStarted',
  'WorkspaceStarted',
  ...ACTIVE_AGENT_EVENTS,
] as const satisfies readonly (typeof WORKSPACE_EVENTS)[number][];

/** How long a burst of lifecycle events waits before the page reads again: at most once a second. */
export const WORKSPACE_REFRESH_DEBOUNCE_MS = 1_000;

/** The ids a lifecycle event's payload names. */
export interface WorkspaceEventIds {
  readonly agentId?: string;
  /** The agent's work item, by its qualified id (qits-4912). */
  readonly workQualifiedId?: string;
  readonly workspaceId?: string;
  readonly repositoryId?: string;
}

/** The ids `event`'s payload names; none when it names none, or is not JSON. */
export function workspaceEventIds(event: WithPayload): WorkspaceEventIds {
  const record = payloadOf(event);
  if (!record) return {};
  const id = (key: string) => {
    const value = record[key];
    return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
  };
  return {
    agentId: id('agentId'),
    workQualifiedId: id('workQualifiedId'),
    workspaceId: id('workspaceId'),
    repositoryId: id('repositoryId'),
  };
}

/**
 * Whether `event` is about what a page shows: any of `scope`'s ids it names matches. A page names
 * what it is about (a project's wrapper, a slot, an item and its agent's slot), or several such
 * scopes (the wrapper and each agent it lists); an event that names none of them is somebody
 * else's.
 */
export function concerns(
  event: WithPayload,
  scope: WorkspaceEventIds | readonly WorkspaceEventIds[],
): boolean {
  const ids = workspaceEventIds(event);
  const scopes: readonly WorkspaceEventIds[] = Array.isArray(scope) ? scope : [scope];
  return scopes.some((scope) => matches(ids, scope));
}

function matches(ids: WorkspaceEventIds, scope: WorkspaceEventIds): boolean {
  return (
    (!!scope.repositoryId && ids.repositoryId === scope.repositoryId) ||
    (!!scope.workspaceId && ids.workspaceId === scope.workspaceId) ||
    (!!scope.agentId && ids.agentId === scope.agentId) ||
    (!!scope.workQualifiedId && ids.workQualifiedId === scope.workQualifiedId)
  );
}

/**
 * Whether an `AGENT_STATUS_EVENTS` event (its payload's `ids`) is about the ACTIVE agents of the
 * project `project` while `listed` are the ones shown: the five status events by their
 * `projectSlug` (`isProject`, qits-3083); the others, which name no project, by their item
 * (`workQualifiedId` is `<slug>-<n>`, qits-4912), or by an agent or a slot of the agents already
 * listed. A repository says nothing: two projects may each have one of that name. So an agent whose
 * event names no item, and that is not listed yet, shows on the next status event or visit. Nothing
 * is about no project. `ProjectActiveAgents` and the Agents page's `qitsResource` (qits-2143) narrow by it.
 */
export function aboutProjectAgents(
  ids: PayloadIds,
  project: ProjectRef | undefined,
  listed: readonly { readonly agentId?: string; readonly workspaceRowId?: number | null }[],
): boolean {
  if (!project) return false;
  const named = ids.projectSlug ?? ids.projectId;
  if (named) return isProject(named, project);
  if (ofProject(ids.workQualifiedId, project.slug)) return true;
  return listed.some(
    (agent) =>
      (!!ids.agentId && agent.agentId === ids.agentId) ||
      (!!ids.workspaceId && String(agent.workspaceRowId ?? '') === ids.workspaceId),
  );
}
