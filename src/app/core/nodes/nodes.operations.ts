import { qitsOperation } from '@qits/angular';
import {
  acceptSuggestion,
  createJoinToken,
  deleteDirectConnection,
  dismissSuggestion,
  getNode,
  listDirectConnections,
  listNodePaths,
  listNodeResources,
  listNodes,
  listSuggestions,
  putAllowedPorts,
  putDirectConnection,
  putMemoryLimit,
  putPublicAddresses,
  removeNode,
  revokeJoinToken,
} from '../../api/nodes';
import {
  CREATE_JOIN_TOKEN,
  DECIDED_SUGGESTION,
  DEFINED_DIRECT,
  EDITED_NODE,
  LIST_DIRECT,
  LIST_NODE_NAMES,
  LIST_NODES,
  LIST_PATHS,
  LIST_RESOURCES,
  LIST_SUGGESTED,
  NODES_REFUSAL,
  READ_NODE,
} from './nodes.consumes';

/**
 * nodes-control's operations (epic qits-4986) the Nodes pages use (qits-5015);
 * `nodes.operations.pact.spec.ts` binds each with the same provider, operationId and `consumes`.
 *
 * Reading, direct connections and suggestions are open to qits:admin, qits:admin-agent,
 * qits:desk-admin, qits:desk and qits:agent; every other write to the first three only. This app
 * does not know the caller's roles, so a refused write says which it needs (`nodes-refusals.ts`).
 * Nodes are named by their target's name, which qits-system keeps unique.
 */

/** A write that is answered by its status alone. */
const STATUS_ONLY = [] as const;

/** Every target of qits-system, joined or not, by name (`GET /nodes/api/nodes`). */
export const NODE_LIST = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listNodes',
  method: 'GET',
  call: listNodes,
  consumes: LIST_NODES,
});

/** The names of the same targets, to know one in a text (`RefKinds`, qits-5272). */
export const NODE_NAMES = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listNodes',
  method: 'GET',
  call: listNodes,
  consumes: LIST_NODE_NAMES,
});

/** One node, by name (`GET /nodes/api/nodes/{node}`); 404 `unknown-node`. */
export const NODE_READ = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'getNode',
  method: 'GET',
  call: getNode,
  consumes: READ_NODE,
  errorConsumes: NODES_REFUSAL,
});

/** One node's paths, as its agent reported them. There is no call for all nodes at once. */
export const NODE_PATHS = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listNodePaths',
  method: 'GET',
  call: listNodePaths,
  consumes: LIST_PATHS,
});

/**
 * What every node's agent last measured of its machine, in `NODE_LIST`'s order (qits-5331). The agents
 * send it every 15 s and no event announces it: `NodeResourcesRead` polls.
 */
export const NODE_RESOURCES = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listNodeResources',
  method: 'GET',
  call: listNodeResources,
  consumes: LIST_RESOURCES,
});

/** The defined direct connections, oldest first. */
export const DIRECT_LIST = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listDirectConnections',
  method: 'GET',
  call: listDirectConnections,
  consumes: LIST_DIRECT,
});

/**
 * Defines that the first node calls the second directly, in the place of the pair's one before, in
 * either direction. 409 `address-not-reported` and `admin-only` for desks and agents.
 */
export const DIRECT_PUT = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'putDirectConnection',
  method: 'PUT',
  call: putDirectConnection,
  consumes: DEFINED_DIRECT,
  errorConsumes: NODES_REFUSAL,
});

/** Deletes a pair's direct connection (204); 404 `no-direct-connection`, 409 `admin-only`. */
export const DIRECT_DELETE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'deleteDirectConnection',
  method: 'DELETE',
  call: deleteDirectConnection,
  consumes: STATUS_ONLY,
  errorConsumes: NODES_REFUSAL,
});

/** The suggested direct connections, newest first, the decided ones too. */
export const SUGGESTION_LIST = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listSuggestions',
  method: 'GET',
  call: listSuggestions,
  consumes: LIST_SUGGESTED,
});

/** Accepts a suggestion, which defines the direct connection; 409 `suggestion-not-open`, 404. */
export const SUGGESTION_ACCEPT = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'acceptSuggestion',
  method: 'POST',
  call: acceptSuggestion,
  consumes: DEFINED_DIRECT,
  errorConsumes: NODES_REFUSAL,
});

/** Dismisses a suggestion; 409 `suggestion-not-open`, 404 `unknown-suggestion`. */
export const SUGGESTION_DISMISS = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'dismissSuggestion',
  method: 'POST',
  call: dismissSuggestion,
  consumes: DECIDED_SUGGESTION,
  errorConsumes: NODES_REFUSAL,
});

/** Replaces a node's public addresses, which make it a gateway; 400, 409 `too-many-gateways`. */
export const PUBLIC_ADDRESSES_PUT = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'putPublicAddresses',
  method: 'PUT',
  call: putPublicAddresses,
  consumes: EDITED_NODE,
  errorConsumes: NODES_REFUSAL,
});

/** Replaces the ports a node lets other nodes reach; 400 `invalid-request`. */
export const ALLOWED_PORTS_PUT = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'putAllowedPorts',
  method: 'PUT',
  call: putAllowedPorts,
  consumes: EDITED_NODE,
  errorConsumes: NODES_REFUSAL,
});

/** Sets the memory limit of a node's agent; 400 `invalid-request`. */
export const MEMORY_LIMIT_PUT = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'putMemoryLimit',
  method: 'PUT',
  call: putMemoryLimit,
  consumes: EDITED_NODE,
  errorConsumes: NODES_REFUSAL,
});

/** Takes a node off the network: its key, its address and its settings go at once. */
export const NODE_REMOVE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'removeNode',
  method: 'DELETE',
  call: removeNode,
  consumes: EDITED_NODE,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Makes a join token for a target (201), in the place of an unused one. The token is answered this
 * once. `outside` asks for a line that needs no way to the private network. 400, 404, 409
 * `outside-unavailable`, 503 `system-unavailable` (qits-system could not say whether the target exists).
 */
export const JOIN_TOKEN_CREATE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'createJoinToken',
  method: 'POST',
  call: createJoinToken,
  consumes: CREATE_JOIN_TOKEN,
  errorConsumes: NODES_REFUSAL,
});

/** Takes a node's unused join token back. */
export const JOIN_TOKEN_REVOKE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'revokeJoinToken',
  method: 'DELETE',
  call: revokeJoinToken,
  consumes: EDITED_NODE,
  errorConsumes: NODES_REFUSAL,
});
