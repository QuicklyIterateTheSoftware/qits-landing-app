import type { Consumed } from '@qits/angular';
import type {
  CreateDeviceResponses,
  CreateJoinTokenResponses,
  CreateNodeSwarmResponses,
  CreatePublicEndpointResponses,
  GetBackupResponses,
  GetContainerResponses,
  GetDeviceEntranceResponses,
  GetNodeCleanupResponses,
  GetNodeMaintenanceResponses,
  GetNodeMirrorResponses,
  GetNodeResponses,
  GetServiceLogsResponses,
  GetServiceResponses,
  GetTerminalResponses,
  ListAllotmentsResponses,
  ListContainersResponses,
  ListDevicesResponses,
  ListDirectConnectionsResponses,
  ListMirrorsResponses,
  ListNodeConfigsResponses,
  ListNodeImagesResponses,
  ListNodePathsResponses,
  ListNodeResourcesResponses,
  ListNodeSecretsResponses,
  ListNodesResponses,
  ListNodeVolumesResponses,
  ListOrphansResponses,
  ListServicesResponses,
  ListSubnetsResponses,
  ListSuggestionsResponses,
  ListSwarmsResponses,
  OpenTerminalResponses,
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
  '[].kind',
  '[].publicEndpoint.managementPort',
  '[].publicEndpoint.certFingerprint',
  '[].publicEndpoint.pinnedAt',
  '[].publicEndpoint.enrollExpiresAt',
  '[].publicEndpoint.pinnedVersion',
  '[].target',
  '[].nameProblem',
  '[].address',
  '[].joinedAt',
  '[].lastContactAt',
  '[].joinTokenExpiresAt',
  // The maintenance that holds now (qits-5349).
  '[].maintenance.until',
  '[].maintenance.reason',
  // Why it gets no new containers now (nodes-145).
  '[].health.since',
  '[].health.reason',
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
  'kind',
  'publicEndpoint.managementPort',
  'publicEndpoint.certFingerprint',
  'publicEndpoint.pinnedAt',
  'publicEndpoint.enrollExpiresAt',
  'publicEndpoint.pinnedVersion',
  'target',
  'nameProblem',
  'address',
  'joinedAt',
  'lastContactAt',
  'joinTokenExpiresAt',
  'maintenance.until',
  'maintenance.reason',
  'health.since',
  'health.reason',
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
  // Backup store host and off-host restore-test roles (qits-6063).
  'backup.store',
  'backup.restoreTest',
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
  '[].containerMemory.consumers[].consumer',
  '[].containerMemory.consumers[].limitsBytes',
  '[].containerMemory.consumers[].usedBytes',
  '[].containerMemory.consumers[].allottedBytes',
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
 * `PUBLIC_ENDPOINT_CREATE` (qits-5995): creates a public-endpoint node and returns its one-time
 * install line (or SSH fallback when `outside` is false). The service writes the command; the app
 * never composes one.
 */
export const CREATE_PUBLIC_ENDPOINT = [
  'node.target',
  'node.kind',
  'enrollExpiresAt',
  'pinnedVersion',
  'line',
  'sshFallback',
] as const;

/** The public-endpoint invitation just made. */
export type PublicEndpointInvitationAnswer = Consumed<
  CreatePublicEndpointResponses[201],
  typeof CREATE_PUBLIC_ENDPOINT
>;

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
 * `NODE_MAINTENANCE` (qits-5349): the windows of one node, whether one holds and until when, and the
 * containers it is about: those that run there now, and those that a window has stopped.
 */
export const READ_NODE_MAINTENANCE = [
  'node.target',
  'maintenance.since',
  'maintenance.until',
  'maintenance.reason',
  'maintenance.containers',
  'nextStartsAt',
  'window.startsAt',
  'window.until',
  'window.reason',
  'window.containers',
  'window.holds',
  'schedules[].id',
  'schedules[].days[]',
  'schedules[].start',
  'schedules[].end',
  'schedules[].zone',
  'schedules[].reason',
  'schedules[].containers',
  'schedules[].holds',
  'schedules[].startedAt',
  'schedules[].endedAt',
  'schedules[].nextStartsAt',
  'running[].id',
  'running[].consumer',
  'running[].reference',
  'running[].memoryMb',
  'stopped[].id',
  'stopped[].consumer',
  'stopped[].reference',
  'stopped[].memoryMb',
] as const;

/**
 * The answer of ending a window: the containers that run on, as `NODE_MAINTENANCE` has them. It is the
 * one recording of a node in which one runs.
 */
export const ENDED_MAINTENANCE = [
  'running[].id',
  'running[].consumer',
  'running[].reference',
  'running[].memoryMb',
] as const;

/** The answer of ending a recurring window for this time: a recording in which `startedAt`
 * and `endedAt` are set. */
export const ENDED_OCCURRENCE = [
  'schedules[].id',
  'schedules[].holds',
  'schedules[].startedAt',
  'schedules[].endedAt',
  'schedules[].nextStartsAt',
] as const;

/** The maintenance windows of one node. */
export type NodeMaintenanceAnswer = Consumed<
  GetNodeMaintenanceResponses[200],
  typeof READ_NODE_MAINTENANCE
>;

/** One recurring window. */
export type MaintenanceScheduleEntry = NodeMaintenanceAnswer['schedules'][number];

/** A container a window is about. */
export type MaintainedContainer = NodeMaintenanceAnswer['running'][number];

/**
 * `ORPHAN_LIST` (qits-5341): the containers, volumes and swarm services (qits-5769) with a label of the
 * network that nobody has a placement for, and when each goes by itself (`deleteAt`; null: never). The
 * node of a service is the acting manager of its swarm.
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

/** `NODE_SWARM_ROLES` (qits-5769): what each node's Docker is in a swarm, to name one no swarm has. */
export const LIST_NODE_SWARM_ROLES = ['[].target', '[].capabilities.dockerSwarm'] as const;

/** One node, cut to its part in a swarm. */
export type NodeSwarmRole = Consumed<ListNodesResponses[200], typeof LIST_NODE_SWARM_ROLES>[number];

/**
 * `SWARM_LIST` (qits-5769, nodes-control's contract §16): the Docker swarms of the nodes, their
 * machines, and the services in them that nobody has taken over.
 */
export const LIST_SWARMS = [
  '[].id',
  '[].actingManager.target',
  '[].away',
  '[].nodes[].id',
  '[].nodes[].hostname',
  '[].nodes[].role',
  '[].nodes[].state',
  '[].nodes[].availability',
  '[].nodes[].node.target',
  '[].unmanaged[].name',
  '[].unmanaged[].application',
  '[].unmanaged[].image',
] as const;

/** One swarm. */
export type SwarmEntry = Consumed<ListSwarmsResponses[200], typeof LIST_SWARMS>[number];

/** One machine of a swarm. */
export type SwarmMachine = SwarmEntry['nodes'][number];

/** One service of a swarm that nobody has taken over. */
export type UnmanagedEntry = SwarmEntry['unmanaged'][number];

/**
 * `SWARM_STATES` (qits-5769): which swarm a service is in, and whether it is away, for the page of a
 * service and the Orphans page.
 */
export const LIST_SWARM_STATES = ['[].id', '[].actingManager.target', '[].away'] as const;

/** One swarm, cut to its manager and whether that is away. */
export type SwarmState = Consumed<ListSwarmsResponses[200], typeof LIST_SWARM_STATES>[number];

/** `SERVICE_LIST` (qits-5769): the swarm services that nodes-control runs, in every swarm. */
export const LIST_SERVICES = [
  '[].id',
  '[].consumer',
  '[].swarm',
  '[].name',
  '[].application',
  '[].image',
  '[].replicas',
  '[].running',
  '[].state',
  '[].lastState',
  '[].stateSince',
  '[].problem',
  '[].result.operation',
  '[].result.outcome',
  '[].result.kept',
  '[].live.networks[].name',
  '[].live.networks[].address',
] as const;

/** One service of the list. */
export type ServiceEntry = Consumed<ListServicesResponses[200], typeof LIST_SERVICES>[number];

/**
 * `SERVICE_NAMES` (qits-5769): the same list, to find the page of a service that somebody else knows
 * by its name in Docker.
 */
export const LIST_SERVICE_NAMES = ['[].id', '[].consumer', '[].name', '[].wanted'] as const;

/** One service, cut to its name. */
export type ServiceName = Consumed<ListServicesResponses[200], typeof LIST_SERVICE_NAMES>[number];

/** `SERVICE_STATES` (qits-5959): the same list, with how each service is, for a component's tile. */
export const LIST_SERVICE_STATES = [...LIST_SERVICE_NAMES, '[].state', '[].running'] as const;

/** One service, cut to its name and how it is. */
export type ServiceStanding = Consumed<
  ListServicesResponses[200],
  typeof LIST_SERVICE_STATES
>[number];

/**
 * `SERVICE_READ` (qits-5769): one service, with its last result, its tasks and Docker's own inspect
 * document, in which nodes-control puts `***` for each secret value.
 */
export const READ_SERVICE = [
  'id',
  'consumer',
  'swarm',
  'name',
  'application',
  'image',
  'replicas',
  'running',
  'memoryMb',
  'environment',
  'secretNames[]',
  'requestedAt',
  'requestedBy',
  'state',
  'lastState',
  'stateSince',
  'problem',
  'result.generation',
  'result.operation',
  'result.outcome',
  'result.kept',
  'result.reason',
  'result.problem',
  'result.requestedAt',
  'result.at',
  'result.failedTasks[].id',
  'result.failedTasks[].node.hostname',
  'result.failedTasks[].node.target',
  'result.failedTasks[].error',
  'result.failedTasks[].exitCode',
  'result.failedTasks[].log',
  'tasks[].id',
  'tasks[].slot',
  'tasks[].node.hostname',
  'tasks[].node.target',
  'tasks[].state',
  'tasks[].since',
  'tasks[].error',
  'tasks[].container',
  'tasks[].health',
  'tasks[].exitCode',
  'tasks[].outOfMemory',
  'inspect',
  'live.networks[].name',
  'live.networks[].address',
] as const;

/** One service, cut to what its page reads. */
export type ServiceDetails = Consumed<GetServiceResponses[200], typeof READ_SERVICE>;

/** One network of a service, with its virtual address in it. */
export type ServiceNetworkEntry = NonNullable<ServiceDetails['live']>['networks'][number];

/** One task of it. */
export type ServiceTaskEntry = NonNullable<ServiceDetails['tasks']>[number];

/** What became of one change of it: the last one, and each of `SERVICE_RESULTS`. */
export type ServiceResultEntry = NonNullable<ServiceDetails['result']>;

/** Where a task is, or was. */
export type TaskNodeEntry = NonNullable<ServiceTaskEntry['node']>;

/** `SERVICE_RESULTS` (qits-5769): the results of its last 20 generations, the newest first. */
export const LIST_SERVICE_RESULTS = [
  '[].generation',
  '[].operation',
  '[].outcome',
  '[].kept',
  '[].reason',
  '[].problem',
  '[].requestedAt',
  '[].at',
  '[].failedTasks[].id',
  '[].failedTasks[].node.hostname',
  '[].failedTasks[].node.target',
  '[].failedTasks[].error',
  '[].failedTasks[].exitCode',
  '[].failedTasks[].log',
] as const;

/**
 * `SERVICE_LOGS` (nodes-76): the end of the log of a running swarm service, from each active task
 * or one `?task=`, with any top-level or per-task problem. Secret values are redacted by the agent.
 */
export const READ_SERVICE_LOGS = [
  'tasks[].id',
  'tasks[].slot',
  'tasks[].node.hostname',
  'tasks[].node.target',
  'tasks[].state',
  'tasks[].problem',
  'lines[].at',
  'lines[].task',
  'lines[].slot',
  'lines[].node',
  'lines[].stream',
  'lines[].text',
  'problem',
] as const;

/** The end of a service's log, cut to what its page reads. */
export type ServiceLogsAnswer = Consumed<GetServiceLogsResponses[200], typeof READ_SERVICE_LOGS>;

/** One queried task in a service log answer. */
export type ServiceLogTaskEntry = ServiceLogsAnswer['tasks'][number];

/** One log line in a service log answer. */
export type ServiceLogLineEntry = ServiceLogsAnswer['lines'][number];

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

/**
 * `MIRROR_LIST` (qits-5792, nodes-control's contract §23): every node's mirror, for the Nodes
 * overview: who is to run it, who runs it, and whether it serves.
 */
export const LIST_MIRRORS = [
  '[].node.target',
  '[].manager',
  '[].serves',
  '[].reported.manager',
  '[].reported.state',
] as const;

/** One node's mirror in the overview list. */
export type NodeMirrorSummary = Consumed<ListMirrorsResponses[200], typeof LIST_MIRRORS>[number];

/**
 * `NODE_MIRROR_READ` (qits-5792, contract §23): one node's mirror for its own page: manager,
 * image, version pin, last switch, serving state, per-part readiness, addresses, replacement wait,
 * failed image, open resets and last error.
 */
export const READ_NODE_MIRROR = [
  'node.target',
  'manager',
  'image',
  'version',
  'switchedAt',
  'resets.git',
  'resets.packages',
  'resets.images',
  'serves',
  'reported.manager',
  'reported.state',
  'reported.image',
  'reported.addresses.packages',
  'reported.addresses.images',
  'reported.serves.git',
  'reported.serves.packages',
  'reported.serves.images',
  'reported.replacement.image',
  'reported.replacement.since',
  'reported.replacement.until',
  'reported.replacement.waits',
  'reported.failed.image',
  'reported.failed.until',
  'reported.failed.why',
  'reported.resets.git',
  'reported.resets.packages',
  'reported.resets.images',
  'reported.resetWaits',
  'reported.problem',
] as const;

/** One node's mirror, cut to what its page reads. */
export type NodeMirrorDetails = Consumed<GetNodeMirrorResponses[200], typeof READ_NODE_MIRROR>;

/** `NODE_MIRROR_PUT` (qits-5792): the mirror after switching manager; the page reads it again. */
export const PUT_NODE_MIRROR = ['manager', 'switchedAt'] as const;

/** `NODE_MIRROR_RESET` (qits-5792): the mirror after queuing a part reset. */
export const RESET_NODE_MIRROR = ['resets.git', 'resets.packages', 'resets.images'] as const;

/** `DELETE_MIRROR_RESET` (qits-5792): the mirror after cancelling an open part reset. */
export const DELETE_MIRROR_RESET = ['resets.git', 'resets.packages', 'resets.images'] as const;

/**
 * `NODE_IMAGES` (qits-5352, nodes-20): the platform-only images on a node, as its agent last
 * reported them.
 */
export const LIST_NODE_IMAGES = [
  'images[].id',
  'images[].repository',
  'images[].tag',
  'images[].digest',
  'images[].sizeBytes',
  'images[].createdAt',
  'images[].containers',
] as const;

/** One platform image on a node. */
export type ManagedImageEntry = Consumed<
  ListNodeImagesResponses[200],
  typeof LIST_NODE_IMAGES
>['images'][number];

/**
 * `NODE_VOLUMES` (qits-5352, nodes-20): the platform-only volumes on a node.
 */
export const LIST_NODE_VOLUMES = [
  'volumes[].name',
  'volumes[].driver',
  'volumes[].mountpoint',
  'volumes[].sizeBytes',
  'volumes[].unused',
  'volumes[].kind',
  'volumes[].usedBy[]',
] as const;

/** One platform volume on a node. */
export type ManagedVolumeEntry = Consumed<
  ListNodeVolumesResponses[200],
  typeof LIST_NODE_VOLUMES
>['volumes'][number];

/**
 * `NODE_CONFIGS` (qits-5352, nodes-20): the platform-only Swarm configs on a node (no config
 * content).
 */
export const LIST_NODE_CONFIGS = [
  'configs[].id',
  'configs[].name',
  'configs[].createdAt',
  'configs[].updatedAt',
  'configs[].usedBy[]',
] as const;

/** One platform Swarm config on a node. */
export type ManagedConfigEntry = Consumed<
  ListNodeConfigsResponses[200],
  typeof LIST_NODE_CONFIGS
>['configs'][number];

/**
 * `NODE_SECRETS` (qits-5352, nodes-20): the names of the platform-only secrets on a node. Only
 * names are returned; no secret value is ever in any answer.
 */
export const LIST_NODE_SECRETS = ['secrets[].name'] as const;

/** One platform secret on a node (name only). */
export type ManagedSecretEntry = Consumed<
  ListNodeSecretsResponses[200],
  typeof LIST_NODE_SECRETS
>['secrets'][number];

/**
 * `OPEN_NODE_TERMINAL` (qits-5352, nodes-20): the opened terminal's id, used to navigate to its
 * page (`/nodes/-/terminals/:terminal`).
 */
export const OPENED_NODE_TERMINAL = ['id'] as const;

/** The opened terminal answer, cut to its id. */
export type OpenedNodeTerminal = Consumed<OpenTerminalResponses[200], typeof OPENED_NODE_TERMINAL>;

/**
 * `NODE_TERMINAL` (qits-5352, nodes-20): one live terminal session, for `/nodes/-/terminals/:terminal`.
 */
export const READ_NODE_TERMINAL = [
  'id',
  'node',
  'kind',
  'container.id',
  'container.name',
  'shell',
  'createdAt',
  'createdBy',
] as const;

/** One live node terminal, cut to what its page reads. */
export type NodeTerminal = Consumed<GetTerminalResponses[200], typeof READ_NODE_TERMINAL>;

/**
 * `BACKUP_READ` (qits-6063): active `:443` mTLS backup store host (with canonical URL, host storage
 * path, certificate expiry, live agent state and any problem) and ordinary Docker nodes eligible
 * for off-host restore tests.
 */
export const READ_BACKUP = [
  'backupHost.nodeId',
  'backupHost.target',
  'backupHost.url',
  'backupHost.path',
  'backupHost.state',
  'backupHost.certNotAfter',
  'backupHost.problem',
  'backupHost.reportedAt',
  'restoreTestNodes[].nodeId',
  'restoreTestNodes[].target',
  'restoreTestNodes[].online',
  'restoreTestNodes[].dockerReady',
] as const;

/** Platform backup store host and restore-test eligible nodes. */
export type BackupConfigAnswer = Consumed<GetBackupResponses[200], typeof READ_BACKUP>;
