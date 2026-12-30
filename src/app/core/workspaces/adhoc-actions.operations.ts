import { qitsOperation } from '@qits/angular';
import {
  cancelAdhocTransition,
  keepAdhocAgent,
  removeAdhocAgent,
  resolveAdhocRemoval,
  stopAdhocAgent,
  transitionAdhocAgent,
} from '../../api/workspaces';
import {
  CANCEL_ADHOC_TRANSITION,
  KEEP_ADHOC_AGENT,
  REMOVE_ADHOC_AGENT,
  RESOLVE_ADHOC_REMOVAL,
  STOP_ADHOC_AGENT,
  TRANSITION_ADHOC_AGENT,
} from './adhoc-actions.consumes';
import { REFUSAL } from './agent-actions.consumes';

/**
 * A leader's writes on their own ad-hoc agents (qits-5586), which have an API of their own:
 * qits-workspaces refuses the verbs of `agent-actions.operations.ts` for them. It takes these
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

/**
 * Remove, after the agent has resolved what it has that is not pushed (qits-5852): it is told what
 * was found, and qits-workspaces removes it once it is idle and nothing is left. With nothing left
 * it is removed at once. One that cannot be told is refused (409).
 */
export const ADHOC_RESOLVE = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'resolveAdhocRemoval',
  method: 'POST',
  call: resolveAdhocRemoval,
  consumes: RESOLVE_ADHOC_REMOVAL,
  errorConsumes: REFUSAL,
});

/** Calls that removal off: the agent stays. */
export const ADHOC_KEEP = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'keepAdhocAgent',
  method: 'DELETE',
  call: keepAdhocAgent,
  consumes: KEEP_ADHOC_AGENT,
  errorConsumes: REFUSAL,
});

/** Starts a harness transition or handover-only decommission of an ad-hoc agent (qits-5989). */
export const ADHOC_TRANSITION = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'transitionAdhocAgent',
  method: 'POST',
  call: transitionAdhocAgent,
  consumes: TRANSITION_ADHOC_AGENT,
  errorConsumes: REFUSAL,
});

/** Cancels an in-progress ad-hoc agent transition while it is still handing over (qits-5989). */
export const ADHOC_CANCEL_TRANSITION = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'cancelAdhocTransition',
  method: 'DELETE',
  call: cancelAdhocTransition,
  consumes: CANCEL_ADHOC_TRANSITION,
  errorConsumes: REFUSAL,
});
