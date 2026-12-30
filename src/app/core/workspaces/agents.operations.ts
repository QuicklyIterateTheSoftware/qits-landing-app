import { qitsOperation } from '@qits/angular';
import {
  getAgent,
  getAgentActiveProcess,
  getWorkspace,
  getWorkspaceActiveProcess,
  getWorkspaceCapacity,
  listAgents,
  listWorkspaceAgents,
  listWorkspaces,
} from '../../api/workspaces';
import {
  GET_ACTIVE_PROCESS,
  GET_AGENT,
  GET_AGENT_ACTIVE_PROCESS,
  GET_NAMED_AGENT,
  GET_SLOT,
  GET_WORKSPACE_CAPACITY,
  LIST_ACTIVE_SLOTS,
  LIST_ALL_ACTIVE_AGENTS,
  LIST_ARCHIVED_AGENTS,
  LIST_ITEM_AGENTS,
  LIST_REFERABLE_AGENTS,
  LIST_SLOT_AGENTS,
} from './agents.consumes';

/**
 * qits-workspaces' reads behind the workspace pages, each declared once as an operation a page
 * reads through `qitsResource` (qits-2145) instead of through the former `AgentsStore`: the
 * Agents page (`agents.page.ts`, qits-2143), and since qits-2146 an agent's page
 * and its tabs, a slot's page and a work item's old agent address. Each carries its provider and
 * operationId, which the pages' data marks (qits-2141) name as the source of what they show, and
 * its `consumes` from `agents.consumes.ts`; `agents.operations.pact.spec.ts` binds each with the
 * same three.
 */

/** The ACTIVE slots of all projects (`listWorkspaces`), the Agents page's Workspaces heading. */
export const ACTIVE_SLOTS = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'listWorkspaces',
  method: 'GET',
  call: listWorkspaces,
  consumes: LIST_ACTIVE_SLOTS,
});

/**
 * The ACTIVE agents of all projects with their waits and attention (`listAgents?state=ACTIVE`), as
 * `ActiveAgents` reads them for the whole app. Always with the state: without it the answer holds
 * every agent there ever was.
 */
export const ACTIVE_AGENTS = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'listAgents',
  method: 'GET',
  call: listAgents,
  consumes: LIST_ALL_ACTIVE_AGENTS,
});

/**
 * Every project's ACTIVE agents (`listAgents?state=ACTIVE`), as far as a text names one or its
 * workspace (`RefKinds`, qits-5272), and as the Assignee field offers the other projects' agents
 * (`app-assignee-picker`, qits-5428).
 */
export const REFERABLE_AGENTS = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'listAgents',
  method: 'GET',
  call: listAgents,
  consumes: LIST_REFERABLE_AGENTS,
});

/**
 * One agent, by its id, in any state (`getAgent`): an agent's page (`agent.layout.ts`) and the run
 * state and slot its tabs follow (`OPEN_AGENT`). A 404 is an agent the service does not know.
 */
export const AGENT_DETAIL = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'getAgent',
  method: 'GET',
  call: getAgent,
  consumes: GET_AGENT,
});

/**
 * One agent by its id, as far as its name shows (`AgentNames`, qits-5274): in any state, a removed
 * one too.
 */
export const NAMED_AGENT = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'getAgent',
  method: 'GET',
  call: getAgent,
  consumes: GET_NAMED_AGENT,
});

/**
 * The start bringing the container of the agent's slot up, asked of the agent
 * (`getAgentActiveProcess`, epic qits-1667): the agent page's starting log, while one is live.
 */
export const AGENT_START = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'getAgentActiveProcess',
  method: 'GET',
  call: getAgentActiveProcess,
  consumes: GET_AGENT_ACTIVE_PROCESS,
});

/** One slot (`getWorkspace`): a slot's page and its status strip. A 404 is a slot that resolved. */
export const SLOT_DETAIL = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'getWorkspace',
  method: 'GET',
  call: getWorkspace,
  consumes: GET_SLOT,
});

/** The start bringing a slot's container up, if one is live (`getWorkspaceActiveProcess`). */
export const SLOT_START = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'getWorkspaceActiveProcess',
  method: 'GET',
  call: getWorkspaceActiveProcess,
  consumes: GET_ACTIVE_PROCESS,
});

/** The agents a slot hosts (`listWorkspaceAgents`, epic qits-1667): a slot's page lists them. */
export const SLOT_AGENTS = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'listWorkspaceAgents',
  method: 'GET',
  call: listWorkspaceAgents,
  consumes: LIST_SLOT_AGENTS,
});

/**
 * A work item's ACTIVE agent (`listAgents?workId=&state=ACTIVE`, by the item's qualified id): where the item's
 * old agent address (`work-agent.layout.ts`) leads.
 */
export const ITEM_AGENTS = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'listAgents',
  method: 'GET',
  call: listAgents,
  consumes: LIST_ITEM_AGENTS,
});

/**
 * How many more workspaces can start now (`getWorkspaceCapacity`, qits-5341, qits-5414):
 * `grantable` is the room for a new worker in the Assignee picker.
 */
export const WORKSPACE_CAPACITY = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'getWorkspaceCapacity',
  method: 'GET',
  call: getWorkspaceCapacity,
  consumes: GET_WORKSPACE_CAPACITY,
});

/**
 * Older (`REMOVED` and `OBSOLETE`) agents of all projects (`listAgents?state=ARCHIVED`,
 * qits-6022), newest-first, filterable and paginated for the Agents Archive page.
 */
export const ARCHIVED_AGENTS = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'listAgents',
  method: 'GET',
  call: listAgents,
  consumes: LIST_ARCHIVED_AGENTS,
});
