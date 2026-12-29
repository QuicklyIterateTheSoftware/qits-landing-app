import type { Consumed } from '@qits/angular';
import type {
  CreateDeviceResponses,
  CreateJoinTokenResponses,
  CreateNodeSwarmResponses,
  GetContainerResponses,
  GetDeviceEntranceResponses,
  GetNodeCleanupResponses,
  GetNodeResponses,
  ListAllotmentsResponses,
  ListContainersResponses,
  ListDevicesResponses,
  ListDirectConnectionsResponses,
  ListNodePathsResponses,
  ListNodeResourcesResponses,
  ListNodesResponses,
  ListOrphansResponses,
  ListSubnetsResponses,
  ListSuggestionsResponses,
  PutSwarmSubnetResponses,
} from '../../api/nodes';

/**
 * What the Nodes pages read from nodes-control's answers (epic qits-4986, qits-5015). Each operation
 * over them (`nodes.operations.ts`) narrows its answer to its list, so nothing can read any other
 * field, and its pact spec passes the same list as `consumes`. To read another field, add it here.
 */

/**
 * `NODE_LIST`: every target, joined or not, for the overview's cards and list, and for the addresses
 * the connect dialog offers.
 */
export const LIST_NODES = [
  '[].target',
  '[].nameProblem',
  '[].address',
  '[].joinedAt',
  '[].lastContactAt',
  '[].joinTokenExpiresAt',
  '[].publicAddresses[].address',
  '[].publicAddresses[].port',
  '[].report.port',
  '[].report.wsl2Nat',
  '[].report.addresses[].address',
  '[].report.addresses[].interface',
  '[].report.addresses[].kind',
] as const;

/** One target of the list, cut to what the pages read. */
export type NodeEntry = Consumed<ListNodesResponses[200], typeof LIST_NODES>[number];

/** `NODE_NAMES`: the same targets, by name alone. */
export const LIST_NODE_NAMES = ['[].target'] as const;

/** `NODE_READ`: one node, for its own page. */
export const READ_NODE = [
  'target',
  'nameProblem',
  'address',
  'joinedAt',
  'lastContactAt',
  'joinTokenExpiresAt',
  'publicAddresses[].address',
  'publicAddresses[].port',
  'allowedPorts[].protocol',
  'allowedPorts[].port',
  'memoryLimitMb',
  'usableMemoryMb',
  'allotmentsApply',
  'report.reportedAt',
  'report.agentVersion',
  'report.port',
  'report.wsl2Nat',
  'report.addresses[].address',
  'report.addresses[].interface',
  'report.addresses[].kind',
  // What the agent found out about its machine (qits-5341).
  'capabilities.gateway',
  'capabilities.docker',
  'capabilities.dockerSwarm',
  'capabilities.dockerReportedAt',
  'capabilities.kvm',
  'capabilities.architecture',
] as const;

/** One node, cut to what its page reads. */
export type NodeDetails = Consumed<GetNodeResponses[200], typeof READ_NODE>;

/** The answer of an edit of a node: the node, read again by the page itself. */
export const EDITED_NODE = ['target'] as const;

/** `NODE_PATHS`: which way a node's packets take to each peer, as its agent reported it. */
export const LIST_PATHS = [
  '[].peer.target',
  '[].way',
  '[].gateway.target',
  '[].since',
  '[].problem',
] as const;

/** One reported path. */
export type NodePathEntry = Consumed<ListNodePathsResponses[200], typeof LIST_PATHS>[number];

/**
 * `NODE_RESOURCES`: the memory, CPU, load and storage of every target, with how old the values were when the
 * service answered. One that has not joined, or has sent none, has none.
 */
export const LIST_RESOURCES = [
  '[].target',
  '[].state',
  '[].receivedAt',
  '[].ageSeconds',
  '[].memory.totalBytes',
  '[].memory.availableBytes',
  '[].memory.usedBytes',
  '[].containerMemory.usableBytes',
  '[].containerMemory.limitsBytes',
  '[].containerMemory.othersBytes',
  '[].containerMemory.freeBytes',
  '[].cpu.cores',
  '[].cpu.busyPercent',
  '[].load.seconds',
  '[].load.average.oneMinute',
  '[].load.average.cpus',
  '[].load.average.of',
  '[].load.busy.percent',
  '[].load.busy.of',
  '[].load.waiting.cpuPercent',
  '[].load.waiting.ioPercent',
  '[].load.waiting.allIoPercent',
  '[].load.waiting.of',
  '[].fileSystems[].mountPoint',
  '[].fileSystems[].sizeBytes',
  '[].fileSystems[].usedBytes',
  '[].fileSystems[].availableBytes',
  '[].unmeasurableMountPoints[]',
] as const;

/** One node's values. */
export type NodeResourcesEntry = Consumed<
  ListNodeResourcesResponses[200],
  typeof LIST_RESOURCES
>[number];

/** One file system of a node. */
export type FileSystemEntry = NodeResourcesEntry['fileSystems'][number];

/** `ALLOTMENT_LIST` (nodes-65): what each service may use of one node's memory, and what it uses. */
export const LIST_ALLOTMENTS = [
  '[].service',
  '[].percent',
  '[].allottedMb',
  '[].usedMb',
  '[].newPermanentMb',
  '[].newJobMb',
  '[].waits',
] as const;

/** One service on one node. */
export type AllotmentEntry = Consumed<ListAllotmentsResponses[200], typeof LIST_ALLOTMENTS>[number];

/** The answer of setting a service's allotment. */
export const SET_ALLOTMENT = ['service'] as const;

/** `DIRECT_LIST`: the defined direct connections, at most one for each pair. */
export const LIST_DIRECT = [
  '[].caller.target',
  '[].callee.target',
  '[].address',
  '[].port',
  '[].dialledPort',
  '[].addressState',
  '[].adminOnly',
] as const;

/** One defined direct connection. */
export type DirectEntry = Consumed<ListDirectConnectionsResponses[200], typeof LIST_DIRECT>[number];

/** The answer of defining a direct connection (a PUT, or an accepted suggestion). */
export const DEFINED_DIRECT = ['caller.target', 'callee.target', 'address'] as const;

/** `SUGGESTION_LIST`: the suggested direct connections, the decided ones too. */
export const LIST_SUGGESTED = [
  '[].id',
  '[].caller.target',
  '[].callee.target',
  '[].address',
  '[].port',
  '[].roundTripMicros',
  '[].state',
] as const;

/** One suggestion. */
export type SuggestionEntry = Consumed<
  ListSuggestionsResponses[200],
  typeof LIST_SUGGESTED
>[number];

/** The answer of a dismissed suggestion. */
export const DECIDED_SUGGESTION = ['state'] as const;

/**
 * `JOIN_TOKEN_CREATE`: the line to run on the machine, with the join token in it, answered this once,
 * and the node it is for. The service writes the line; the app never composes one.
 */
export const CREATE_JOIN_TOKEN = ['line', 'expiresAt', 'node.target'] as const;

/** The join token just made. */
export type JoinTokenAnswer = Consumed<CreateJoinTokenResponses[201], typeof CREATE_JOIN_TOKEN>;

/**
 * `CONTAINER_LIST` (qits-5341): the containers that consumers requested on one node (`?node=`), for its
 * page: who asked for it and as what, what was wanted and what is, and how it ended. No inspect
 * document: that is `CONTAINER_READ`'s, read on demand.
 */
export const LIST_CONTAINERS = [
  '[].id',
  '[].consumer',
  '[].reference',
  '[].image',
  '[].generation',
  '[].memoryMb',
  '[].memoryUsedBytes',
  '[].wanted',
  '[].state',
  '[].lastState',
  '[].stateSince',
  '[].startedAt',
  '[].exitCode',
  '[].outOfMemory',
  '[].health',
  '[].problem',
] as const;

/** One container of a node, cut to what its page reads. */
export type ContainerEntry = Consumed<ListContainersResponses[200], typeof LIST_CONTAINERS>[number];

/** `CONTAINER_READ`: one container's Docker inspect document, whose form is Docker's, shown as it is. */
export const READ_CONTAINER = ['id', 'inspect'] as const;

/** One container's inspect document. */
export type ContainerInspect = Consumed<GetContainerResponses[200], typeof READ_CONTAINER>;

/** The answer of a start or a stop: the container, which the page reads again with the others. */
export const ACTED_CONTAINER = ['state'] as const;

/**
 * `NODE_CLEANUP` (qits-5497): what a node's agent removed in the last 30 days, and what it could not
 * (`problem`, with the last try as `at`). What is on the node now (`found`) is not read.
 */
export const READ_NODE_CLEANUP = [
  'node.target',
  'remove',
  'lookedAt',
  'removed',
  'freedBytes',
  'removals[].id',
  'removals[].kind',
  'removals[].name',
  'removals[].at',
  'removals[].freedBytes',
  'removals[].problem',
] as const;

/** The clean-up of one node. */
export type NodeCleanupAnswer = Consumed<GetNodeCleanupResponses[200], typeof READ_NODE_CLEANUP>;

/** One thing its agent removed, or could not remove. */
export type RemovalEntry = NodeCleanupAnswer['removals'][number];

/**
 * `ORPHAN_LIST` (qits-5341): the containers and volumes with a label of the network that nobody has a
 * placement for, and when each goes by itself (`deleteAt`; null: never).
 */
export const LIST_ORPHANS = [
  '[].kind',
  '[].id',
  '[].node.target',
  '[].name',
  '[].sizeBytes',
  '[].consumer',
  '[].since',
  '[].deleteAt',
  '[].state',
] as const;

/** One orphan. */
export type OrphanEntry = Consumed<ListOrphansResponses[200], typeof LIST_ORPHANS>[number];

/** The answer of removing an orphan: it is `removing` until its node has done so. */
export const REMOVED_ORPHAN = ['state'] as const;

/** The refusal's fields a write reads: the service's code and its own words. */
export const NODES_REFUSAL = ['code', 'message'] as const;

/**
 * `SUBNET_LIST` (qits-5336, nodes-control's contract §18): every node's swarm, Docker networks, the
 * subnet set for a swarm of it with what that would conflict with, and its last switch; all
 * conflicts; and a free subnet for the next swarm. The networks of the machine itself
 * (`localNetworks`) are not read.
 */
export const LIST_SUBNETS = [
  'nodes[].node.target',
  'nodes[].state',
  'nodes[].reportedAt',
  'nodes[].swarmState',
  'nodes[].swarm.id',
  'nodes[].swarm.role',
  'nodes[].swarm.subnets[]',
  'nodes[].swarm.networkSize',
  'nodes[].networks[].name',
  'nodes[].networks[].driver',
  'nodes[].networks[].scope',
  'nodes[].networks[].subnets[]',
  'nodes[].setting.subnet',
  'nodes[].setting.networkSize',
  'nodes[].settingConflicts[].first.kind',
  'nodes[].settingConflicts[].first.subnet',
  'nodes[].settingConflicts[].first.name',
  'nodes[].settingConflicts[].first.nodes[].target',
  'nodes[].settingConflicts[].second.kind',
  'nodes[].settingConflicts[].second.subnet',
  'nodes[].settingConflicts[].second.name',
  'nodes[].settingConflicts[].second.nodes[].target',
  'conflicts[].first.kind',
  'conflicts[].first.subnet',
  'conflicts[].first.name',
  'conflicts[].first.nodes[].target',
  'conflicts[].second.kind',
  'conflicts[].second.subnet',
  'conflicts[].second.name',
  'conflicts[].second.nodes[].target',
  'nodes[].switch.state',
  'nodes[].switch.subnet',
  'nodes[].switch.networkSize',
  'nodes[].switch.problem',
  'nodes[].switch.requestedAt',
  'nodes[].switch.endedAt',
  'suggested.subnet',
  'suggested.networkSize',
] as const;

/** The subnets of all nodes, cut to what the pages read. */
export type SubnetsAnswer = Consumed<ListSubnetsResponses[200], typeof LIST_SUBNETS>;

/** One node with its subnets. */
export type NodeSubnetsEntry = SubnetsAnswer['nodes'][number];

/** Two uses of subnets that overlap and must not. */
export type SubnetConflictEntry = SubnetsAnswer['conflicts'][number];

/** One use of a subnet, and on which nodes. */
export type SubnetUseEntry = SubnetConflictEntry['first'];

/**
 * `SWARM_SUBNET_PUT` (qits-5336): the node's setting as stored, with what a switch with it would
 * conflict with.
 */
export const SET_SUBNET = [
  'setting.subnet',
  'setting.networkSize',
  'settingConflicts[].first.kind',
  'settingConflicts[].first.subnet',
  'settingConflicts[].first.name',
  'settingConflicts[].first.nodes[].target',
  'settingConflicts[].second.kind',
  'settingConflicts[].second.subnet',
  'settingConflicts[].second.name',
  'settingConflicts[].second.nodes[].target',
] as const;

/** The setting just stored. */
export type SetSubnetAnswer = Consumed<PutSwarmSubnetResponses[200], typeof SET_SUBNET>;

/** `NODE_SWARM_CREATE` (qits-5336): the switch is requested; what becomes of it is read again. */
export const REQUESTED_SWITCH = ['switch.state'] as const;

/** The switch just requested. */
export type RequestedSwitchAnswer = Consumed<
  CreateNodeSwarmResponses[202],
  typeof REQUESTED_SWITCH
>;

/**
 * The refusal of a switch (qits-5336): the code and words of `NODES_REFUSAL`, and of
 * `subnet-conflict` every conflict, as the message is cut after a few.
 */
export const SWITCH_REFUSAL = [
  'code',
  'message',
  'conflicts[].first.kind',
  'conflicts[].first.subnet',
  'conflicts[].first.name',
  'conflicts[].first.nodes[].target',
  'conflicts[].second.kind',
  'conflicts[].second.subnet',
  'conflicts[].second.name',
  'conflicts[].second.nodes[].target',
] as const;

/**
 * `DEVICE_LIST` (qits-5348): the devices of the new network, removed ones too, for the Network
 * access page's one list of devices.
 */
export const LIST_DEVICES = [
  'devices[].id',
  'devices[].owner',
  'devices[].name',
  'devices[].address',
  'devices[].managed',
  'devices[].createdAt',
  'devices[].lastSeenAt',
  'devices[].removedAt',
] as const;

/** One device of the new network, cut to what the page reads. */
export type DeviceEntry = Consumed<
  ListDevicesResponses[200],
  typeof LIST_DEVICES
>['devices'][number];

/** `DEVICE_ENTRANCE` (qits-5348): whether devices can come in, by its node; `problem` is why not. */
export const READ_DEVICE_ENTRANCE = ['node.target', 'problem'] as const;

/** The entrance, cut to what the page reads. */
export type DeviceEntranceEntry = Consumed<
  GetDeviceEntranceResponses[200],
  typeof READ_DEVICE_ENTRANCE
>;

/** `DEVICE_CREATE` (qits-5348): the new device, whose config is read by its `id`. */
export const CREATED_DEVICE = ['id', 'name', 'address'] as const;

/** The new device. */
export type CreatedDeviceEntry = Consumed<CreateDeviceResponses[201], typeof CREATED_DEVICE>;

/** `DEVICE_CONNECTION` (qits-5348): the WireGuard text, a placeholder where the private key goes. */
export const READ_DEVICE_CONNECTION = ['config'] as const;

/** `DEVICE_REMOVE` (qits-5348): the device, with when it was removed. */
export const REMOVED_DEVICE = ['removedAt'] as const;
