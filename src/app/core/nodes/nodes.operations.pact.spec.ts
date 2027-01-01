import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { QitsOperationIdentity } from '@qits/angular';
import { addGoldenInteraction, assertPactFile, exampleBody } from '@qits/angular/testing';
import { client as nodesClient } from '../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../api/nodes/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { heldBy, nodesGoldenMasters as masters } from '../../../testing/golden-masters';
import { signInAs, stateBearer } from '../../../testing/state-bearer';
import type {
  BackupConfigAnswer,
  ContainerInspect,
  NodeCleanupAnswer,
  NodeDetails,
  NodeMaintenanceAnswer,
  NodeMirrorDetails,
  NodeMirrorSummary,
  NodeSwarmRole,
  OrphanEntry,
  ServiceDetails,
  ServiceEntry,
  ServiceLogsAnswer,
  ServiceName,
  ServiceResultEntry,
  ServiceStanding,
  SwarmEntry,
} from './nodes.consumes';
import type { NodeResourcesEntry } from './nodes.consumes';
import type { DeviceEntranceEntry, DeviceEntry } from './nodes.consumes';
import type { SetSubnetAnswer, SubnetsAnswer } from './nodes.consumes';
import { serviceChip } from './node-services';
import { resourcesView } from './node-resources';
import { busiestCpu } from './node-use';
import * as operations from './nodes.operations';
import {
  ALLOTMENT_DELETE,
  ALLOTMENT_LIST,
  ALLOTMENT_PUT,
  ALLOTMENTS_SWITCH,
  ALLOWED_PORTS_PUT,
  BACKUP_READ,
  BACKUP_STORE_PUT,
  CLOSE_NODE_TERMINAL,
  CONTAINER_GIVE_UP,
  CONTAINER_LIST,
  CONTAINER_READ,
  CONTAINER_START,
  CONTAINER_STOP,
  DELETE_MIRROR_RESET,
  DEVICE_CONNECTION,
  DEVICE_CREATE,
  DEVICE_ENTRANCE,
  DEVICE_LIST,
  DEVICE_REMOVE,
  DIRECT_DELETE,
  DIRECT_LIST,
  DIRECT_PUT,
  JOIN_TOKEN_CREATE,
  JOIN_TOKEN_REVOKE,
  MAINTENANCE_OCCURRENCE_END,
  MAINTENANCE_SCHEDULE_ADD,
  MAINTENANCE_SCHEDULE_REMOVE,
  MEMORY_LIMIT_PUT,
  MIRROR_LIST,
  NODE_CLEANUP,
  NODE_CONFIGS,
  NODE_DELETE,
  NODE_IMAGES,
  NODE_LIST,
  NODE_MAINTENANCE,
  NODE_MAINTENANCE_END,
  NODE_MAINTENANCE_PUT,
  NODE_MIRROR_PUT,
  NODE_MIRROR_READ,
  NODE_MIRROR_RESET,
  NODE_NAMES,
  NODE_PATHS,
  NODE_READ,
  NODE_REMOVE,
  NODE_RESOURCES,
  NODE_SECRETS,
  NODE_SWARM_CREATE,
  NODE_SWARM_ROLES,
  NODE_TERMINAL,
  NODE_VOLUMES,
  OPEN_NODE_TERMINAL,
  ORPHAN_LIST,
  ORPHAN_REMOVE,
  PUBLIC_ADDRESSES_PUT,
  PUBLIC_ENDPOINT_CREATE,
  RESTORE_TEST_PUT,
  SERVICE_LIST,
  SERVICE_LOGS,
  SERVICE_NAMES,
  SERVICE_STATES,
  SERVICE_READ,
  SERVICE_RESULTS,
  SUBNET_LIST,
  SUGGESTION_ACCEPT,
  SUGGESTION_DISMISS,
  SUGGESTION_LIST,
  SWARM_LIST,
  SWARM_STATES,
  SWARM_SUBNET_PUT,
  USABLE_MEMORY_DELETE,
  USABLE_MEMORY_PUT,
} from './nodes.operations';

/**
 * qits-landing-app's pact with nodes-control-goservice (qits-5015, epic qits-4986), in
 * `pacts/qits-landing-app_nodes-control-goservice.json`: every operation of the Nodes pages
 * (`nodes.operations.ts`), which are the only users of that client, so this file is the whole pact.
 *
 * Every answer the pages tell apart is one interaction: what a read shows, and each refusal a write
 * says in its own words (`nodes-refusals.ts`): the missing role (403, without a body), a value that
 * does not fit (400), what is gone (404), what somebody else decided, an address that only an admin
 * may use and one gateway too many (409), and qits-system being away (503).
 *
 * The containers and orphans of qits-5341 (contract §14): a node's containers are read by `?node=`
 * alone, which nodes-control recorded only for a node it does not know (404); the answer of a known
 * node is recorded only with `consumer` too, so the list's fields are bound by no 200 yet (the
 * node's page specs derive their list from that recording, and say so).
 *
 * The clean-up of qits-5497 (contract §20.4): what an agent removed and could not remove, and a node
 * whose agent has not reported one, which has no removals to bind.
 *
 * The subnets and the switch to a swarm of qits-5336 (contract §18): every refusal that nodes-control
 * recorded for the two writes, those of `subnet-conflict` with their conflicts.
 *
 * The swarm services of qits-5769 (contract §16): the swarms and the services in the states that the
 * Services page and a service's page tell apart, and the removal of an orphaned one.
 *
 * The devices of qits-5348 (contract §21), for the Network access page: the list with the removed ones,
 * the entrance on and off, and every refusal of an add that the page says in the service's words.
 *
 * Each interaction comes from the operation itself, its request and answer from nodes-control's
 * golden masters, and each test runs the operation's own `fetch` against the mock server.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'nodes-control-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const NODES = 'nodes, asked by an admin';
const NONE = 'no nodes, asked by an admin';
const NOT_JOINED = 'a target that has not joined, asked by an admin';
const OUTSIDE = 'a target that has not joined, asked by an admin for a machine outside';
const TAKEN = 'a node to create or rename whose name another has, asked by an admin';
const NO_OUTSIDE = 'a service without a public address, asked by an admin for a machine outside';
const UNKNOWN = 'no such target, asked by an admin';
const WRONG = 'nodes, asked by an admin with wrong values';
const GATEWAYS = 'as many gateways as there can be, asked by an admin';
const NO_DIRECT = 'nodes without a direct connection, asked by an admin';
const AGENT = 'nodes, asked by an agent of the platform';
const RESOURCES = 'the resources of nodes, asked by an agent of the platform';
const ADMINS_DIRECT =
  'a direct connection to an address that nobody reported, asked by an agent of the platform';
const STRANGER = 'nodes, asked by somebody without a role';
const SUGGESTED = 'a suggested direct connection, asked by an admin';
const DECIDED = 'a suggestion that was accepted, asked by an admin';
const NO_SUGGESTION = 'no such suggestion, asked by an admin';
const DOCKER = 'a node with Docker, asked by an admin';
const ALLOTTED = 'a node with allotments, asked by an admin';
const RUNNING = 'a running container, asked by an admin';
const STOPPED = 'a stopped container, asked by an admin';
const FULL = 'a stopped container on a node without free memory, asked by an admin';
const AWAY_NODE = 'a stopped container on a node that is away, asked by an admin';
const GIVEN_UP = 'a container that was given up, asked by an admin';
const UNHEARD = 'a container that its node has not heard of, asked by an admin';
const ORPHAN = 'an orphan that nobody gave up, asked by an admin';
const NO_CONTAINER = 'no such container, asked by an admin';
const NO_NODE = 'no such node for containers, asked by an admin';
const CONTAINER_STRANGER = 'containers, asked by somebody without a role';
const CLEANED = 'a node with unused images, asked by an admin';
const MAINTAINED = 'a node in maintenance, asked by an admin';
const UNWELL = 'a node whose health check fails, asked by an admin';
const RECURRING_HOLDS = 'a node whose recurring maintenance holds, asked by an admin';
const THIS_OCCURRENCE =
  'a node whose recurring maintenance holds, asked by an admin for this occurrence';
const OCCURRENCE_BEFORE =
  'a node whose recurring maintenance holds, asked by an admin for the occurrence before';
const TWO_SWARMS = 'two swarms whose subnets conflict, asked by an admin';
const CONFLICTING = 'a node whose subnet for a swarm conflicts, asked by an admin';
const WITH_SUBNET = 'a node with a subnet for a swarm, asked by an admin';
const WITHOUT_SUBNET = 'a node without a subnet for a swarm, asked by an admin';
const SWITCHING = 'a node that is being switched to a swarm, asked by an admin';
const SWITCHED = 'a node that was switched to a swarm, asked by an admin';
const SWITCH_FAILED = 'a node whose switch to a swarm failed, asked by an admin';
const NO_DOCKER = 'a node without Docker, with a subnet for a swarm, asked by an admin';
const PLATFORM_HOST = 'the machine of the platform, with a subnet for a swarm, asked by an admin';
const UNREPORTED = 'a node beside one whose agent does not report its subnets, asked by an admin';
const SUBNET_AWAY = 'a node that is away, with a subnet for a swarm, asked by an admin';
const ENTRANCE = 'an entrance for devices, asked by the person';
const NO_DEVICES = 'a person without devices, asked by the person';
const DEVICE = 'a device of a person, asked by the person';
const ADMINS_DEVICES = 'a device of a person, asked by an admin';
const REMOVED = 'a device that was removed, asked by the person';
const ANOTHERS = 'a device of another person, asked by a person';
const NAME_TAKEN = 'a device of a person, asked by the person who adds another one of its name';
const TOO_MANY = 'as many devices as one person can have, asked by the person';
const TOO_FAST = 'as many devices added within an hour as can be, asked by the person';
const NETWORK_FULL = 'as many devices as there can be, asked by a person';
const WRONG_DEVICE = 'devices, asked by an admin with wrong values';
const PEOPLE_ONLY = 'devices, asked by an agent of the platform';

const NO_SERVICES = 'a swarm without services, asked by an admin';
const HEALTHY_SERVICE = 'a healthy service, asked by an admin';
const AWAY_SWARM = 'a healthy service in a swarm that is away, asked by an admin';
const UNMANAGED = 'a service that nobody has taken over, asked by an admin';
const NO_SWARM = 'no such swarm, asked by an admin';
const UPDATING = 'a service that is being updated, asked by an admin';
const ROLLED_BACK = 'a service that was rolled back, asked by an admin';
const TAKEN_OVER = 'a service that was taken over, asked by an admin';
const TAKING_OVER = 'a service that is being taken over, asked by an admin';
const TAKEOVER_FAILED = 'a service whose takeover failed, asked by an admin';
const IMAGE_MISSING = 'a service whose image is missing, asked by an admin';
const KEPT_TASKS = 'a service whose tasks were kept, asked by an admin';
const STOPPED_SERVICE = 'a stopped service, asked by an admin';
const PUT_BACK = 'a service whose version before was put back, asked by an admin';
const NO_SERVICE = 'no such service, asked by an admin';
const SERVICE_REMOVED = 'a service that was removed, asked by an admin';
const SERVICE_LOGS_OK = 'a healthy service whose manager answers about logs, asked by an admin';
const SERVICE_LOGS_TIMEOUT =
  'a healthy service whose manager does not answer about logs, asked by an admin';
const SERVICE_LOGS_OLD_AGENT =
  'a healthy service whose manager has an older agent, asked by an admin';
const SERVICE_ORPHAN = 'a service that nobody requested, asked by an admin';
const SERVICE_STRANGER = 'services, asked by somebody without a role';

const MIRROR_AGENT = 'a node whose mirror its agent has, asked by an admin';
const MIRROR_RUNNER = 'a node whose mirror the runner of qits-system has, asked by an admin';

const MANAGED = 'a node with managed platform objects, asked by an admin';
const TERMINAL_READY = 'a node ready for a terminal, asked by an admin';
const TERMINAL_GLANCES = 'a node with a live glances terminal, asked by an admin';
const TERMINAL_CLOSE = 'a live terminal to close, asked by an admin';
const TERMINAL_OLD_AGENT = 'a node whose agent has no terminal ability, asked by an admin';
const TERMINAL_STOPPED = 'a node with a stopped container, asked for a terminal';
const TERMINAL_LIMIT = 'a node at its terminal limit, asked by an admin';
const TERMINAL_NO_DOCKER = 'a node without a docker agent, asked for a terminal';
const TERMINAL_UNAVAILABLE = 'a node whose agent does not answer a terminal, asked by an admin';
const NO_TERMINAL = 'no such terminal, asked by an admin';
const TERMINAL_INVALID = 'a node ready for a terminal, asked with an invalid request';

const PE_SIGNED = 'a signed public-ingress release, asked by an admin';
const PE_NO_ROLE = 'a signed public-ingress release, asked without role';
const PE_NO_OUTSIDE = 'a signed public-ingress release without a public address, asked by an admin';
const PE_UNAVAILABLE = 'no signed public-ingress release, asked by an admin';
const PE_GATEWAYS = 'the gateway limit is reached for public endpoints, asked by an admin';

const BACKUP_CONFIGURED =
  'a Docker node configured as backup host and restore-test node, asked by an admin';
const BACKUP_READY = 'a Docker node ready for backup roles, asked by an admin';
const BACKUP_INVALID = 'a Docker node ready for backup roles, asked with an invalid body';
const BACKUP_NO_ROLE = 'a Docker node ready for backup roles, asked without role';
const BACKUP_NO_DOCKER = 'a node without Docker for backup roles, asked by an admin';
const BACKUP_PORT_443 = 'a Docker node with port 443 in use for backup roles, asked by an admin';
const BACKUP_UNKNOWN = 'no such target for backup roles, asked by an admin';
const PE_UNPINNED = 'an unpinned public-endpoint, asked by an admin';

/** Whose answers lack what a node or a person does not have; those fields are bound in another state. */
const PARTLY_RECORDED = new Set(
  [
    BACKUP_READ,
    NODE_LIST,
    NODE_READ,
    NODE_MAINTENANCE,
    NODE_CLEANUP,
    SUBNET_LIST,
    SWARM_SUBNET_PUT,
    DEVICE_LIST,
    DEVICE_ENTRANCE,
    SERVICE_LIST,
    SERVICE_READ,
    SERVICE_RESULTS,
    SWARM_LIST,
    MIRROR_LIST,
    NODE_MIRROR_READ,
    NODE_TERMINAL,
    PUBLIC_ENDPOINT_CREATE,
  ].map(({ operationId }) => operationId),
);

type AnyOperation = QitsOperationIdentity & {
  readonly consumes: readonly string[];
  readonly errorConsumes?: readonly string[];
  // Each operation takes params of its own; the recording has them.
  fetch(params: any): Promise<{ data?: any; error?: any; response?: { status: number } }>;
};

interface Case {
  readonly op: AnyOperation;
  readonly state: string;
  readonly interaction: InteractionSlug;
  /** What the test checks of the answer. */
  readonly answers?: (data: never) => void;
  /** The refusal's code; `null` for one without a body. */
  readonly refused?: readonly [status: number, code: string | null];
}

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-nodes-operations-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** The params of `op`'s call, as `state` recorded them. */
function paramsOf(op: AnyOperation, state: string) {
  const recorded = masters.operation(state, op.operationId);
  const { node, other, service, suggestion, container, orphan, device, terminal } = recorded.params;
  const pair = op === DIRECT_PUT || op === DIRECT_DELETE;
  // An orphan's kind is written into the recorded path: `/orphans/{node}/volume/{orphan}`.
  const kind = /\/orphans\/\{node\}\/([a-z]+)\//.exec(recorded.path)?.[1];
  // The page always asks for the removed ones too, which one state recorded.
  if (op === NODE_TERMINAL || op === CLOSE_NODE_TERMINAL) return { path: { terminal } };
  if (op === SERVICE_READ || op === SERVICE_RESULTS || op === SERVICE_LOGS) {
    return { path: { service } };
  }
  if (op.operationId === 'listServices' || op.operationId === 'listSwarms') return {};
  if (op === MAINTENANCE_SCHEDULE_REMOVE || op === MAINTENANCE_OCCURRENCE_END) {
    // The refusals have an id that no window has, in the recorded path.
    const schedule = recorded.params['schedule'] ?? /\/schedules\/([^/]+)/.exec(recorded.path)?.[1];
    const startedAt = recorded.query['startedAt'];
    return { path: { node, schedule }, ...(startedAt ? { query: { startedAt } } : {}) };
  }
  if (op === DEVICE_LIST) return recorded.query['removed'] ? { query: { removed: true } } : {};
  if (op === DEVICE_ENTRANCE) return {};
  if (op === DEVICE_CREATE || op === PUBLIC_ENDPOINT_CREATE) {
    return { body: exampleBody(recorded) };
  }
  if (op === DEVICE_REMOVE || op === DEVICE_CONNECTION) return { path: { device } };
  if (op === MIRROR_LIST || op === BACKUP_READ) return {};
  if (op === NODE_DELETE) return { path: { node } };
  if (op === DELETE_MIRROR_RESET) {
    const part = recorded.path.split('/').pop();
    return { path: { node, part } };
  }
  const path =
    op === ALLOTMENT_LIST || op === CONTAINER_LIST || op === ORPHAN_LIST || op === SUBNET_LIST
      ? undefined
      : op === ORPHAN_REMOVE
        ? { node, kind, id: orphan ?? container }
        : op.operationId.endsWith('Container')
          ? { container }
          : op === ALLOTMENT_PUT || op === ALLOTMENT_DELETE
            ? { node, service }
            : pair
              ? { caller: node, callee: other }
              : { node, suggestion };
  const query = Object.keys(recorded.query).length ? { query: { node } } : {};
  return {
    ...(path ? { path } : {}),
    ...query,
    ...(recorded.body === undefined ? {} : { body: exampleBody(recorded) }),
  };
}

const CASES: readonly Case[] = [
  {
    op: NODE_LIST,
    state: NODES,
    interaction: 'show-nodes',
    answers: (nodes: { target: string; joinedAt: string | null }[]) => {
      expect(nodes.map(({ target }) => target)).toEqual(['laptop', 'platform', 'spare']);
      expect(nodes[2].joinedAt).toBeNull();
    },
  },
  {
    op: NODE_LIST,
    state: NONE,
    interaction: 'show-nodes',
    answers: (nodes: unknown[]) => expect(nodes).toEqual([]),
  },
  {
    op: NODE_NAMES,
    state: NODES,
    interaction: 'find-text-references',
    // Rows of one shape: the mock answers each with the first one's name.
    answers: (nodes: unknown[]) => {
      expect(nodes).toHaveLength(3);
      expect(nodes[0]).toEqual({ target: 'laptop' });
    },
  },
  { op: NODE_LIST, state: STRANGER, interaction: 'show-nodes', refused: [403, null] },
  {
    op: NODE_READ,
    state: NODES,
    interaction: 'show-node',
    answers: (node: { target: string; report: { addresses: unknown[] } }) => {
      expect(node.target).toBe('laptop');
      expect(node.report.addresses).toHaveLength(1);
    },
  },
  {
    op: NODE_READ,
    state: DOCKER,
    interaction: 'show-node',
    answers: (node: NodeDetails) =>
      expect(node.capabilities).toEqual({
        gateway: false,
        docker: true,
        dockerSwarm: 'worker',
        dockerReportedAt: '2026-01-01T00:00:00Z',
        kvm: false,
        architecture: 'amd64',
      }),
  },
  {
    op: NODE_READ,
    state: NOT_JOINED,
    interaction: 'show-node',
    answers: (node: { report: null }) => expect(node.report).toBeNull(),
  },
  { op: NODE_READ, state: UNKNOWN, interaction: 'show-node', refused: [404, 'unknown-node'] },
  { op: NODE_READ, state: STRANGER, interaction: 'show-node', refused: [403, null] },
  {
    op: NODE_PATHS,
    state: NODES,
    interaction: 'show-node-paths',
    answers: ([path]: { way: string; problem: string }[]) => {
      expect(path.way).toBe('gateway');
      expect(path.problem).toBe('no answer from 192.168.1.5:27812');
    },
  },
  { op: NODE_PATHS, state: UNKNOWN, interaction: 'show-node-paths', refused: [404, null] },
  {
    op: NODE_RESOURCES,
    state: RESOURCES,
    interaction: 'show-node-resources',
    answers: (nodes: NodeResourcesEntry[]) => {
      expect(nodes.map(({ state }) => state)).toEqual(['current', 'out-of-date', 'missing']);
      expect(nodes[0].cpu).toEqual({ cores: 4, busyPercent: 12.5 });
      expect(nodes[0].fileSystems).toHaveLength(2);
      expect(nodes[0].load?.waiting?.ioPercent).toBe(93.4);
      expect(nodes[0].containerMemory?.consumers).toHaveLength(2);
      expect(nodes[0].containerMemory?.consumers[0]).toEqual({
        consumer: 'qits-release',
        limitsBytes: 2147483648,
        usedBytes: 1073741824,
        allottedBytes: 2473453158,
      });
      expect(nodes[1].load).toBeNull();
      expect(nodes[1].cpu?.busyPercent).toBeNull();
      expect(nodes[1].containerMemory?.consumers).toEqual([]);
      expect(nodes[2].memory).toBeNull();
    },
  },
  {
    op: NODE_RESOURCES,
    state: RESOURCES,
    interaction: 'show-nodes-usage',
    answers: (nodes: NodeResourcesEntry[]) => {
      expect(nodes.map(({ target }) => target)).toEqual(['laptop', 'platform', 'spare']);
      expect(busiestCpu(nodes.map((node) => resourcesView(node, 0)))).toBe(17);
      expect(nodes[0].containerMemory?.consumers).toHaveLength(2);
    },
  },
  {
    op: DIRECT_LIST,
    state: NODES,
    interaction: 'show-direct-connections',
    answers: ([direct]: { address: string; adminOnly: boolean }[]) => {
      expect(direct.address).toBe('192.168.1.5');
      expect(direct.adminOnly).toBe(false);
    },
  },
  {
    op: DIRECT_LIST,
    state: NONE,
    interaction: 'show-direct-connections',
    answers: (directs: unknown[]) => expect(directs).toEqual([]),
  },
  {
    op: DIRECT_PUT,
    state: NODES,
    interaction: 'connect-nodes-directly',
    answers: (direct: { caller: { target: string } }) =>
      expect(direct.caller.target).toBe('laptop'),
  },
  {
    op: DIRECT_PUT,
    state: AGENT,
    interaction: 'connect-nodes-directly',
    refused: [409, 'address-not-reported'],
  },
  {
    op: DIRECT_PUT,
    state: ADMINS_DIRECT,
    interaction: 'connect-nodes-directly',
    refused: [409, 'admin-only'],
  },
  {
    op: DIRECT_PUT,
    state: WRONG,
    interaction: 'connect-nodes-directly',
    refused: [400, 'invalid-request'],
  },
  {
    op: DIRECT_PUT,
    state: UNKNOWN,
    interaction: 'connect-nodes-directly',
    refused: [404, 'unknown-node'],
  },
  { op: DIRECT_PUT, state: STRANGER, interaction: 'connect-nodes-directly', refused: [403, null] },
  { op: DIRECT_DELETE, state: NODES, interaction: 'delete-direct-connection' },
  {
    op: DIRECT_DELETE,
    state: NO_DIRECT,
    interaction: 'delete-direct-connection',
    refused: [404, 'no-direct-connection'],
  },
  {
    op: DIRECT_DELETE,
    state: ADMINS_DIRECT,
    interaction: 'delete-direct-connection',
    refused: [409, 'admin-only'],
  },
  {
    op: SUGGESTION_LIST,
    state: SUGGESTED,
    interaction: 'show-node-suggestions',
    answers: ([suggestion]: { state: string; roundTripMicros: number }[]) => {
      expect(suggestion.state).toBe('open');
      expect(suggestion.roundTripMicros).toBe(850);
    },
  },
  {
    op: SUGGESTION_LIST,
    state: DECIDED,
    interaction: 'show-node-suggestions',
    answers: ([suggestion]: { state: string }[]) => expect(suggestion.state).toBe('accepted'),
  },
  {
    op: SUGGESTION_LIST,
    state: NONE,
    interaction: 'show-node-suggestions',
    answers: (suggestions: unknown[]) => expect(suggestions).toEqual([]),
  },
  {
    op: SUGGESTION_ACCEPT,
    state: SUGGESTED,
    interaction: 'accept-node-suggestion',
    answers: (direct: { callee: { target: string } }) => expect(direct.callee.target).toBe('nas'),
  },
  {
    op: SUGGESTION_ACCEPT,
    state: DECIDED,
    interaction: 'accept-node-suggestion',
    refused: [409, 'suggestion-not-open'],
  },
  {
    op: SUGGESTION_ACCEPT,
    state: NO_SUGGESTION,
    interaction: 'accept-node-suggestion',
    refused: [404, 'unknown-suggestion'],
  },
  {
    op: SUGGESTION_DISMISS,
    state: SUGGESTED,
    interaction: 'dismiss-node-suggestion',
    answers: (suggestion: { state: string }) => expect(suggestion.state).toBe('dismissed'),
  },
  {
    op: SUGGESTION_DISMISS,
    state: DECIDED,
    interaction: 'dismiss-node-suggestion',
    refused: [409, 'suggestion-not-open'],
  },
  {
    op: SUGGESTION_DISMISS,
    state: NO_SUGGESTION,
    interaction: 'dismiss-node-suggestion',
    refused: [404, 'unknown-suggestion'],
  },
  ...(
    [
      [ALLOWED_PORTS_PUT, 'edit-node-ports'],
      [PUBLIC_ADDRESSES_PUT, 'edit-node-public-addresses'],
      [MEMORY_LIMIT_PUT, 'edit-node-memory-limit'],
      [USABLE_MEMORY_PUT, 'edit-node-usable-memory'],
    ] as const
  ).flatMap(([op, interaction]): Case[] => [
    {
      op,
      state: NODES,
      interaction,
      answers: (node: { target: string }) => expect(node.target).toBe('laptop'),
    },
    { op, state: WRONG, interaction, refused: [400, 'invalid-request'] },
    { op, state: UNKNOWN, interaction, refused: [404, 'unknown-node'] },
    { op, state: AGENT, interaction, refused: [403, null] },
  ]),
  {
    op: USABLE_MEMORY_DELETE,
    state: NODES,
    interaction: 'edit-node-usable-memory',
    answers: (node: { target: string }) => expect(node.target).toBe('laptop'),
  },
  {
    op: USABLE_MEMORY_DELETE,
    state: UNKNOWN,
    interaction: 'edit-node-usable-memory',
    refused: [404, 'unknown-node'],
  },
  {
    op: USABLE_MEMORY_DELETE,
    state: AGENT,
    interaction: 'edit-node-usable-memory',
    refused: [403, null],
  },
  {
    op: ALLOTMENT_LIST,
    state: ALLOTTED,
    interaction: 'show-node-allotments',
    // Rows of one shape: the mock answers each with the first one's values.
    answers: (rows: { service: string; percent: number }[]) => {
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({ service: 'dev-qits-release', percent: 40 });
    },
  },
  {
    op: ALLOTMENT_LIST,
    state: UNKNOWN,
    interaction: 'show-node-allotments',
    refused: [404, 'unknown-node'],
  },
  {
    op: ALLOTMENT_LIST,
    state: STRANGER,
    interaction: 'show-node-allotments',
    refused: [403, null],
  },
  ...(
    [
      [ALLOTMENT_PUT, 'edit-node-allotment'],
      [ALLOTMENT_DELETE, 'edit-node-allotment'],
      [ALLOTMENTS_SWITCH, 'switch-node-allotments'],
    ] as const
  ).flatMap(([op, interaction]): Case[] => [
    { op, state: ALLOTTED, interaction },
    ...(op === ALLOTMENT_DELETE
      ? []
      : [{ op, state: WRONG, interaction, refused: [400, 'invalid-request'] } as const]),
    { op, state: UNKNOWN, interaction, refused: [404, 'unknown-node'] },
    { op, state: AGENT, interaction, refused: [403, null] },
  ]),
  {
    op: PUBLIC_ADDRESSES_PUT,
    state: GATEWAYS,
    interaction: 'edit-node-public-addresses',
    refused: [409, 'too-many-gateways'],
  },
  {
    op: NODE_REMOVE,
    state: NODES,
    interaction: 'remove-node',
    answers: (node: { target: string }) => expect(node.target).toBe('laptop'),
  },
  { op: NODE_REMOVE, state: UNKNOWN, interaction: 'remove-node', refused: [404, 'unknown-node'] },
  { op: NODE_REMOVE, state: AGENT, interaction: 'remove-node', refused: [403, null] },
  // The 200 recording in `nodes, asked by an admin` writes `?leaveBehind=true` into `path` rather
  // than `query`, so no HTTP request matches it in Pact; the 404, 403 and 409 bind the door.
  { op: NODE_DELETE, state: UNKNOWN, interaction: 'delete-node', refused: [404, 'unknown-node'] },
  { op: NODE_DELETE, state: STRANGER, interaction: 'delete-node', refused: [403, null] },
  { op: NODE_DELETE, state: RUNNING, interaction: 'delete-node', refused: [409, 'has-containers'] },
  {
    op: JOIN_TOKEN_CREATE,
    state: NOT_JOINED,
    interaction: 'invite-node',
    answers: (made: { line: string; node: { target: string } }) => {
      // Any line: its form is nodes-control's to choose, the app shows it as it is.
      expect(made.line).not.toBe('');
      expect(made.node.target).toBe('spare');
    },
  },
  {
    op: JOIN_TOKEN_CREATE,
    state: OUTSIDE,
    interaction: 'invite-node',
    answers: (made: { line: string; node: { target: string } }) => {
      expect(made.line).not.toBe('');
      expect(made.node.target).toBe('spare');
    },
  },
  {
    op: JOIN_TOKEN_CREATE,
    state: NO_OUTSIDE,
    interaction: 'invite-node',
    refused: [409, 'outside-unavailable'],
  },
  {
    op: JOIN_TOKEN_CREATE,
    state: TAKEN,
    interaction: 'invite-node',
    refused: [409, 'name-taken'],
  },
  {
    op: JOIN_TOKEN_CREATE,
    state: WRONG,
    interaction: 'invite-node',
    refused: [400, 'invalid-request'],
  },
  {
    op: JOIN_TOKEN_CREATE,
    state: UNKNOWN,
    interaction: 'invite-node',
    refused: [404, 'unknown-node'],
  },
  { op: JOIN_TOKEN_CREATE, state: AGENT, interaction: 'invite-node', refused: [403, null] },
  {
    op: PUBLIC_ENDPOINT_CREATE,
    state: PE_SIGNED,
    interaction: 'add-public-endpoint',
    answers: (made: {
      line?: string;
      pinnedVersion: string;
      node: { target: string; kind: string };
    }) => {
      expect(made.line).toBeTruthy();
      expect(made.pinnedVersion).toBe('2026.1230.150000');
      expect(made.node).toEqual({ target: 'edge-eu', kind: 'public-endpoint' });
    },
  },
  {
    op: PUBLIC_ENDPOINT_CREATE,
    state: PE_NO_OUTSIDE,
    interaction: 'add-public-endpoint',
    refused: [409, 'outside-unavailable'],
  },
  {
    op: PUBLIC_ENDPOINT_CREATE,
    state: PE_GATEWAYS,
    interaction: 'add-public-endpoint',
    refused: [409, 'too-many-gateways'],
  },
  {
    op: PUBLIC_ENDPOINT_CREATE,
    state: PE_UNAVAILABLE,
    interaction: 'add-public-endpoint',
    refused: [503, 'unavailable'],
  },
  {
    op: PUBLIC_ENDPOINT_CREATE,
    state: PE_NO_ROLE,
    interaction: 'add-public-endpoint',
    refused: [403, null],
  },
  {
    op: CONTAINER_LIST,
    state: NO_NODE,
    interaction: 'show-node-containers',
    refused: [404, 'unknown-node'],
  },
  {
    op: CONTAINER_LIST,
    state: CONTAINER_STRANGER,
    interaction: 'show-node-containers',
    refused: [403, null],
  },
  {
    op: CONTAINER_READ,
    state: RUNNING,
    interaction: 'inspect-node-container',
    answers: (container: ContainerInspect) =>
      // Docker's own document, shown as it is.
      expect(container.inspect).toMatchObject({ State: { Status: 'running' } }),
  },
  {
    op: CONTAINER_READ,
    state: NO_CONTAINER,
    interaction: 'inspect-node-container',
    refused: [404, 'unknown-container'],
  },
  {
    op: CONTAINER_READ,
    state: CONTAINER_STRANGER,
    interaction: 'inspect-node-container',
    refused: [403, null],
  },
  {
    op: CONTAINER_START,
    state: STOPPED,
    interaction: 'start-node-container',
    answers: (container: { state: string }) => expect(container.state).toBe('waiting'),
  },
  {
    op: CONTAINER_START,
    state: FULL,
    interaction: 'start-node-container',
    refused: [409, 'no-space'],
  },
  {
    op: CONTAINER_START,
    state: AWAY_NODE,
    interaction: 'start-node-container',
    refused: [409, 'node-unfit'],
  },
  {
    op: CONTAINER_START,
    state: GIVEN_UP,
    interaction: 'start-node-container',
    refused: [409, 'ended'],
  },
  {
    op: CONTAINER_START,
    state: NO_CONTAINER,
    interaction: 'start-node-container',
    refused: [404, 'unknown-container'],
  },
  {
    op: CONTAINER_START,
    state: CONTAINER_STRANGER,
    interaction: 'start-node-container',
    refused: [403, null],
  },
  {
    op: CONTAINER_STOP,
    state: RUNNING,
    interaction: 'stop-node-container',
    answers: (container: { state: string }) => expect(container.state).toBe('stopping'),
  },
  {
    op: CONTAINER_STOP,
    state: GIVEN_UP,
    interaction: 'stop-node-container',
    refused: [409, 'ended'],
  },
  {
    op: CONTAINER_STOP,
    state: CONTAINER_STRANGER,
    interaction: 'stop-node-container',
    refused: [403, null],
  },
  { op: CONTAINER_GIVE_UP, state: RUNNING, interaction: 'give-up-node-container' },
  { op: CONTAINER_GIVE_UP, state: UNHEARD, interaction: 'give-up-node-container' },
  {
    op: CONTAINER_GIVE_UP,
    state: NO_CONTAINER,
    interaction: 'give-up-node-container',
    refused: [404, 'unknown-container'],
  },
  {
    op: CONTAINER_GIVE_UP,
    state: CONTAINER_STRANGER,
    interaction: 'give-up-node-container',
    refused: [403, null],
  },
  {
    op: NODE_CLEANUP,
    state: CLEANED,
    interaction: 'show-node-cleanup',
    answers: ({ removed, removals }: NodeCleanupAnswer) => {
      expect(removed).toBe(3);
      // The mock answers one row of each shape: with and without a size, and with a problem.
      expect(removals.map(({ problem }) => problem === null)).toContain(true);
      expect(removals.map(({ problem }) => problem === null)).toContain(false);
    },
  },
  {
    op: NODE_CLEANUP,
    state: NODES,
    interaction: 'show-node-cleanup',
    answers: ({ lookedAt, removals }: NodeCleanupAnswer) => {
      expect(lookedAt).toBeNull();
      expect(removals).toEqual([]);
    },
  },
  {
    op: NODE_CLEANUP,
    state: UNKNOWN,
    interaction: 'show-node-cleanup',
    refused: [404, 'unknown-node'],
  },
  { op: NODE_CLEANUP, state: STRANGER, interaction: 'show-node-cleanup', refused: [403, null] },
  {
    op: NODE_READ,
    state: MAINTAINED,
    interaction: 'show-node',
    answers: ({ maintenance }: NodeDetails) => expect(maintenance?.reason).toBe('kernel upgrade'),
  },
  {
    op: NODE_READ,
    state: UNWELL,
    interaction: 'show-node',
    answers: ({ health }: NodeDetails) => expect(health?.reason).toContain('has 3 GiB free'),
  },
  {
    op: NODE_MAINTENANCE,
    state: MAINTAINED,
    interaction: 'show-node-maintenance',
    answers: ({ window, schedules, stopped }: NodeMaintenanceAnswer) => {
      expect(window?.holds).toBe(true);
      expect(schedules).toHaveLength(1);
      expect(stopped).toHaveLength(1);
    },
  },
  {
    op: NODE_MAINTENANCE,
    state: UNKNOWN,
    interaction: 'show-node-maintenance',
    refused: [404, 'unknown-node'],
  },
  {
    op: NODE_MAINTENANCE,
    state: STRANGER,
    interaction: 'show-node-maintenance',
    refused: [403, null],
  },
  { op: NODE_MAINTENANCE_PUT, state: MAINTAINED, interaction: 'set-node-maintenance' },
  {
    op: NODE_MAINTENANCE_END,
    state: MAINTAINED,
    interaction: 'end-node-maintenance',
    answers: ({ running }: Pick<NodeMaintenanceAnswer, 'running'>) =>
      expect(running).toHaveLength(1),
  },
  {
    op: MAINTENANCE_SCHEDULE_ADD,
    state: MAINTAINED,
    interaction: 'add-node-maintenance-schedule',
  },
  {
    op: MAINTENANCE_SCHEDULE_REMOVE,
    state: MAINTAINED,
    interaction: 'remove-node-maintenance-schedule',
  },
  {
    op: MAINTENANCE_OCCURRENCE_END,
    state: RECURRING_HOLDS,
    interaction: 'end-node-maintenance-occurrence',
    answers: ({ schedules: [window] }: Pick<NodeMaintenanceAnswer, 'schedules'>) => {
      expect(window.holds).toBe(false);
      expect(window.endedAt).not.toBeNull();
    },
  },
  {
    op: MAINTENANCE_OCCURRENCE_END,
    state: THIS_OCCURRENCE,
    interaction: 'end-node-maintenance-occurrence',
    answers: ({ schedules: [window] }: Pick<NodeMaintenanceAnswer, 'schedules'>) =>
      expect(window.startedAt).not.toBeNull(),
  },
  {
    op: MAINTENANCE_OCCURRENCE_END,
    state: OCCURRENCE_BEFORE,
    interaction: 'end-node-maintenance-occurrence',
    refused: [409, 'other-occurrence'],
  },
  {
    op: MAINTENANCE_OCCURRENCE_END,
    state: MAINTAINED,
    interaction: 'end-node-maintenance-occurrence',
    refused: [409, 'not-holding'],
  },
  ...(
    [
      [NODE_MAINTENANCE_PUT, 'set-node-maintenance', [400, 'invalid-request']],
      [NODE_MAINTENANCE_END, 'end-node-maintenance', null],
      [MAINTENANCE_SCHEDULE_ADD, 'add-node-maintenance-schedule', [400, 'invalid-request']],
      [MAINTENANCE_SCHEDULE_REMOVE, 'remove-node-maintenance-schedule', [404, 'unknown-schedule']],
      [MAINTENANCE_OCCURRENCE_END, 'end-node-maintenance-occurrence', [404, 'unknown-schedule']],
    ] as const
  ).flatMap(([op, interaction, wrong]): Case[] => [
    ...(wrong ? [{ op, state: WRONG, interaction, refused: wrong }] : []),
    { op, state: UNKNOWN, interaction, refused: [404, 'unknown-node'] },
    { op, state: AGENT, interaction, refused: [403, null] },
  ]),
  {
    op: ORPHAN_LIST,
    state: GIVEN_UP,
    interaction: 'show-node-orphans',
    answers: ([orphan]: OrphanEntry[]) => {
      expect(orphan.kind).toBe('volume');
      expect(orphan.node.target).toBe('laptop');
      expect(orphan.deleteAt).not.toBeNull();
    },
  },
  {
    op: ORPHAN_LIST,
    state: ORPHAN,
    interaction: 'show-node-orphans',
    answers: ([orphan]: OrphanEntry[]) => expect(orphan.deleteAt).toBeNull(),
  },
  {
    op: ORPHAN_LIST,
    state: DOCKER,
    interaction: 'show-node-orphans',
    answers: (orphans: unknown[]) => expect(orphans).toEqual([]),
  },
  {
    op: ORPHAN_LIST,
    state: CONTAINER_STRANGER,
    interaction: 'show-node-orphans',
    refused: [403, null],
  },
  {
    op: ORPHAN_LIST,
    state: SERVICE_ORPHAN,
    interaction: 'show-node-orphans',
    answers: ([orphan]: OrphanEntry[]) => {
      expect(orphan.kind).toBe('service');
      expect(orphan.state).toBe('running');
    },
  },
  {
    op: ORPHAN_REMOVE,
    state: SERVICE_ORPHAN,
    interaction: 'remove-node-orphan',
    answers: (orphan: { state: string }) => expect(orphan.state).toBe('removing'),
  },
  {
    op: NODE_SWARM_ROLES,
    state: NODES,
    interaction: 'list-node-services',
    answers: (nodes: NodeSwarmRole[]) => expect(nodes).toHaveLength(3),
  },
  {
    op: NODE_SWARM_ROLES,
    state: MAINTAINED,
    interaction: 'list-node-services',
    answers: (nodes: NodeSwarmRole[]) => {
      expect(nodes).toHaveLength(3);
      expect(nodes[0].capabilities.dockerSwarm).toBe('worker');
    },
  },
  ...[NO_SERVICES, AWAY_SWARM, UNMANAGED].map((state): Case => ({
    op: SWARM_LIST,
    state,
    interaction: 'list-node-services',
    answers: ([swarm]: SwarmEntry[]) => {
      expect(swarm.actingManager?.target).toBe('laptop');
      expect(swarm.away).toBe(state === AWAY_SWARM);
      expect(swarm.unmanaged).toHaveLength(state === UNMANAGED ? 1 : 0);
    },
  })),
  {
    op: SWARM_LIST,
    state: NO_SWARM,
    interaction: 'list-node-services',
    answers: (swarms: unknown[]) => expect(swarms).toEqual([]),
  },
  {
    op: SWARM_LIST,
    state: SERVICE_STRANGER,
    interaction: 'list-node-services',
    refused: [403, null],
  },
  ...[HEALTHY_SERVICE, AWAY_SWARM].map((state): Case => ({
    op: SWARM_STATES,
    state,
    interaction: 'show-node-service',
    answers: ([swarm]: { away: boolean }[]) => expect(swarm.away).toBe(state === AWAY_SWARM),
  })),
  {
    op: SERVICE_LIST,
    state: NO_SERVICES,
    interaction: 'list-node-services',
    answers: (services: unknown[]) => expect(services).toEqual([]),
  },
  ...(
    [
      [UPDATING, 'updating', 'pending'],
      [ROLLED_BACK, 'running', 'rolled-back'],
      [TAKEN_OVER, 'running', 'healthy'],
      [AWAY_SWARM, 'swarm-away', 'healthy'],
    ] as const
  ).map(([state, stands, outcome]): Case => ({
    op: SERVICE_LIST,
    state,
    interaction: 'list-node-services',
    answers: ([service]: ServiceEntry[]) => {
      expect(service.state).toBe(stands);
      expect(service.result?.outcome).toBe(outcome);
      expect(service.live?.networks).toEqual([{ name: 'example-net', address: '10.231.0.7' }]);
    },
  })),
  {
    op: SERVICE_LIST,
    state: SERVICE_STRANGER,
    interaction: 'list-node-services',
    refused: [403, null],
  },
  {
    op: SERVICE_NAMES,
    state: TAKEN_OVER,
    interaction: 'find-deployed-services',
    answers: ([service]: ServiceName[]) =>
      expect(service).toMatchObject({ name: 'dev-example', consumer: 'qits-deployments' }),
  },
  {
    op: SERVICE_NAMES,
    state: NO_SERVICES,
    interaction: 'find-deployed-services',
    answers: (services: unknown[]) => expect(services).toEqual([]),
  },
  ...(
    [
      [TAKEN_OVER, 'Running'],
      [UPDATING, 'Updating'],
      [AWAY_SWARM, 'Swarm away'],
    ] as const
  ).map(([state, label]): Case => ({
    op: SERVICE_STATES,
    state,
    interaction: 'show-component-facts',
    answers: ([service]: ServiceStanding[]) => expect(serviceChip(service).label).toBe(label),
  })),
  {
    op: SERVICE_STATES,
    state: SERVICE_STRANGER,
    interaction: 'show-component-facts',
    refused: [403, null],
  },
  ...(
    [
      [HEALTHY_SERVICE, 'running', 'healthy'],
      [UPDATING, 'updating', 'pending'],
      [ROLLED_BACK, 'running', 'rolled-back'],
      [IMAGE_MISSING, 'gone', 'failed'],
      [KEPT_TASKS, 'running', 'healthy'],
      [STOPPED_SERVICE, 'stopped', 'healthy'],
      [TAKING_OVER, 'waiting', 'pending'],
      [TAKEN_OVER, 'running', 'healthy'],
      [TAKEOVER_FAILED, 'gone', 'failed'],
      [AWAY_SWARM, 'swarm-away', 'healthy'],
      [PUT_BACK, 'running', 'healthy'],
    ] as const
  ).map(([state, stands, outcome]): Case => ({
    op: SERVICE_READ,
    state,
    interaction: 'show-node-service',
    answers: (service: ServiceDetails) => {
      expect(service.state).toBe(stands);
      expect(service.result?.outcome).toBe(outcome);
      if (state === IMAGE_MISSING || state === TAKING_OVER || state === TAKEOVER_FAILED) {
        expect(service.live ?? null).toBeNull();
      } else {
        expect(service.live?.networks).toEqual([{ name: 'example-net', address: '10.231.0.7' }]);
      }
    },
  })),
  {
    op: SERVICE_READ,
    state: NO_SERVICE,
    interaction: 'show-node-service',
    refused: [404, 'unknown-service'],
  },
  {
    op: SERVICE_READ,
    state: SERVICE_STRANGER,
    interaction: 'show-node-service',
    refused: [403, null],
  },
  ...[HEALTHY_SERVICE, PUT_BACK].map((state): Case => ({
    op: SERVICE_RESULTS,
    state,
    interaction: 'show-node-service-results',
    answers: (results: ServiceResultEntry[]) =>
      expect(results).toHaveLength(state === PUT_BACK ? 3 : 1),
  })),
  {
    op: SERVICE_RESULTS,
    state: NO_SERVICE,
    interaction: 'show-node-service-results',
    refused: [404, 'unknown-service'],
  },
  // Running swarm service logs (nodes-76).
  {
    op: SERVICE_LOGS,
    state: SERVICE_LOGS_OK,
    interaction: 'show-node-service-logs',
    answers: ({ tasks, lines, problem }: ServiceLogsAnswer) => {
      expect(tasks).toHaveLength(1);
      expect(tasks[0].slot).toBe(1);
      expect(lines).toHaveLength(2);
      expect(lines[0].stream).toBe('stdout');
      expect(lines[0].text).toBe('listening on :8080');
      expect(problem).toBeNull();
    },
  },
  ...(
    [
      [SERVICE_STRANGER, 403, null],
      [NO_SERVICE, 404, 'unknown-service'],
      [SERVICE_REMOVED, 409, 'ended'],
      [SERVICE_LOGS_OLD_AGENT, 409, 'agent-too-old'],
      [AWAY_SWARM, 503, 'node-away'],
      [SERVICE_LOGS_TIMEOUT, 504, 'no-answer'],
    ] as const
  ).map(([state, status, code]): Case => ({
    op: SERVICE_LOGS,
    state,
    interaction: 'show-node-service-logs',
    refused: [status, code],
  })),
  {
    op: ORPHAN_REMOVE,
    state: GIVEN_UP,
    interaction: 'remove-node-orphan',
    answers: (orphan: { state: string }) => expect(orphan.state).toBe('removing'),
  },
  {
    op: ORPHAN_REMOVE,
    state: NO_CONTAINER,
    interaction: 'remove-node-orphan',
    refused: [404, 'unknown-orphan'],
  },
  {
    op: ORPHAN_REMOVE,
    state: CONTAINER_STRANGER,
    interaction: 'remove-node-orphan',
    refused: [403, null],
  },
  {
    op: JOIN_TOKEN_REVOKE,
    state: NODES,
    interaction: 'take-back-node-invite',
    answers: (node: { target: string }) => expect(node.target).toBe('laptop'),
  },
  {
    op: JOIN_TOKEN_REVOKE,
    state: UNKNOWN,
    interaction: 'take-back-node-invite',
    refused: [404, 'unknown-node'],
  },
  {
    op: JOIN_TOKEN_REVOKE,
    state: AGENT,
    interaction: 'take-back-node-invite',
    refused: [403, null],
  },
  {
    op: SUBNET_LIST,
    state: TWO_SWARMS,
    interaction: 'show-node-subnets',
    answers: ({ conflicts }: SubnetsAnswer) => {
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0].first.kind).toBe('swarm');
    },
  },
  {
    op: SUBNET_LIST,
    state: CONFLICTING,
    interaction: 'show-node-subnets',
    answers: ({ nodes }: SubnetsAnswer) => expect(nodes).toHaveLength(3),
  },
  ...[WITH_SUBNET, WITHOUT_SUBNET, SWITCHING, SWITCHED, SWITCH_FAILED, NO_DOCKER].map(
    (state): Case => ({
      op: SUBNET_LIST,
      state,
      interaction: 'show-node-subnets',
      answers: ({ nodes }: SubnetsAnswer) => expect(nodes[0].node.target).toBe('laptop'),
    }),
  ),
  {
    op: SUBNET_LIST,
    state: NONE,
    interaction: 'show-node-subnets',
    answers: ({ nodes }: SubnetsAnswer) => expect(nodes).toEqual([]),
  },
  { op: SUBNET_LIST, state: STRANGER, interaction: 'show-node-subnets', refused: [403, null] },
  ...[WITH_SUBNET, WITHOUT_SUBNET].map((state): Case => ({
    op: SWARM_SUBNET_PUT,
    state,
    interaction: 'edit-node-swarm-subnet',
    answers: ({ setting }: SetSubnetAnswer) => expect(setting).not.toBeNull(),
  })),
  {
    op: SWARM_SUBNET_PUT,
    state: CONFLICTING,
    interaction: 'edit-node-swarm-subnet',
    answers: ({ settingConflicts }: SetSubnetAnswer) =>
      expect(settingConflicts[0].second.kind).toBe('network'),
  },
  ...(
    [
      [WRONG, 400, 'invalid-request'],
      [UNKNOWN, 404, 'unknown-node'],
      [TWO_SWARMS, 409, 'in-swarm'],
      [SWITCHING, 409, 'switch-running'],
      [AGENT, 403, null],
      [STRANGER, 403, null],
    ] as const
  ).map(([state, status, code]): Case => ({
    op: SWARM_SUBNET_PUT,
    state,
    interaction: 'edit-node-swarm-subnet',
    refused: [status, code],
  })),
  ...[WITH_SUBNET, SWITCH_FAILED].map((state): Case => ({
    op: NODE_SWARM_CREATE,
    state,
    interaction: 'switch-node-to-swarm',
    answers: (node: { switch: { state: string } }) => expect(node.switch.state).toBe('requested'),
  })),
  ...(
    [
      [UNKNOWN, 404, 'unknown-node'],
      [PLATFORM_HOST, 409, 'platform-host'],
      [TWO_SWARMS, 409, 'in-swarm'],
      [SWITCHING, 409, 'switch-running'],
      [WITHOUT_SUBNET, 409, 'no-subnet'],
      [SUBNET_AWAY, 503, 'node-away'],
      [NO_DOCKER, 409, 'no-docker'],
      [UNREPORTED, 409, 'subnets-unknown'],
      [CONFLICTING, 409, 'subnet-conflict'],
      [AGENT, 403, null],
      [STRANGER, 403, null],
    ] as const
  ).map(([state, status, code]): Case => ({
    op: NODE_SWARM_CREATE,
    state,
    interaction: 'switch-node-to-swarm',
    refused: [status, code],
  })),
  {
    op: DEVICE_LIST,
    state: REMOVED,
    interaction: 'show-devices',
    answers: ({ devices }: { devices: DeviceEntry[] }) => {
      expect(devices[0].name).toBe('phone');
      expect(devices[0].removedAt).not.toBeNull();
    },
  },
  {
    op: DEVICE_LIST,
    state: ADMINS_DEVICES,
    interaction: 'show-devices',
    answers: ({ devices }: { devices: DeviceEntry[] }) => expect(devices[0].removedAt).toBeNull(),
  },
  {
    op: DEVICE_LIST,
    state: NO_DEVICES,
    interaction: 'show-devices',
    answers: ({ devices }: { devices: DeviceEntry[] }) => expect(devices).toEqual([]),
  },
  {
    op: DEVICE_LIST,
    state: PEOPLE_ONLY,
    interaction: 'show-devices',
    refused: [403, 'people-only'],
  },
  {
    op: DEVICE_ENTRANCE,
    state: ENTRANCE,
    interaction: 'show-device-entrance',
    answers: (entrance: DeviceEntranceEntry) => expect(entrance.node?.target).toBe('laptop'),
  },
  {
    op: DEVICE_ENTRANCE,
    state: NO_DEVICES,
    interaction: 'show-device-entrance',
    answers: (entrance: DeviceEntranceEntry) => expect(entrance.node ?? null).toBeNull(),
  },
  {
    op: DEVICE_CREATE,
    state: ENTRANCE,
    interaction: 'add-device',
    answers: (device: { name: string }) => expect(device.name).toBe('tablet'),
  },
  ...(
    [
      [WRONG_DEVICE, 400, 'invalid-request'],
      [NAME_TAKEN, 409, 'name-taken'],
      [REMOVED, 409, 'key-removed'],
      [ANOTHERS, 409, 'key-in-use'],
      [TOO_MANY, 409, 'too-many-devices'],
      [TOO_FAST, 429, 'too-many-additions'],
      [NETWORK_FULL, 503, 'network-full'],
      [PEOPLE_ONLY, 403, 'people-only'],
    ] as const
  ).map(([state, status, code]): Case => ({
    op: DEVICE_CREATE,
    state,
    interaction: 'add-device',
    refused: [status, code],
  })),
  {
    op: DEVICE_CONNECTION,
    state: ENTRANCE,
    interaction: 'show-device-config',
    answers: ({ config }: { config: string }) =>
      expect(config).toContain('PrivateKey = <PRIVATE_KEY>'),
  },
  {
    op: DEVICE_CONNECTION,
    state: DEVICE,
    interaction: 'show-device-config',
    refused: [409, 'no-entrance'],
  },
  ...[DEVICE, REMOVED].map((state): Case => ({
    op: DEVICE_REMOVE,
    state,
    interaction: 'remove-device',
    answers: ({ removedAt }: { removedAt: string }) => expect(removedAt).toBeTruthy(),
  })),
  {
    op: DEVICE_REMOVE,
    state: NO_DEVICES,
    interaction: 'remove-device',
    refused: [404, 'unknown-device'],
  },
  // Mirrors (qits-5792, contract §23).
  {
    op: MIRROR_LIST,
    state: MIRROR_AGENT,
    interaction: 'show-node-mirrors',
    answers: (mirrors: NodeMirrorSummary[]) => {
      expect(mirrors.find((m) => m.node.target === 'laptop')?.reported?.manager).toBe('agent');
    },
  },
  {
    op: MIRROR_LIST,
    state: MIRROR_RUNNER,
    interaction: 'show-node-mirrors',
    answers: (mirrors: NodeMirrorSummary[]) => {
      expect(mirrors.find((m) => m.node.target === 'laptop')?.reported?.manager).toBe('runner');
    },
  },
  {
    op: MIRROR_LIST,
    state: NODES,
    interaction: 'show-node-mirrors',
    answers: (mirrors: NodeMirrorSummary[]) => {
      expect(mirrors.length).toBeGreaterThan(0);
      expect(mirrors[0].reported ?? null).toBeNull();
    },
  },
  {
    op: MIRROR_LIST,
    state: NONE,
    interaction: 'show-node-mirrors',
    answers: (mirrors: NodeMirrorSummary[]) => expect(mirrors).toEqual([]),
  },
  { op: MIRROR_LIST, state: STRANGER, interaction: 'show-node-mirrors', refused: [403, null] },
  {
    op: NODE_MIRROR_READ,
    state: MIRROR_AGENT,
    interaction: 'show-node-mirror',
    answers: (mirror: NodeMirrorDetails) => {
      expect(mirror.manager).toBe('agent');
      expect(mirror.reported?.manager).toBe('agent');
      expect(mirror.serves).toBe(true);
    },
  },
  {
    op: NODE_MIRROR_READ,
    state: MIRROR_RUNNER,
    interaction: 'show-node-mirror',
    answers: (mirror: NodeMirrorDetails) => {
      expect(mirror.manager).toBe('runner');
      expect(mirror.reported?.manager).toBe('runner');
    },
  },
  {
    op: NODE_MIRROR_READ,
    state: NODES,
    interaction: 'show-node-mirror',
    answers: (mirror: NodeMirrorDetails) => expect(mirror.reported ?? null).toBeNull(),
  },
  {
    op: NODE_MIRROR_READ,
    state: UNKNOWN,
    interaction: 'show-node-mirror',
    refused: [404, 'unknown-node'],
  },
  { op: NODE_MIRROR_READ, state: STRANGER, interaction: 'show-node-mirror', refused: [403, null] },
  {
    op: NODE_MIRROR_PUT,
    state: MIRROR_RUNNER,
    interaction: 'switch-node-mirror',
    answers: ({ manager }: { manager: string }) => expect(manager).toBe('agent'),
  },
  {
    op: NODE_MIRROR_PUT,
    state: MIRROR_AGENT,
    interaction: 'switch-node-mirror',
    answers: ({ manager }: { manager: string }) => expect(manager).toBe('runner'),
  },
  ...(
    [
      [NODES, 409, 'no-mirror'],
      [WRONG, 400, 'invalid-request'],
      [UNKNOWN, 404, 'unknown-node'],
      [AGENT, 403, null],
      [STRANGER, 403, null],
    ] as const
  ).map(([state, status, code]): Case => ({
    op: NODE_MIRROR_PUT,
    state,
    interaction: 'switch-node-mirror',
    refused: [status, code],
  })),
  {
    op: NODE_MIRROR_RESET,
    state: MIRROR_AGENT,
    interaction: 'reset-node-mirror',
    answers: ({ resets }: { resets: { git: number } }) => expect(resets.git).toBe(1),
  },
  ...(
    [
      [NODES, 409, 'not-managed'],
      [WRONG, 400, 'invalid-request'],
      [UNKNOWN, 404, 'unknown-node'],
      [AGENT, 403, null],
      [STRANGER, 403, null],
    ] as const
  ).map(([state, status, code]): Case => ({
    op: NODE_MIRROR_RESET,
    state,
    interaction: 'reset-node-mirror',
    refused: [status, code],
  })),
  {
    op: DELETE_MIRROR_RESET,
    state: MIRROR_AGENT,
    interaction: 'cancel-node-mirror-reset',
    answers: ({ resets }: { resets: { git: number } }) => expect(resets.git).toBe(0),
  },
  ...(
    [
      [NODES, 409, 'no-mirror'],
      [WRONG, 400, 'invalid-request'],
      [UNKNOWN, 404, 'unknown-node'],
      [AGENT, 403, null],
      [STRANGER, 403, null],
    ] as const
  ).map(([state, status, code]): Case => ({
    op: DELETE_MIRROR_RESET,
    state,
    interaction: 'cancel-node-mirror-reset',
    refused: [status, code],
  })),
  // Platform-only managed resources on a node (qits-5352, nodes-20).
  {
    op: NODE_IMAGES,
    state: MANAGED,
    interaction: 'show-node-images',
    answers: ({
      images,
    }: {
      images: { repository: string; tag: string; containers: number }[];
    }) => {
      expect(images).toHaveLength(1);
      expect(images[0].repository).toBe('registry.qits.example.org/qits/example');
      expect(images[0].tag).toBe('1');
      expect(images[0].containers).toBe(1);
    },
  },
  { op: NODE_IMAGES, state: STRANGER, interaction: 'show-node-images', refused: [403, null] },
  {
    op: NODE_IMAGES,
    state: UNKNOWN,
    interaction: 'show-node-images',
    refused: [404, 'unknown-node'],
  },
  {
    op: NODE_VOLUMES,
    state: MANAGED,
    interaction: 'show-node-volumes',
    answers: ({ volumes }: { volumes: { name: string; kind: string; unused: boolean }[] }) => {
      expect(volumes).toHaveLength(1);
      expect(volumes[0].kind).toBe('container');
      expect(volumes[0].unused).toBe(false);
    },
  },
  { op: NODE_VOLUMES, state: STRANGER, interaction: 'show-node-volumes', refused: [403, null] },
  {
    op: NODE_VOLUMES,
    state: UNKNOWN,
    interaction: 'show-node-volumes',
    refused: [404, 'unknown-node'],
  },
  {
    op: NODE_CONFIGS,
    state: MANAGED,
    interaction: 'show-node-configs',
    answers: ({ configs }: { configs: { name: string; usedBy: string[] }[] }) => {
      expect(configs).toHaveLength(1);
      expect(configs[0].name).toBe('app-config');
      expect(configs[0].usedBy).toEqual(['dev-qits-example']);
    },
  },
  { op: NODE_CONFIGS, state: STRANGER, interaction: 'show-node-configs', refused: [403, null] },
  {
    op: NODE_CONFIGS,
    state: UNKNOWN,
    interaction: 'show-node-configs',
    refused: [404, 'unknown-node'],
  },
  {
    op: NODE_SECRETS,
    state: MANAGED,
    interaction: 'show-node-secrets',
    answers: ({ secrets }: { secrets: Record<string, unknown>[] }) => {
      expect(secrets.map((secret) => Object.keys(secret))).toEqual([['name'], ['name']]);
      expect(secrets.every((secret) => typeof secret['name'] === 'string' && secret['name'])).toBe(
        true,
      );
    },
  },
  { op: NODE_SECRETS, state: STRANGER, interaction: 'show-node-secrets', refused: [403, null] },
  {
    op: NODE_SECRETS,
    state: UNKNOWN,
    interaction: 'show-node-secrets',
    refused: [404, 'unknown-node'],
  },
  // Terminals on nodes (qits-5352, nodes-20).
  {
    op: OPEN_NODE_TERMINAL,
    state: TERMINAL_READY,
    interaction: 'open-node-terminal',
    answers: ({ id }: { id: string }) => expect(id).toBeTruthy(),
  },
  {
    op: OPEN_NODE_TERMINAL,
    state: TERMINAL_GLANCES,
    interaction: 'open-node-terminal',
    answers: ({ id }: { id: string }) => expect(id).toBeTruthy(),
  },
  ...(
    [
      [TERMINAL_INVALID, 400, 'invalid-request'],
      [STRANGER, 403, null],
      [UNKNOWN, 404, 'unknown-node'],
      [NO_TERMINAL, 404, 'unknown-container'],
      [TERMINAL_OLD_AGENT, 409, 'agent-too-old'],
      [TERMINAL_STOPPED, 409, 'container-not-running'],
      [TERMINAL_LIMIT, 409, 'terminal-limit-reached'],
      [TERMINAL_NO_DOCKER, 503, 'node-away'],
      [TERMINAL_UNAVAILABLE, 503, 'terminal-unavailable'],
    ] as const
  ).map(([state, status, code]): Case => ({
    op: OPEN_NODE_TERMINAL,
    state,
    interaction: 'open-node-terminal',
    refused: [status, code],
  })),
  {
    op: NODE_TERMINAL,
    state: TERMINAL_GLANCES,
    interaction: 'show-node-terminal',
    answers: ({ node, kind }: { node: string; kind: string }) => {
      expect(node).toBe('laptop');
      expect(kind).toBe('GLANCES');
    },
  },
  { op: NODE_TERMINAL, state: STRANGER, interaction: 'show-node-terminal', refused: [403, null] },
  {
    op: NODE_TERMINAL,
    state: NO_TERMINAL,
    interaction: 'show-node-terminal',
    refused: [404, 'unknown-terminal'],
  },
  {
    op: CLOSE_NODE_TERMINAL,
    state: TERMINAL_CLOSE,
    interaction: 'terminate-node-terminal',
  },
  {
    op: CLOSE_NODE_TERMINAL,
    state: STRANGER,
    interaction: 'terminate-node-terminal',
    refused: [403, null],
  },
  {
    op: CLOSE_NODE_TERMINAL,
    state: NO_TERMINAL,
    interaction: 'terminate-node-terminal',
    refused: [404, 'unknown-terminal'],
  },
  {
    op: BACKUP_READ,
    state: BACKUP_CONFIGURED,
    interaction: 'show-node-backup',
    answers: (config: BackupConfigAnswer) => {
      expect(config.backupHost?.target).toBe('laptop');
      expect(config.backupHost?.url).toBe('https://laptop.nodes.example.org/');
      expect(config.restoreTestNodes).toHaveLength(1);
    },
  },
  {
    op: BACKUP_READ,
    state: BACKUP_NO_ROLE,
    interaction: 'show-node-backup',
    refused: [403, null],
  },
  {
    op: BACKUP_STORE_PUT,
    state: BACKUP_READY,
    interaction: 'toggle-node-backup-store',
    answers: ({ target }: { target: string }) => expect(target).toBe('laptop'),
  },
  ...(
    [
      [BACKUP_INVALID, 400, 'invalid-request'],
      [BACKUP_NO_ROLE, 403, null],
      [BACKUP_UNKNOWN, 404, 'unknown-node'],
      [BACKUP_CONFIGURED, 409, 'backup-host-conflict'],
      [BACKUP_PORT_443, 409, 'port-443-in-use'],
      [BACKUP_NO_DOCKER, 409, 'no-docker'],
      [PE_UNPINNED, 409, 'public-endpoint-unsupported'],
    ] as const
  ).map(([state, status, code]): Case => ({
    op: BACKUP_STORE_PUT,
    state,
    interaction: 'toggle-node-backup-store',
    refused: [status, code],
  })),
  {
    op: RESTORE_TEST_PUT,
    state: BACKUP_READY,
    interaction: 'toggle-node-restore-test',
    answers: ({ target }: { target: string }) => expect(target).toBe('laptop'),
  },
  ...(
    [
      [BACKUP_INVALID, 400, 'invalid-request'],
      [BACKUP_NO_ROLE, 403, null],
      [BACKUP_UNKNOWN, 404, 'unknown-node'],
      [BACKUP_NO_DOCKER, 409, 'no-docker'],
      [PE_UNPINNED, 409, 'public-endpoint-unsupported'],
    ] as const
  ).map(([state, status, code]): Case => ({
    op: RESTORE_TEST_PUT,
    state,
    interaction: 'toggle-node-restore-test',
    refused: [status, code],
  })),
];

describe('qits-landing-app → nodes-control-goservice pact: the Nodes pages’ operations', () => {
  afterAll(() => {
    nodesClient.setConfig({ baseUrl: '' });
    try {
      assertPactFile(join(dir, `${CONSUMER}-${PROVIDER}.json`), COMMITTED, 'QITS_GOLDEN_UPDATE');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('binds every operation the pages use, each to this provider', () => {
    const declared = Object.values(operations) as AnyOperation[];
    expect(new Set(CASES.map(({ op }) => op.operationId))).toEqual(
      new Set(declared.map(({ operationId }) => operationId)),
    );
    for (const { provider } of declared) expect(provider).toBe(PROVIDER);
  });

  it.each(
    CASES.map((each) => [`${each.interaction}: ${each.op.operationId}, ${each.state}`, each]),
  )('%s', (_, { op, state, interaction, answers, refused }: Case) => {
    signInAs(masters, state, op.operationId);
    const [status, code] = refused ?? [undefined, null];
    // A target that has not joined has no report; the fields of one are bound in another state.
    const read =
      state === NOT_JOINED && op === NODE_READ
        ? [...heldBy(masters, state, op.operationId, op.consumes), 'report']
        : !refused && PARTLY_RECORDED.has(op.operationId)
          ? // Without a removal, a swarm, a setting, a switch, a device or an entrance, their fields are bound in
            // another state.
            heldBy(masters, state, op.operationId, op.consumes)
          : op.consumes;
    return addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state,
      operationId: op.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction },
      // A read's refusal is told by its status; a 403 has no body. Of a switch's refusals only
      // `subnet-conflict` has `conflicts`.
      consumes: refused
        ? code === null
          ? []
          : op === NODE_SWARM_CREATE
            ? heldBy(masters, state, op.operationId, op.errorConsumes ?? [])
            : (op.errorConsumes ?? [])
        : read,
    }).executeTest(async (server) => {
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideHttpClient(withFetch(), withInterceptors([stateBearer])),
          provideHeyApiClient(nodesClient),
        ],
      });
      nodesClient.setConfig({ baseUrl: server.url });
      const { data, error, response } = await TestBed.runInInjectionContext(() =>
        op.fetch(paramsOf(op, state)),
      );
      if (refused) {
        expect(data).toBeUndefined();
        expect(response?.status).toBe(status);
        if (code !== null) expect(error?.code).toBe(code);
      } else {
        expect(error).toBeUndefined();
        answers?.(data as never);
      }
    });
  });
});
