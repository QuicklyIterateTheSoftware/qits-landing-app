import { qitsOperation } from '@qits/angular';
import { removeAdhocAgent, stopAdhocAgent } from '../../api/workspaces';
import { REMOVE_ADHOC_AGENT, STOP_ADHOC_AGENT } from './adhoc-actions.consumes';
import { REFUSAL } from './agent-actions.consumes';

/**
 * A leader's writes on their own ad-hoc agents (qits-5586), which have an API of their own:
 * qits-workspaces refuses the verbs of `agent-actions.operations.ts` for them. It takes these two
 * from the leader's browser session; creating, starting and updating one needs the leader's machine,
 * so the `qits` CLI alone does it. `adhoc-actions.operations.pact.spec.ts` binds each.
 */

/** Stop: the agent becomes STOPPED; the container stops with its last running agent. */
export const ADHOC_STOP = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'stopAdhocAgent',
  method: 'POST',
  call: stopAdhocAgent,
  consumes: STOP_ADHOC_AGENT,
  errorConsumes: REFUSAL,
});

/**
 * Remove: the agent and its worktree, and the workspace with its last agent. Without `force` it is
 * refused (409) while work would be lost, the agent is busy, or its daemon cannot be asked.
 */
export const ADHOC_REMOVE = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'removeAdhocAgent',
  method: 'DELETE',
  call: removeAdhocAgent,
  consumes: REMOVE_ADHOC_AGENT,
  errorConsumes: REFUSAL,
});
