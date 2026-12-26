import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { QitsOperationIdentity } from '@qits/angular';
import { addGoldenInteraction, assertPactFile } from '@qits/angular/testing';
import { client as nodesClient } from '../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../api/nodes/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { heldBy, nodesGoldenMasters as masters } from '../../../testing/golden-masters';
import { signInAs, stateBearer } from '../../../testing/state-bearer';
import type { NodeResourcesEntry } from './nodes.consumes';
import * as operations from './nodes.operations';
import {
  ALLOWED_PORTS_PUT,
  DIRECT_DELETE,
  DIRECT_LIST,
  DIRECT_PUT,
  JOIN_TOKEN_CREATE,
  JOIN_TOKEN_REVOKE,
  MEMORY_LIMIT_PUT,
  NODE_LIST,
  NODE_NAMES,
  NODE_PATHS,
  NODE_READ,
  NODE_REMOVE,
  NODE_RESOURCES,
  PUBLIC_ADDRESSES_PUT,
  SUGGESTION_ACCEPT,
  SUGGESTION_DISMISS,
  SUGGESTION_LIST,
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
const NO_OUTSIDE = 'a service without a public address, asked by an admin for a machine outside';
const UNKNOWN = 'no such target, asked by an admin';
const WRONG = 'nodes, asked by an admin with wrong values';
const GATEWAYS = 'as many gateways as there can be, asked by an admin';
const AWAY = 'a target that is not known here while qits-system is away, asked by an admin';
const NO_DIRECT = 'nodes without a direct connection, asked by an admin';
const AGENT = 'nodes, asked by an agent of the platform';
const RESOURCES = 'the resources of nodes, asked by an agent of the platform';
const ADMINS_DIRECT =
  'a direct connection to an address that nobody reported, asked by an agent of the platform';
const STRANGER = 'nodes, asked by somebody without a role';
const SUGGESTED = 'a suggested direct connection, asked by an admin';
const DECIDED = 'a suggestion that was accepted, asked by an admin';
const NO_SUGGESTION = 'no such suggestion, asked by an admin';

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
  const { node, other, suggestion } = recorded.params;
  const pair = op === DIRECT_PUT || op === DIRECT_DELETE;
  return {
    path: pair ? { caller: node, callee: other } : { node, suggestion },
    ...(recorded.body === undefined ? {} : { body: recorded.body }),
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
      expect(nodes[1].cpu?.busyPercent).toBeNull();
      expect(nodes[2].memory).toBeNull();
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
  {
    op: JOIN_TOKEN_CREATE,
    state: AWAY,
    interaction: 'invite-node',
    refused: [503, 'system-unavailable'],
  },
  { op: JOIN_TOKEN_CREATE, state: AGENT, interaction: 'invite-node', refused: [403, null] },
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
        : op.consumes;
    return addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state,
      operationId: op.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction },
      // A read's refusal is told by its status; a 403 has no body.
      consumes: refused ? (code === null ? [] : (op.errorConsumes ?? [])) : read,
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
