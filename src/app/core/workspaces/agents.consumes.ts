import type {
  GetAgentActiveProcessResponses,
  GetAgentResponses,
  GetWorkspaceActiveProcessResponses,
  GetWorkspaceCapacityResponses,
  GetWorkspaceResponses,
  ListAgentsResponses,
  ListWorkspaceAgentsResponses,
  ListWorkspacesResponses,
} from '../../api/workspaces';
import type { Consumed } from '@qits/angular';

/**
 * What the workspace pages' operations (`agents.operations.ts`: qits-2143, qits-2146) read from
 * qits-workspaces' answers for the workspace pages (epic qits-1230). Each operation declares its
 * list as its `consumes`, so a page cannot read any other field, and its pact spec binds the same
 * lists. To read another field, add it here.
 *
 * Who leads an ad-hoc agent or workspace (qits-4758: `adhoc`, `leader`, `host`) and a named agent's
 * `name` are left out of the answer for every other one ({@link LEFT_OUT_FIELDS}). So is
 * `agentConfigurationError` (qits-5154) where the workspace has its agent configuration, and a
 * workspace's `home` and `node` (qits-5341) while it has no placement, or no container on a node.
 */

/**
 * The fields qits-workspaces leaves out where they do not apply: `name` for an agent of a work
 * item, `agentConfigurationError` for a workspace that has its agent configuration, the others for
 * all but ad-hoc ones. A pact binds them only in a state that records them.
 */
export const LEFT_OUT_FIELDS: ReadonlySet<string> = new Set([
  'name',
  // Of an ad-hoc agent only, and not from a qits-workspaces before qits-5788.
  'displayName',
  // Of an ad-hoc agent or a worker only, and not from a qits-workspaces before qits-5785.
  'sessionName',
  // Also left out for an agent of a work item: the item's id names the project.
  'projectSlug',
  'adhoc',
  'leader',
  'host',
  'agentConfigurationError',
  // Of an agent of a work item.
  'kind',
  // Of a wait held for no item.
  'work',
  // Where a workspace's container is placed (qits-5341): `home` while it has a placement, `node` while
  // nodes-control has its container on one.
  'home',
  'node',
  'askedAt',
  'keptBecause',
  // Harness transition or handover-only decommission of an ad-hoc agent (qits-5989).
  'targetHarness',
  'status',
  'requestedAt',
  'requestedBy',
  'automatic',
  'handover',
  'handoverAt',
  'replacementAgentId',
  'failureReason',
  'completedAt',
]);

/**
 * `ACTIVE_SLOTS` (`agents.operations.ts`), the Agents page's Workspaces: the slots of all projects
 * (`listWorkspaces`, ACTIVE only), each with its label, project, container state and placement.
 */
export const LIST_ACTIVE_SLOTS = [
  'entries[].workspace.id',
  'entries[].workspace.workspaceId',
  'entries[].workspace.projectSlug',
  'entries[].workspace.repository',
  'entries[].workspace.runtimeStatus',
  'entries[].workspace.runtimeError',
  'entries[].workspace.placement',
  'entries[].workspace.queuedAt',
  'entries[].workspace.home',
  'entries[].workspace.node',
  'entries[].workspace.admin',
  'entries[].workspace.daemonConnectedAt',
  'entries[].workspace.daemonVersion',
  'entries[].workspace.daemonOutdated',
  'entries[].workspace.adhoc',
  'entries[].workspace.leader',
  'entries[].workspace.host',
] as const;

/** One slot of that list, cut to what the page reads. */
export type ActiveSlot = NonNullable<
  NonNullable<
    Consumed<ListWorkspacesResponses[200], typeof LIST_ACTIVE_SLOTS>['entries']
  >[number]['workspace']
>;

/**
 * `SLOT_DETAIL` (`agents.operations.ts`): one slot (`getWorkspace`) and its status
 * strip — the container (and its error, which a QUEUED slot shows too, as its lease's detail; and
 * why it runs without the agent configuration, qits-5154), the placement, the daemon.
 *
 * No longer reads `workspace.runner` (epic qits-1481, ahead of qits-workspaces-service dropping
 * it): the page no longer names which runner a slot is on.
 */
export const GET_SLOT = [
  'workspace.id',
  'workspace.workspaceId',
  'workspace.projectSlug',
  'workspace.repository',
  'workspace.runtimeStatus',
  'workspace.runtimeError',
  'workspace.agentConfigurationError',
  'workspace.placement',
  'workspace.home',
  'workspace.node',
  'workspace.queuedAt',
  'workspace.admin',
  'workspace.daemonConnectedAt',
  'workspace.daemonVersion',
  'workspace.daemonOutdated',
  'workspace.adhoc',
  'workspace.leader',
  'workspace.host',
] as const;

/** One slot, cut to what the page reads. */
export type SlotDetail = NonNullable<
  Consumed<GetWorkspaceResponses[200], typeof GET_SLOT>['workspace']
>;

/**
 * `SLOT_AGENTS`: the agents a slot hosts (`listWorkspaceAgents`, epic qits-1667: the
 * workspace's own view of its agents), which the page lists and its container verbs name.
 */
export const LIST_SLOT_AGENTS = [
  'agents[].agentId',
  'agents[].entityId',
  'agents[].entityTitle',
  'agents[].entityStatus',
  'agents[].state',
  'agents[].runState',
  'agents[].admin',
  'agents[].harness',
  'agents[].activity',
  'agents[].waitingOn',
  'agents[].waitingOnSince',
  'agents[].wrapperBranch',
  'agents[].phase',
  'agents[].name',
  'agents[].displayName',
  'agents[].sessionName',
  'agents[].kind',
  'agents[].adhoc',
  'agents[].leader',
  'agents[].host',
  'agents[].removal.askedAt',
  'agents[].removal.keptBecause',
] as const;

/** The agents a slot hosts, as `SLOT_AGENTS` answers them. */
export type SlotAgents = Consumed<ListWorkspaceAgentsResponses[200], typeof LIST_SLOT_AGENTS>;

/** One agent a slot hosts, cut to what the page reads. */
export type SlotAgent = NonNullable<SlotAgents['agents']>[number];

/**
 * `SLOT_START`: the technical process starting the slot's
 * container, if one is live (`getWorkspaceActiveProcess`); its log is read from its own stream.
 */
export const GET_ACTIVE_PROCESS = ['technicalProcessId'] as const;

/** What the active-process read answers, cut to what the page reads. */
export type ActiveProcess = Consumed<
  GetWorkspaceActiveProcessResponses[200],
  typeof GET_ACTIVE_PROCESS
>;

/**
 * `AGENT_START`: the technical process starting the container of the slot the
 * agent is placed in, if one is live (`getAgentActiveProcess`, epic qits-1667: by the agent, so the
 * agent page asks nothing of the slot); its log is read from its own stream.
 */
export const GET_AGENT_ACTIVE_PROCESS = ['technicalProcessId'] as const;

/** What the agent's active-process read answers, cut to what the page reads. */
export type AgentActiveProcess = Consumed<
  GetAgentActiveProcessResponses[200],
  typeof GET_AGENT_ACTIVE_PROCESS
>;

/**
 * `ITEM_AGENTS`: a work item's ACTIVE agent (`listAgents?workId=&state=ACTIVE`,
 * by the item's qualified id), so the item's old agent address (`work/detail/<qualified id>/agent[/<tab>]`) can
 * lead to that agent's page (`agents/<agent id>`).
 */
export const LIST_ITEM_AGENTS = ['agents[].agentId', 'agents[].state'] as const;

/** One agent of an item, cut to what the page reads. */
export type ItemAgent = NonNullable<
  Consumed<ListAgentsResponses[200], typeof LIST_ITEM_AGENTS>['agents']
>[number];

/**
 * `AGENT_DETAIL`, an agent's page (`agents/<agent id>`, epic qits-1681): the agent (`getAgent`, in
 * any state), with what it works on (its item, the item's status and block), where (its slot, and
 * why that runs without the agent configuration, qits-5154), how it runs and what it waits on. Its
 * open waits and its attention come from the ACTIVE agents (`LIST_ALL_ACTIVE_AGENTS`), which the recorded
 * `getAgent` does not carry.
 */
export const GET_AGENT = [
  'agentId',
  'projectSlug',
  'repositoryProjectSlug',
  'workspaceRowId',
  'entityId',
  'entityTitle',
  'entityStatus',
  'entityBlocked',
  'state',
  'runState',
  'admin',
  'harness',
  'harnessPinned',
  'activity',
  'waitingOn',
  'waitingOnSince',
  'wrapperBranch',
  'phase',
  'name',
  'displayName',
  'sessionName',
  'kind',
  'adhoc',
  'leader',
  'host',
  'removal.askedAt',
  'removal.keptBecause',
  'transition.targetHarness',
  'transition.status',
  'transition.requestedAt',
  'transition.requestedBy',
  'transition.automatic',
  'transition.handover',
  'transition.handoverAt',
  'transition.replacementAgentId',
  'transition.failureReason',
  'transition.completedAt',
  'agentConfigurationError',
  'branches[].repositoryName',
  'branches[].repositoryProjectSlug',
  'branches[].repositoryGone',
  'branches[].branch',
  'branches[].sha',
  'branches[].pushedAt',
] as const;

/** One agent, cut to what the page reads. */
export type AgentDetail = Consumed<GetAgentResponses[200], typeof GET_AGENT>;

/**
 * `NAMED_AGENT`: what a name of an agent shows and links (`core/workspaces/agent-names.ts`,
 * qits-5274): its names, or the work item it works on.
 */
export const GET_NAMED_AGENT = ['name', 'displayName', 'entityId'] as const;

/** One agent, by what names it. */
export type NamedAgent = Consumed<GetAgentResponses[200], typeof GET_NAMED_AGENT>;

/**
 * `ACTIVE_AGENTS` (`agents.operations.ts`, read by `ActiveAgents`): the ACTIVE agents of all projects
 * with what each waits on and what it needs a person for (epic qits-1681). Each with its project
 * (`projectSlug`, else `repositoryProjectSlug`: `projectOfAgent`), its item (and the item's status
 * and block), its slot, how it runs, its activity, its open waits with their subjects and the
 * project of each (null until qits-workspaces looked the subject up), and its attention; and
 * its start-up phase (qits-2007: `phase` QUEUED, PROVISIONING, STARTING or READY, null once stopped
 * or while its stopped workspace waits for a turn, and `phaseSince`, when it entered it), which the
 * agents menu's chip reads. Its harness and its branch in the wrapper show in the Agents page's rows
 * (`app-agent-row`).
 */
export const LIST_ALL_ACTIVE_AGENTS = [
  'agents[].agentId',
  'agents[].projectSlug',
  'agents[].repositoryProjectSlug',
  'agents[].workspaceRowId',
  'agents[].entityId',
  'agents[].entityTitle',
  'agents[].entityStatus',
  'agents[].entityBlocked',
  'agents[].state',
  'agents[].runState',
  'agents[].admin',
  'agents[].activity',
  'agents[].waitingSince',
  'agents[].waitingOn',
  'agents[].waitingOnSince',
  'agents[].lastActivityAt',
  'agents[].waits[].id',
  'agents[].waits[].label',
  'agents[].waits[].createdAt',
  'agents[].waits[].expiresAt',
  'agents[].waits[].brokenReason',
  'agents[].waits[].work',
  'agents[].waits[].subjectKind',
  'agents[].waits[].subjectRef',
  'agents[].waits[].subjectQualifiedId',
  'agents[].waits[].subjectProjectSlug',
  'agents[].waits[].targetStates',
  'agents[].waits[].subjectState',
  'agents[].waits[].subjectStateAt',
  'agents[].waits[].subjectExpectedBy',
  'agents[].attention.code',
  'agents[].attention.reason',
  'agents[].attention.since',
  'agents[].attention.waitId',
  'agents[].blockedAt',
  'agents[].deskAskedAt',
  'agents[].phase',
  'agents[].phaseSince',
  'agents[].harness',
  'agents[].wrapperBranch',
  'agents[].name',
  'agents[].displayName',
  'agents[].sessionName',
  'agents[].kind',
  'agents[].adhoc',
  'agents[].leader',
  'agents[].host',
] as const;

/**
 * `REFERABLE_AGENTS`: what a text names of an ACTIVE agent (`core/refs/ref-kinds.ts`, qits-5272): its
 * workspace (`ws-<workspaceRowId>`) and an ad-hoc one's name; the Assignee field's agents of other
 * projects too (qits-5428). The project is `projectSlug`, or that
 * of the work item (`entityId`), where the agent has one.
 */
export const LIST_REFERABLE_AGENTS = [
  'agents[].agentId',
  'agents[].name',
  'agents[].entityId',
  'agents[].projectSlug',
  'agents[].workspaceRowId',
] as const;

/** The ACTIVE agents, by what a text names of them. */
export type ReferableAgents = Consumed<ListAgentsResponses[200], typeof LIST_REFERABLE_AGENTS>;

/** One of the ACTIVE agents, with its waits and attention, cut to what the page reads. */
export type ListedAgent = NonNullable<
  Consumed<ListAgentsResponses[200], typeof LIST_ALL_ACTIVE_AGENTS>['agents']
>[number];

/** One open wait of an agent, cut to what the page reads. */
export type AgentWait = NonNullable<ListedAgent['waits']>[number];

/** What an agent needs a person for, cut to what the page reads. */
export type AgentAttention = NonNullable<ListedAgent['attention']>;

/** `WORKSPACE_CAPACITY`: how many more workspaces can start now (qits-5341, qits-5414). */
export const GET_WORKSPACE_CAPACITY = ['grantable'] as const;

/** The workspace capacity, cut to what the Assignee picker reads. */
export type WorkspaceCapacityView = Consumed<
  GetWorkspaceCapacityResponses[200],
  typeof GET_WORKSPACE_CAPACITY
>;

/**
 * `ARCHIVED_AGENTS` (`agents.operations.ts`, qits-6022): older (`REMOVED` and `OBSOLETE`) agents
 * across all projects (`listAgents?state=ARCHIVED`), newest-first, filterable by project, kind,
 * harness and search query, and paginated with `limit`/`offset` + `hasMore`.
 */
export const LIST_ARCHIVED_AGENTS = [
  'agents[].agentId',
  'agents[].projectSlug',
  'agents[].repositoryProjectSlug',
  'agents[].entityId',
  'agents[].entityTitle',
  'agents[].state',
  'agents[].kind',
  'agents[].harness',
  'agents[].name',
  'agents[].displayName',
  'agents[].sessionName',
  'agents[].wrapperBranch',
  'agents[].branches[].branch',
  'agents[].createdAt',
  'agents[].obsoleteAt',
  'agents[].removedAt',
  'agents[].lastActivityAt',
  'hasMore',
] as const;

/** A page of archived agents, cut to what the Agents Archive page reads. */
export type ArchivedAgentsResponse = Consumed<
  ListAgentsResponses[200],
  typeof LIST_ARCHIVED_AGENTS
>;

/** One archived agent row, cut to what the Agents Archive page reads. */
export type ArchivedAgent = NonNullable<ArchivedAgentsResponse['agents']>[number];
