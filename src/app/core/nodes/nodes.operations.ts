import { qitsOperation } from '@qits/angular';
import {
  acceptSuggestion,
  addMaintenanceSchedule,
  closeTerminal,
  createDevice,
  createJoinToken,
  createNodeSwarm,
  createPublicEndpoint,
  deleteAllotment,
  deleteDirectConnection,
  deleteMirrorReset,
  deleteNode,
  deleteUsableMemory,
  dismissSuggestion,
  endMaintenanceOccurrence,
  endNodeMaintenance,
  getBackup,
  getContainer,
  getDeviceConnection,
  getDeviceEntrance,
  getNode,
  getNodeCleanup,
  getNodeMaintenance,
  getNodeMirror,
  getService,
  getServiceLogs,
  getTerminal,
  giveUpContainer,
  listAllotments,
  listContainers,
  listDevices,
  listDirectConnections,
  listMirrors,
  listNodeConfigs,
  listNodeImages,
  listNodePaths,
  listNodeResources,
  listNodeSecrets,
  listNodes,
  listNodeVolumes,
  listOrphans,
  listServiceResults,
  listServices,
  listSubnets,
  listSuggestions,
  listSwarms,
  openTerminal,
  putAllotment,
  putAllotmentsState,
  putAllowedPorts,
  putDirectConnection,
  putMemoryLimit,
  putNodeBackupStore,
  putNodeMaintenance,
  putNodeMirror,
  putNodeRestoreTest,
  putPublicAddresses,
  putSwarmSubnet,
  putUsableMemory,
  removeDevice,
  removeMaintenanceSchedule,
  removeNode,
  removeOrphan,
  resetNodeMirror,
  revokeJoinToken,
  startContainer,
  stopContainer,
} from '../../api/nodes';
import {
  ACTED_CONTAINER,
  CREATE_JOIN_TOKEN,
  CREATE_PUBLIC_ENDPOINT,
  CREATED_DEVICE,
  DECIDED_SUGGESTION,
  DEFINED_DIRECT,
  DELETE_MIRROR_RESET as CANCELLED_MIRROR_RESET,
  EDITED_NODE,
  ENDED_MAINTENANCE,
  ENDED_OCCURRENCE,
  LIST_ALLOTMENTS,
  LIST_CONTAINERS,
  LIST_DEVICES,
  LIST_DIRECT,
  LIST_MIRRORS,
  LIST_NODE_CONFIGS,
  LIST_NODE_IMAGES,
  LIST_NODE_NAMES,
  LIST_NODE_SECRETS,
  LIST_NODE_SWARM_ROLES,
  LIST_NODE_VOLUMES,
  LIST_NODES,
  LIST_ORPHANS,
  LIST_PATHS,
  LIST_RESOURCES,
  LIST_SERVICE_NAMES,
  LIST_SERVICE_RESULTS,
  LIST_SERVICE_STATES,
  LIST_SERVICES,
  LIST_SUBNETS,
  LIST_SUGGESTED,
  LIST_SWARM_STATES,
  LIST_SWARMS,
  NODES_REFUSAL,
  OPENED_NODE_TERMINAL,
  PUT_NODE_MIRROR,
  READ_BACKUP,
  READ_CONTAINER,
  READ_DEVICE_CONNECTION,
  READ_DEVICE_ENTRANCE,
  READ_NODE,
  READ_NODE_CLEANUP,
  READ_NODE_MAINTENANCE,
  READ_NODE_MIRROR,
  READ_NODE_TERMINAL,
  READ_SERVICE,
  READ_SERVICE_LOGS,
  REMOVED_DEVICE,
  REMOVED_ORPHAN,
  REQUESTED_SWITCH,
  RESET_NODE_MIRROR,
  SET_ALLOTMENT,
  SET_SUBNET,
  SWITCH_REFUSAL,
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

/** What each of the same targets' Docker is in a swarm (qits-5769), for the Services page. */
export const NODE_SWARM_ROLES = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listNodes',
  method: 'GET',
  call: listNodes,
  consumes: LIST_NODE_SWARM_ROLES,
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

/** Sets how much memory of a node containers may use (nodes-64); 400 `invalid-request`. */
export const USABLE_MEMORY_PUT = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'putUsableMemory',
  method: 'PUT',
  call: putUsableMemory,
  consumes: EDITED_NODE,
  errorConsumes: NODES_REFUSAL,
});

/** Takes that setting back: containers may use what the machine has less 2 GiB. */
export const USABLE_MEMORY_DELETE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'deleteUsableMemory',
  method: 'DELETE',
  call: deleteUsableMemory,
  consumes: EDITED_NODE,
  errorConsumes: NODES_REFUSAL,
});

/**
 * What each service may use of a node's memory, and uses (nodes-65, contract §14.11): the services
 * with an allotment there, and those with containers. No event announces that a container takes or
 * frees memory.
 */
export const ALLOTMENT_LIST = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listAllotments',
  method: 'GET',
  call: listAllotments,
  consumes: LIST_ALLOTMENTS,
  errorConsumes: NODES_REFUSAL,
});

/** Sets a service's percentage of a node's usable memory (nodes-65); 400 `invalid-request`. */
export const ALLOTMENT_PUT = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'putAllotment',
  method: 'PUT',
  call: putAllotment,
  consumes: SET_ALLOTMENT,
  errorConsumes: NODES_REFUSAL,
});

/** Takes it back: the service gets no new container there. */
export const ALLOTMENT_DELETE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'deleteAllotment',
  method: 'DELETE',
  call: deleteAllotment,
  consumes: STATUS_ONLY,
  errorConsumes: NODES_REFUSAL,
});

/** Switches the allotments of a node on or off (nodes-65): off, they are only shown. */
export const ALLOTMENTS_SWITCH = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'putAllotmentsState',
  method: 'PUT',
  call: putAllotmentsState,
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
 * Deletes a node's entry from the list, with its settings (`DELETE /nodes/api/nodes/{node}/entry`,
 * contract §25, qits-6013). For a machine that has never joined it succeeds without `leaveBehind`;
 * 404 `unknown-node`, 409 when something still runs or sits there, 403 without an admin role.
 */
export const NODE_DELETE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'deleteNode',
  method: 'DELETE',
  call: deleteNode,
  consumes: STATUS_ONLY,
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

/**
 * Creates a public-endpoint node (201, qits-5995) without WireGuard, Docker or node agent, and
 * returns its one-time install command (or SSH fallback when `outside` is false). Refusals: 400
 * `invalid-request`, 403, 409 `name-taken` / `too-many-gateways` / `outside-unavailable`, 503
 * `unavailable`.
 */
export const PUBLIC_ENDPOINT_CREATE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'createPublicEndpoint',
  method: 'POST',
  call: createPublicEndpoint,
  consumes: CREATE_PUBLIC_ENDPOINT,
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

/**
 * The containers consumers requested on one node (`GET /nodes/api/containers?node=`, qits-5341),
 * without inspect documents; 404 `unknown-node`. nodes-control announces no change of a container
 * (contract §14): the node's page reads them again on Refresh and after each of its own writes.
 */
export const CONTAINER_LIST = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listContainers',
  method: 'GET',
  call: listContainers,
  consumes: LIST_CONTAINERS,
  errorConsumes: NODES_REFUSAL,
});

/** One container, with Docker's inspect document (`GET /nodes/api/containers/{container}`); 404. */
export const CONTAINER_READ = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'getContainer',
  method: 'GET',
  call: getContainer,
  consumes: READ_CONTAINER,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Starts a container again; after `exited`, `failed` or `gone` a new generation with the same volumes.
 * 409 `no-space` (no fit node has the memory: nothing is queued), `node-unfit`, `ended` (given up),
 * `secrets-lost`; 404 `unknown-container`.
 */
export const CONTAINER_START = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'startContainer',
  method: 'POST',
  call: startContainer,
  consumes: ACTED_CONTAINER,
  errorConsumes: NODES_REFUSAL,
});

/** Stops a container; it stays, for its logs, also while its node is away. 409 `ended`, 404. */
export const CONTAINER_STOP = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'stopContainer',
  method: 'POST',
  call: stopContainer,
  consumes: ACTED_CONTAINER,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Gives a container up for good (`DELETE`): 202 `ending` until its node has removed it, 204 when its
 * node had not heard of it. Its volumes stay as orphans for a week. 404 `unknown-container`.
 */
export const CONTAINER_GIVE_UP = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'giveUpContainer',
  method: 'DELETE',
  call: giveUpContainer,
  consumes: STATUS_ONLY,
  errorConsumes: NODES_REFUSAL,
});

/**
 * What a node's agent removed in the last 30 days, or could not remove, newest first
 * (`GET /nodes/api/nodes/{node}/cleanup`, qits-5497, contract §20.4), whole: it has no limit. No event
 * announces a clean-up. 404 `unknown-node`.
 */
export const NODE_CLEANUP = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'getNodeCleanup',
  method: 'GET',
  call: getNodeCleanup,
  consumes: READ_NODE_CLEANUP,
  errorConsumes: NODES_REFUSAL,
});

/**
 * The maintenance windows of a node (`GET /nodes/api/nodes/{node}/maintenance`, qits-5349, contract
 * §14.13). nodes-control's live stream tells of a window that is set, removed, starts or
 * ends. 404 `unknown-node`.
 */
export const NODE_MAINTENANCE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'getNodeMaintenance',
  method: 'GET',
  call: getNodeMaintenance,
  consumes: READ_NODE_MAINTENANCE,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Sets the window by hand, all of it in the place of the one before
 * (`PUT /nodes/api/nodes/{node}/maintenance`). Without `startsAt` it starts now, or keeps its start
 * when it holds. 400 `invalid-request`.
 */
export const NODE_MAINTENANCE_PUT = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'putNodeMaintenance',
  method: 'PUT',
  call: putNodeMaintenance,
  consumes: STATUS_ONLY,
  errorConsumes: NODES_REFUSAL,
});

/** Ends the window by hand, also before it has started. A recurring one that holds goes on. */
export const NODE_MAINTENANCE_END = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'endNodeMaintenance',
  method: 'DELETE',
  call: endNodeMaintenance,
  consumes: ENDED_MAINTENANCE,
  errorConsumes: NODES_REFUSAL,
});

/** Adds a recurring window (`POST …/maintenance/schedules`), up to 32 for a node. */
export const MAINTENANCE_SCHEDULE_ADD = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'addMaintenanceSchedule',
  method: 'POST',
  call: addMaintenanceSchedule,
  consumes: STATUS_ONLY,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Ends a recurring window that holds for this time only (`DELETE …/schedules/{schedule}/occurrence`,
 * qits-5915). `startedAt` says which occurrence is meant, so the next one is never ended in its place. The
 * same call again changes nothing. 409 `other-occurrence` or `not-holding`, 404 `unknown-schedule`.
 */
export const MAINTENANCE_OCCURRENCE_END = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'endMaintenanceOccurrence',
  method: 'DELETE',
  call: endMaintenanceOccurrence,
  consumes: ENDED_OCCURRENCE,
  errorConsumes: NODES_REFUSAL,
});

/** Removes a recurring window, which ends when it holds. 404 `unknown-schedule`. */
export const MAINTENANCE_SCHEDULE_REMOVE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'removeMaintenanceSchedule',
  method: 'DELETE',
  call: removeMaintenanceSchedule,
  consumes: STATUS_ONLY,
  errorConsumes: NODES_REFUSAL,
});

/**
 * The containers, volumes and swarm services of every node that nobody has a placement for
 * (`GET /nodes/api/orphans`).
 */
export const ORPHAN_LIST = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listOrphans',
  method: 'GET',
  call: listOrphans,
  consumes: LIST_ORPHANS,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Removes an orphan now, for ever, with everything in it (`DELETE /nodes/api/orphans/{node}/{kind}/{id}`):
 * 202, `removing` until its node has done so. The volumes and networks of a service stay. 404
 * `unknown-node`, `unknown-orphan`.
 */
export const ORPHAN_REMOVE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'removeOrphan',
  method: 'DELETE',
  call: removeOrphan,
  consumes: REMOVED_ORPHAN,
  errorConsumes: NODES_REFUSAL,
});

/**
 * The Docker swarms of the nodes (`GET /nodes/api/swarms`, qits-5769, contract §16), each with its
 * machines and the services that nobody has taken over. No event announces a service: the pages poll
 * (`pollServices`).
 */
export const SWARM_LIST = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listSwarms',
  method: 'GET',
  call: listSwarms,
  consumes: LIST_SWARMS,
  errorConsumes: NODES_REFUSAL,
});

/**
 * The same swarms, for who manages each and whether it is away (qits-5769).
 */
export const SWARM_STATES = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listSwarms',
  method: 'GET',
  call: listSwarms,
  consumes: LIST_SWARM_STATES,
  errorConsumes: NODES_REFUSAL,
});

/**
 * The swarm services that nodes-control runs, of every swarm and consumer (`GET /nodes/api/services`,
 * qits-5769), without their tasks and inspect documents.
 */
export const SERVICE_LIST = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listServices',
  method: 'GET',
  call: listServices,
  consumes: LIST_SERVICES,
  errorConsumes: NODES_REFUSAL,
});

/**
 * The same services, to find one by its name (qits-5769). It asks for those of every consumer and the
 * caller picks (`serviceIds`): nodes-control records no answer for a consumer alone.
 */
export const SERVICE_NAMES = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listServices',
  method: 'GET',
  call: listServices,
  consumes: LIST_SERVICE_NAMES,
  errorConsumes: NODES_REFUSAL,
});

/** The same services with how each is (qits-5959), for the components' tiles (`ComponentFacts`). */
export const SERVICE_STATES = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listServices',
  method: 'GET',
  call: listServices,
  consumes: LIST_SERVICE_STATES,
  errorConsumes: NODES_REFUSAL,
});

/**
 * One service, with its tasks, its last result and Docker's inspect document
 * (`GET /nodes/api/services/{service}`, qits-5769); 404 `unknown-service`.
 */
export const SERVICE_READ = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'getService',
  method: 'GET',
  call: getService,
  consumes: READ_SERVICE,
  errorConsumes: NODES_REFUSAL,
});

/**
 * What became of the last 20 changes of a service, the newest first, with the failed tasks and the end
 * of their logs (`GET /nodes/api/services/{service}/results`, qits-5769); 404 `unknown-service`.
 */
export const SERVICE_RESULTS = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listServiceResults',
  method: 'GET',
  call: listServiceResults,
  consumes: LIST_SERVICE_RESULTS,
  errorConsumes: NODES_REFUSAL,
});

/**
 * The end of the log of a running swarm service, from each active task or one `?task=`
 * (`GET /nodes/api/services/{service}/logs`, nodes-76). Asks the acting manager and may take up to
 * 20 s; 400 `invalid-request`, 403, 404 `unknown-service`, 409 `ended` / `agent-too-old`, 503
 * `node-away`, 504 `no-answer`.
 */
export const SERVICE_LOGS = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'getServiceLogs',
  method: 'GET',
  call: getServiceLogs,
  consumes: READ_SERVICE_LOGS,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Every node's subnets, the conflicts between them and a free subnet for the next swarm
 * (`GET /nodes/api/subnets`, qits-5336); 403 without a role.
 */
export const SUBNET_LIST = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listSubnets',
  method: 'GET',
  call: listSubnets,
  consumes: LIST_SUBNETS,
});

/**
 * Sets the subnet a swarm of a node is to have (`PUT /nodes/api/nodes/{node}/swarm-subnet`,
 * qits-5336). One that conflicts is stored too, and the answer names the conflicts. 400
 * `invalid-request`, 403, 404 `unknown-node`, 409 `in-swarm` (Docker cannot change its range) and
 * `switch-running`.
 */
export const SWARM_SUBNET_PUT = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'putSwarmSubnet',
  method: 'PUT',
  call: putSwarmSubnet,
  consumes: SET_SUBNET,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Switches a node to a swarm of its own, with the subnet set for it
 * (`POST /nodes/api/nodes/{node}/swarm`, qits-5336): 202, requested. 403, 404 `unknown-node`, 409
 * `platform-host`, `in-swarm`, `switch-running`, `no-subnet`, `no-docker`, `subnets-unknown` and
 * `subnet-conflict` (with `conflicts`), 503 `node-away`.
 */
export const NODE_SWARM_CREATE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'createNodeSwarm',
  method: 'POST',
  call: createNodeSwarm,
  consumes: REQUESTED_SWITCH,
  errorConsumes: SWITCH_REFUSAL,
});

/**
 * The devices of the new network (`GET /nodes/api/devices`, qits-5348), for the Network access page:
 * an admin's answer has everybody's, a person's their own; `?removed=true` has the removed ones too.
 * 403 `people-only` for an agent without an admin's role.
 */
export const DEVICE_LIST = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listDevices',
  method: 'GET',
  call: listDevices,
  consumes: LIST_DEVICES,
  errorConsumes: NODES_REFUSAL,
});

/**
 * The entrance for devices (`GET /nodes/api/device-entrance`, qits-5348). While it is off, `node` is
 * null, and no device can connect to the new network.
 */
export const DEVICE_ENTRANCE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'getDeviceEntrance',
  method: 'GET',
  call: getDeviceEntrance,
  consumes: READ_DEVICE_ENTRANCE,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Adds a device of the visitor's own (`POST /nodes/api/devices`, qits-5348): its name and public key.
 * 400 `invalid-request`; 409 `name-taken`, `key-in-use`, `key-removed`, `too-many-devices` and
 * `owner-deleted`; 429 `too-many-additions`; 503 `network-full`; each in the service's own words.
 */
export const DEVICE_CREATE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'createDevice',
  method: 'POST',
  call: createDevice,
  consumes: CREATED_DEVICE,
  errorConsumes: NODES_REFUSAL,
});

/**
 * A device's WireGuard config (`GET /nodes/api/devices/{device}/connection`, qits-5348), a read on a
 * press. 404 `unknown-device`, 409 `no-entrance` and `device-removed`.
 */
export const DEVICE_CONNECTION = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'getDeviceConnection',
  method: 'GET',
  call: getDeviceConnection,
  consumes: READ_DEVICE_CONNECTION,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Removes a device from the new network for good (`DELETE /nodes/api/devices/{device}`, qits-5348);
 * may be repeated. 404 `unknown-device`.
 */
export const DEVICE_REMOVE = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'removeDevice',
  method: 'DELETE',
  call: removeDevice,
  consumes: REMOVED_DEVICE,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Every node's mirror (`GET /nodes/api/mirrors`, qits-5792, contract §23): who runs it and whether
 * it serves. 403 without a read role.
 */
export const MIRROR_LIST = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listMirrors',
  method: 'GET',
  call: listMirrors,
  consumes: LIST_MIRRORS,
  errorConsumes: NODES_REFUSAL,
});

/**
 * One node's mirror (`GET /nodes/api/nodes/{node}/mirror`, qits-5792, contract §23). 404
 * `unknown-node`, 403 without a read role.
 */
export const NODE_MIRROR_READ = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'getNodeMirror',
  method: 'GET',
  call: getNodeMirror,
  consumes: READ_NODE_MIRROR,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Switches who runs a node's mirror (`PUT /nodes/api/nodes/{node}/mirror`, qits-5792, contract
 * §23). 400 `invalid-request`, 403 without an admin role, 404 `unknown-node`, 409 `no-mirror`.
 */
export const NODE_MIRROR_PUT = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'putNodeMirror',
  method: 'PUT',
  call: putNodeMirror,
  consumes: PUT_NODE_MIRROR,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Queues a reset of one part of a node's mirror (`POST /nodes/api/nodes/{node}/mirror/resets`,
 * qits-5792, contract §23.3). 400 `invalid-request`, 403 without an admin role, 404
 * `unknown-node`, 409 `not-managed`.
 */
export const NODE_MIRROR_RESET = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'resetNodeMirror',
  method: 'POST',
  call: resetNodeMirror,
  consumes: RESET_NODE_MIRROR,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Cancels a waiting or failed reset of one part of a node's mirror
 * (`DELETE /nodes/api/nodes/{node}/mirror/resets/{part}`, qits-5792, contract §23.3). 400
 * `invalid-request`, 403 without an admin role, 404 `unknown-node`, 409 `no-mirror`.
 */
export const DELETE_MIRROR_RESET = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'deleteMirrorReset',
  method: 'DELETE',
  call: deleteMirrorReset,
  consumes: CANCELLED_MIRROR_RESET,
  errorConsumes: NODES_REFUSAL,
});

/**
 * The platform-only images on a node (`GET /nodes/api/nodes/{node}/images`, qits-5352, nodes-20).
 */
export const NODE_IMAGES = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listNodeImages',
  method: 'GET',
  call: listNodeImages,
  consumes: LIST_NODE_IMAGES,
  errorConsumes: NODES_REFUSAL,
});

/**
 * The platform-only volumes on a node (`GET /nodes/api/nodes/{node}/volumes`, qits-5352, nodes-20).
 */
export const NODE_VOLUMES = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listNodeVolumes',
  method: 'GET',
  call: listNodeVolumes,
  consumes: LIST_NODE_VOLUMES,
  errorConsumes: NODES_REFUSAL,
});

/**
 * The platform-only Swarm configs on a node (`GET /nodes/api/nodes/{node}/configs`, qits-5352,
 * nodes-20).
 */
export const NODE_CONFIGS = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listNodeConfigs',
  method: 'GET',
  call: listNodeConfigs,
  consumes: LIST_NODE_CONFIGS,
  errorConsumes: NODES_REFUSAL,
});

/**
 * The platform-only secret names on a node (`GET /nodes/api/nodes/{node}/secrets`, qits-5352,
 * nodes-20). Only names are returned; never any value.
 */
export const NODE_SECRETS = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'listNodeSecrets',
  method: 'GET',
  call: listNodeSecrets,
  consumes: LIST_NODE_SECRETS,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Opens an interactive container shell (`EXEC`) or machine load view (`GLANCES`) on a node
 * (`POST /nodes/api/nodes/{node}/terminals`, qits-5352, nodes-20): 201 for a new terminal, 200 for
 * an existing per-node `GLANCES` singleton. Refusals: 400, 403, 404 (`unknown-node` /
 * `unknown-container`), 409 (`agent-too-old` / `container-not-running` / `terminal-limit-reached`),
 * 503 (`node-away` / `terminal-unavailable`).
 */
export const OPEN_NODE_TERMINAL = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'openTerminal',
  method: 'POST',
  call: openTerminal,
  consumes: OPENED_NODE_TERMINAL,
  errorConsumes: NODES_REFUSAL,
});

/**
 * One live terminal session (`GET /nodes/api/terminals/{terminal}`, qits-5352, nodes-20); 404
 * `unknown-terminal`, 403 without an operator role.
 */
export const NODE_TERMINAL = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'getTerminal',
  method: 'GET',
  call: getTerminal,
  consumes: READ_NODE_TERMINAL,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Closes a live terminal session (`DELETE /nodes/api/terminals/{terminal}`, qits-5352, nodes-20):
 * 204 or 404 `unknown-terminal`.
 */
export const CLOSE_NODE_TERMINAL = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'closeTerminal',
  method: 'DELETE',
  call: closeTerminal,
  consumes: STATUS_ONLY,
  errorConsumes: NODES_REFUSAL,
});

/**
 * The configured backup store host (:443 mTLS) and all ordinary Docker nodes eligible for off-host
 * restore tests (`GET /nodes/api/backup`, qits-6063).
 */
export const BACKUP_READ = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'getBackup',
  method: 'GET',
  call: getBackup,
  consumes: READ_BACKUP,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Enables or disables an ordinary Docker node as the platform backup store host
 * (`PUT /nodes/api/nodes/{node}/backup-store`, qits-6063). Refusals: 400 `invalid-request`, 403,
 * 404 `unknown-node`, 409 `backup-host-conflict` / `port-443-in-use` / `no-docker` /
 * `public-endpoint-unsupported`.
 */
export const BACKUP_STORE_PUT = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'putNodeBackupStore',
  method: 'PUT',
  call: putNodeBackupStore,
  consumes: EDITED_NODE,
  errorConsumes: NODES_REFUSAL,
});

/**
 * Enables or disables an ordinary Docker node for off-host restore tests
 * (`PUT /nodes/api/nodes/{node}/restore-test`, qits-6063). Refusals: 400 `invalid-request`, 403,
 * 404 `unknown-node`, 409 `no-docker` / `public-endpoint-unsupported`.
 */
export const RESTORE_TEST_PUT = qitsOperation({
  provider: 'nodes-control-goservice',
  operationId: 'putNodeRestoreTest',
  method: 'PUT',
  call: putNodeRestoreTest,
  consumes: EDITED_NODE,
  errorConsumes: NODES_REFUSAL,
});
