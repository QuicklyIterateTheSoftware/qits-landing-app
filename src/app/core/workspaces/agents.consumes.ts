import type {
  GetAgentActiveProcessResponses,
  GetAgentResponses,
  GetWorkspaceActiveProcessResponses,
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
]);

/**
 * `LIST_WRAPPER_SLOTS` (`agents.operations.ts`), the Agents page's Workspaces: the wrapper's slots
 * (`listWorkspaces`, ACTIVE only), each with its label, container state and placement.
 *
 * No longer reads `workspace.runner` (epic qits-1481, ahead of qits-workspaces-service dropping
 * it): the page no longer names which runner a slot is on.
 */
export const LIST_PROJECT_SLOTS = [
  'entries[].workspace.id',
  'entries[].workspace.workspaceId',
  'entries[].workspace.runtimeStatus',
  'entries[].workspace.placement',
  'entries[].workspace.queuedAt',
  'entries[].workspace.home',
  'entries[].workspace.node',
  'entries[].workspace.admin',
  'entries[].workspace.adhoc',
  'entries[].workspace.leader',
  'entries[].workspace.host',
] as const;

/** One slot of the project's list, cut to what the page reads. */
export type ProjectSlot = NonNullable<
  NonNullable<
    Consumed<ListWorkspacesResponses[200], typeof LIST_PROJECT_SLOTS>['entries']
  >[number]['workspace']
>;

/**
 * `LIST_WRAPPER_AGENTS` (`agents.operations.ts`), the Agents page: every agent (`listAgents`,
 * unfiltered, newest first), of which the page keeps those not removed that a
 * listed slot hosts (`workspaceRowId`) or that work on an item of the project (`entityId`), to count those each slot hosts (`workspaceRowId`) and
 * to follow their lifecycle events (`agentId`). Each with its item, its slot, its run state and
 * what it waits on (qits-1229).
 */
export const LIST_PROJECT_AGENTS = [
  'agents[].agentId',
  'agents[].workspaceRowId',
  'agents[].entityId',
  'agents[].entityTitle',
  'agents[].entityStatus',
  'agents[].state',
  'agents[].runState',
  'agents[].admin',
  'agents[].activity',
  'agents[].waitingOn',
  'agents[].waitingOnSince',
] as const;

/** One agent of the project's list, cut to what the page reads. */
export type ProjectAgent = NonNullable<
  Consumed<ListAgentsResponses[200], typeof LIST_PROJECT_AGENTS>['agents']
>[number];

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
  'agents[].adhoc',
  'agents[].leader',
  'agents[].host',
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
 * open waits and its attention come from the project's list (`PROJECT_AGENTS`), which the recorded
 * `getAgent` does not carry.
 */
export const GET_AGENT = [
  'agentId',
  'workspaceRowId',
  'entityId',
  'entityTitle',
  'entityStatus',
  'entityBlocked',
  'state',
  'runState',
  'admin',
  'harness',
  'activity',
  'waitingOn',
  'waitingOnSince',
  'wrapperBranch',
  'phase',
  'name',
  'kind',
  'adhoc',
  'leader',
  'host',
  'agentConfigurationError',
] as const;

/** One agent, cut to what the page reads. */
export type AgentDetail = Consumed<GetAgentResponses[200], typeof GET_AGENT>;

/**
 * `NAMED_AGENT`: what a name of an agent shows and links (`core/workspaces/agent-names.ts`,
 * qits-5274): its own name, or the work item it works on, and the project its page is in.
 */
export const GET_NAMED_AGENT = [
  'name',
  'entityId',
  'projectSlug',
  'repositoryProjectSlug',
] as const;

/** One agent, by what names it. */
export type NamedAgent = Consumed<GetAgentResponses[200], typeof GET_NAMED_AGENT>;

/**
 * `LIST_PROJECT_ACTIVE_AGENTS` (`agents.operations.ts`: the Agents page, and `ProjectActiveAgents`
 * for the agents menu and the agent page), the project's agents with what each waits on and what it
 * needs a person for (epic qits-1681): `listAgents?projectId=&state=ACTIVE`, every ACTIVE agent
 * whose repository is one of the project's. Each with its item (and the item's status and block),
 * its slot, how it runs, its activity, its open waits with their subjects, and its attention; and
 * its start-up phase (qits-2007: `phase` QUEUED, PROVISIONING, STARTING or READY, null once stopped
 * or while its stopped workspace waits for a turn, and `phaseSince`, when it entered it), which the agents menu's chip reads. Its
 * harness and its branch in the wrapper, which the Agents page's rows show (`app-agent-row`): read
 * since qits-2143, when the row's input took this type; until then the rows showed them from the
 * answer without the pact binding them.
 *
 * A list of its own, beside `LIST_PROJECT_AGENTS`, until the pinned
 * `@qits/workspaces-golden-masters` holds state `a project with agents needing attention`: the pact
 * binds every field listed here, and the older states lack `waits`, `attention`, `blockedAt` and
 * `deskAskedAt`.
 */
export const PROJECT_AGENTS = [
  'agents[].agentId',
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

/** One of the project's ACTIVE agents, with its waits and attention, cut to what the page reads. */
export type ProjectStatusAgent = NonNullable<
  Consumed<ListAgentsResponses[200], typeof PROJECT_AGENTS>['agents']
>[number];

/** One open wait of a project's agent, cut to what the page reads. */
export type AgentWait = NonNullable<ProjectStatusAgent['waits']>[number];

/** What a project's agent needs a person for, cut to what the page reads. */
export type AgentAttention = NonNullable<ProjectStatusAgent['attention']>;
