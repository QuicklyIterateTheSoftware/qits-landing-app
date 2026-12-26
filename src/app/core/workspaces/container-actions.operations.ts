import { qitsOperation } from '@qits/angular';
import {
  deleteWorkspaceContainer,
  ensureWorkspaceContainer,
  recreateWorkspaceContainer,
  stopWorkspaceContainer,
} from '../../api/workspaces';
import { REFUSAL, REFUSAL_MESSAGE } from './agent-actions.consumes';
import {
  DELETE_CONTAINER,
  ENSURE_CONTAINER,
  RECREATE_CONTAINER,
  STOP_CONTAINER,
} from './container-actions.consumes';

/**
 * A slot's container verbs on qits-workspaces (epic qits-1230), on the workspace page only (epic
 * qits-1667), declared as operations (qits-2145) that `app-container-actions` writes through
 * `qitsMutation` in place of the former `ContainerActionsStore` (qits-2146):
 * `…/workspaces/{id}/ensure-container|stop-container|recreate-container`. A slot whose lease
 * qits-system cannot be asked about is refused (409 `TARGET_UNAVAILABLE`); a recreate needs a
 * working tree the service can prove clean (400 otherwise). A stop and a recreate name the agents
 * they affected (`affectedAgentIds`). `container-actions.operations.pact.spec.ts` binds each.
 *
 * A workspace placed through nodes-control (qits-5341) has no slot to wait for: a start no node has
 * the memory for is refused at once (409 `NO_SPACE_AVAILABLE`, nothing queued), and deleting its
 * container (`…/delete-container`) gives its placement up, which loses its `/workspace`.
 */

/** Start: the start the call made (or joined). */
export const CONTAINER_ENSURE = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'ensureWorkspaceContainer',
  method: 'POST',
  call: ensureWorkspaceContainer,
  consumes: ENSURE_CONTAINER,
  errorConsumes: REFUSAL,
});

/** Stop: the slot, its container now stopped, and the agents the stop affected. */
export const CONTAINER_STOP = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'stopWorkspaceContainer',
  method: 'POST',
  call: stopWorkspaceContainer,
  consumes: STOP_CONTAINER,
  errorConsumes: REFUSAL,
});

/**
 * Delete the container: on a workspace placed through nodes-control, give its placement up; its next
 * start gets a new placement with an empty `/workspace` (qits-5341, which has no route of its own).
 */
export const CONTAINER_DELETE = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'deleteWorkspaceContainer',
  method: 'POST',
  call: deleteWorkspaceContainer,
  consumes: DELETE_CONTAINER,
  errorConsumes: REFUSAL,
});

/** Recreate: the new container's start, and the agents it affected; a refusal names no code. */
export const CONTAINER_RECREATE = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'recreateWorkspaceContainer',
  method: 'POST',
  call: recreateWorkspaceContainer,
  consumes: RECREATE_CONTAINER,
  errorConsumes: REFUSAL_MESSAGE,
});
