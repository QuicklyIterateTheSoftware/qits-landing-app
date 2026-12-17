import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as systemClient } from '../../api/system/client.gen';
import { provideHeyApiClient } from '../../api/system/client/client.gen';
import { addGoldenInteraction, assertPactPart } from '@qits/angular/testing';
import { isRecorded, systemGoldenMasters as masters } from '../../../testing/golden-masters';
import { swarmServiceState } from './swarm-service-state';
import {
  SWARM_CONFIG,
  SWARM_CONFIG_LIST,
  SWARM_NODE,
  SWARM_NODE_LIST,
  SWARM_NODE_TASKS,
  SWARM_SECRET_LIST,
  SWARM_SERVICE_LIST,
  SWARM_SERVICE_STATES,
} from './swarm.operations';

/**
 * The swarm's part of qits-landing-app's pact with qits-system-goservice (qits-2344,
 * `swarm.operations.ts`), in `pacts/qits-landing-app_qits-system-goservice.json` — the same file
 * `targets.operations.pact.spec.ts` owns the targets' operation of (`assertPactPart`).
 *
 * The System section's services page lists the swarm's services (`show-swarm-services`): in "a
 * single-node swarm" (two replicated services, each `1/1`), and in "a swarm running no services"
 * (`[]`), which skips itself until the `@qits/system-golden-masters` pin records it. Its nodes page
 * lists the swarm's nodes (`show-swarm-nodes`, qits-2346): in "a single-node swarm" (one node, the
 * manager and Leader qits-system runs on), and in "a swarm listing no nodes" (`[]`), which skips
 * itself the same way. A node's page reads the node and its tasks (`show-swarm-node`, qits-2347):
 * in "a single-node swarm" (the node with two labels, `self`, and two tasks, the second Failed and
 * shut down with its error), in "a swarm node running no tasks" (the same node, its tasks `[]`)
 * and in "no such swarm node" (both 404s, binding the status only: the page reads nothing of the
 * body). They skip themselves until the `@qits/system-golden-masters` pin records the node's
 * tasks. Its configs page lists the swarm's configs (`show-swarm-configs`,
 * qits-2348): in "a single-node swarm" (one config with one label), and in "a swarm holding no
 * configs" (`[]`), which skips itself the same way. A config's page reads the config
 * (`show-swarm-config`, qits-2349): in "a single-node swarm" (`qits-edge-vhosts`, one label, its
 * data as text, `binary: false`), "a swarm config holding no data" (`data: ""`, `binary: false`,
 * no labels), "a swarm config holding binary data" (`data: ""`, `binary: true`) and "no such swarm
 * config" (a 404, binding the status only: the page reads nothing of the body). Its secrets page lists the swarm's secrets with
 * the services that use them (`show-swarm-secrets`, qits-2350): in "a single-node swarm" (two
 * secrets, one used by `dev-qits-artifacts`, one by none), and in "a swarm holding no secrets"
 * (`[]`). Each test runs the operation's own `fetch`; the interaction's `operationId` and
 * `consumes` are the operation's.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-system-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

/** The operations this spec owns in that file. */
const OPERATIONS = [
  'listSwarmServices',
  'listSwarmNodes',
  'getSwarmNode',
  'listSwarmNodeTasks',
  'listSwarmConfigs',
  'getSwarmConfig',
  'listSwarmSecrets',
];

const SWARM = 'a single-node swarm';
const EMPTY_SWARM = 'a swarm running no services';
const NO_NODES = 'a swarm listing no nodes';
const NO_CONFIGS = 'a swarm holding no configs';
const NO_NODE_TASKS = 'a swarm node running no tasks';
const NO_SUCH_NODE = 'no such swarm node';

/** The node `state` recorded its read for (its `nodeId`), as the page addresses it. */
const nodeOf = (state: string, operationId: string) => ({
  path: { id: masters.operation(state, operationId).params['nodeId'] },
});

/**
 * Whether the pin records a node's page: its tasks door is the newest of what the page reads (an
 * older pin records `getSwarmNode` without `self`, in the detail's own lowercase vocabulary).
 */
const NODE_RECORDED = isRecorded(SWARM, 'listSwarmNodeTasks', masters);

/** The interaction of a node page's read `operationId` in `state`, binding `consumes`. */
const givenNode = (state: string, operationId: string, consumes: readonly string[]) =>
  addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-swarm-node' },
    consumes,
  });

const NO_SECRETS = 'a swarm holding no secrets';

const EMPTY_CONFIG = 'a swarm config holding no data';
const BINARY_CONFIG = 'a swarm config holding binary data';
const NO_SUCH_CONFIG = 'no such swarm config';

/** The config `state` recorded its read for (its `configId`), as the page addresses it. */
const configOf = (state: string) => ({
  path: { id: masters.operation(state, SWARM_CONFIG.operationId).params['configId'] },
});

/** The interaction of a config page's read in `state`, binding `consumes`. */
const givenConfig = (state: string, consumes: readonly string[]) =>
  addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: SWARM_CONFIG.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-swarm-config' },
    consumes,
  });

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-swarm-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(systemClient),
    ],
  });
  systemClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-system-goservice pact: the swarm', () => {
  afterAll(() => {
    systemClient.setConfig({ baseUrl: '' });
    try {
      assertPactPart(
        join(dir, `${CONSUMER}-${PROVIDER}.json`),
        COMMITTED,
        OPERATIONS,
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('declares the provider this spec binds', () => {
    expect(SWARM_SERVICE_LIST.provider).toBe(PROVIDER);
    expect(SWARM_NODE_LIST.provider).toBe(PROVIDER);
    expect(SWARM_NODE.provider).toBe(PROVIDER);
    expect(SWARM_NODE_TASKS.provider).toBe(PROVIDER);
    expect(SWARM_CONFIG_LIST.provider).toBe(PROVIDER);
    expect(SWARM_CONFIG.provider).toBe(PROVIDER);
  });

  it('show-swarm-services: the page lists the swarm’s services, each with its replicas', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: SWARM,
      operationId: SWARM_SERVICE_LIST.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-swarm-services' },
      consumes: SWARM_SERVICE_LIST.consumes,
    }).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => SWARM_SERVICE_LIST.fetch({}));
      expect(error).toBeUndefined();
      // The mock answers each row with the recording's first by type: two rows, `1/1` each.
      const services = data ?? [];
      expect(services).toHaveLength(2);
      expect(services.map((service) => swarmServiceState(service.replicas).label)).toEqual([
        'Running',
        'Running',
      ]);
    }));

  it.skipIf(!isRecorded(EMPTY_SWARM, OPERATIONS[0], masters))(
    'show-swarm-services: an empty swarm lists no services',
    () =>
      addGoldenInteraction(pact, masters, {
        provider: PROVIDER,
        state: EMPTY_SWARM,
        operationId: SWARM_SERVICE_LIST.operationId,
        trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-swarm-services' },
        consumes: SWARM_SERVICE_LIST.consumes,
      }).executeTest(async (server) => {
        const { data, error } = await at(server.url, () => SWARM_SERVICE_LIST.fetch({}));
        expect(error).toBeUndefined();
        expect(data).toEqual([]);
      }),
  );

  it('show-component-facts: each service’s name and replicas, for a tile’s deployment state', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: SWARM,
      operationId: SWARM_SERVICE_STATES.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-component-facts' },
      consumes: SWARM_SERVICE_STATES.consumes,
    }).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => SWARM_SERVICE_STATES.fetch({}));
      expect(error).toBeUndefined();
      const services = data ?? [];
      expect(services.every((service) => !!service.name)).toBe(true);
      expect(services.map((service) => swarmServiceState(service.replicas).label)).toContain(
        'Running',
      );
    }));

  it('show-swarm-nodes: the page lists the swarm’s nodes, the one qits-system runs on marked', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: SWARM,
      operationId: SWARM_NODE_LIST.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-swarm-nodes' },
      consumes: SWARM_NODE_LIST.consumes,
    }).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => SWARM_NODE_LIST.fetch({}));
      expect(error).toBeUndefined();
      const nodes = data ?? [];
      expect(nodes).toHaveLength(1);
      expect(nodes[0].self).toBe(true);
      expect(nodes[0].role).toBe('manager');
    }));

  it.skipIf(!isRecorded(NO_NODES, 'listSwarmNodes', masters))(
    'show-swarm-nodes: a manager listing no nodes lists none',
    () =>
      addGoldenInteraction(pact, masters, {
        provider: PROVIDER,
        state: NO_NODES,
        operationId: SWARM_NODE_LIST.operationId,
        trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-swarm-nodes' },
        consumes: SWARM_NODE_LIST.consumes,
      }).executeTest(async (server) => {
        const { data, error } = await at(server.url, () => SWARM_NODE_LIST.fetch({}));
        expect(error).toBeUndefined();
        expect(data).toEqual([]);
      }),
  );

  it.skipIf(!NODE_RECORDED)(
    'show-swarm-node: a node in the list’s words, with its labels, marked as this node',
    () =>
      givenNode(SWARM, SWARM_NODE.operationId, SWARM_NODE.consumes).executeTest(async (server) => {
        const { data, error } = await at(server.url, () =>
          SWARM_NODE.fetch(nodeOf(SWARM, SWARM_NODE.operationId)),
        );
        expect(error).toBeUndefined();
        expect(data?.hostname).toBe('fake-host');
        expect(data?.status).toBe('Ready');
        expect(data?.availability).toBe('Active');
        expect(data?.self).toBe(true);
        expect(data?.labels).toEqual({ 'qits.edge': 'true', zone: 'fsn1' });
      }),
  );

  it.skipIf(!NODE_RECORDED)('show-swarm-node: the tasks swarm placed on the node', () =>
    givenNode(SWARM, SWARM_NODE_TASKS.operationId, SWARM_NODE_TASKS.consumes).executeTest(
      async (server) => {
        const { data, error } = await at(server.url, () =>
          SWARM_NODE_TASKS.fetch(nodeOf(SWARM, SWARM_NODE_TASKS.operationId)),
        );
        expect(error).toBeUndefined();
        // The mock answers each row with the recording's first by type: two rows, as recorded.
        expect(data).toHaveLength(2);
        expect(data?.[0]?.name).toBeTruthy();
        expect(typeof data?.[0]?.slot).toBe('number');
      },
    ),
  );

  it.skipIf(!isRecorded(NO_NODE_TASKS, 'getSwarmNode', masters))(
    'show-swarm-node: a node running no tasks',
    () =>
      givenNode(NO_NODE_TASKS, SWARM_NODE.operationId, SWARM_NODE.consumes).executeTest(
        async (server) => {
          const { data, error } = await at(server.url, () =>
            SWARM_NODE.fetch(nodeOf(NO_NODE_TASKS, SWARM_NODE.operationId)),
          );
          expect(error).toBeUndefined();
          expect(data?.hostname).toBe('fake-host');
        },
      ),
  );

  it.skipIf(!isRecorded(NO_NODE_TASKS, 'listSwarmNodeTasks', masters))(
    'show-swarm-node: a node running no tasks lists none',
    () =>
      givenNode(NO_NODE_TASKS, SWARM_NODE_TASKS.operationId, SWARM_NODE_TASKS.consumes).executeTest(
        async (server) => {
          const { data, error } = await at(server.url, () =>
            SWARM_NODE_TASKS.fetch(nodeOf(NO_NODE_TASKS, SWARM_NODE_TASKS.operationId)),
          );
          expect(error).toBeUndefined();
          expect(data).toEqual([]);
        },
      ),
  );

  it.skipIf(!isRecorded(NO_SUCH_NODE, 'getSwarmNode', masters))(
    'show-swarm-node: no such node is a 404',
    () =>
      givenNode(NO_SUCH_NODE, SWARM_NODE.operationId, []).executeTest(async (server) => {
        const { data, response } = await at(server.url, () =>
          SWARM_NODE.fetch(nodeOf(NO_SUCH_NODE, SWARM_NODE.operationId)),
        );
        expect(data).toBeUndefined();
        expect(response?.status).toBe(404);
      }),
  );

  it('show-swarm-configs: the page lists the swarm’s configs, each with its labels', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: SWARM,
      operationId: SWARM_CONFIG_LIST.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-swarm-configs' },
      consumes: SWARM_CONFIG_LIST.consumes,
    }).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => SWARM_CONFIG_LIST.fetch({}));
      expect(error).toBeUndefined();
      // Docker's created/updated text is the recording's, whatever it says (a humanized age on
      // real docker): the page shows it as given.
      expect(data).toEqual(masters.body(SWARM, 'listSwarmConfigs'));
      const configs = data ?? [];
      expect(configs).toHaveLength(1);
      expect(Object.keys(configs[0].labels ?? {})).not.toHaveLength(0);
    }));

  it.skipIf(!isRecorded(NO_CONFIGS, 'listSwarmConfigs', masters))(
    'show-swarm-configs: a swarm holding no configs lists none',
    () =>
      addGoldenInteraction(pact, masters, {
        provider: PROVIDER,
        state: NO_CONFIGS,
        operationId: SWARM_CONFIG_LIST.operationId,
        trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-swarm-configs' },
        consumes: SWARM_CONFIG_LIST.consumes,
      }).executeTest(async (server) => {
        const { data, error } = await at(server.url, () => SWARM_CONFIG_LIST.fetch({}));
        expect(error).toBeUndefined();
        expect(data).toEqual([]);
      }),
  );

  it('show-swarm-config: a config with its exact instants, its labels and its data as text', () =>
    givenConfig(SWARM, SWARM_CONFIG.consumes).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => SWARM_CONFIG.fetch(configOf(SWARM)));
      expect(error).toBeUndefined();
      expect(data).toEqual(masters.body(SWARM, 'getSwarmConfig'));
      expect(data?.binary).toBe(false);
      expect(data?.data).not.toBe('');
      expect(Object.keys(data?.labels ?? {})).not.toHaveLength(0);
    }));

  it('show-swarm-config: a config holding no data answers it empty, not binary', () =>
    givenConfig(EMPTY_CONFIG, SWARM_CONFIG.consumes).executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        SWARM_CONFIG.fetch(configOf(EMPTY_CONFIG)),
      );
      expect(error).toBeUndefined();
      expect(data?.data).toBe('');
      expect(data?.binary).toBe(false);
      expect(data?.labels).toEqual({});
    }));

  it('show-swarm-config: a config holding binary data answers no text and says it is binary', () =>
    givenConfig(BINARY_CONFIG, SWARM_CONFIG.consumes).executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        SWARM_CONFIG.fetch(configOf(BINARY_CONFIG)),
      );
      expect(error).toBeUndefined();
      expect(data?.data).toBe('');
      expect(data?.binary).toBe(true);
    }));

  it('show-swarm-config: no such config is a 404', () =>
    givenConfig(NO_SUCH_CONFIG, []).executeTest(async (server) => {
      const { data, response } = await at(server.url, () =>
        SWARM_CONFIG.fetch(configOf(NO_SUCH_CONFIG)),
      );
      expect(data).toBeUndefined();
      expect(response?.status).toBe(404);
    }));

  it('show-swarm-secrets: the page lists the swarm’s secrets, each with the services using it', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: SWARM,
      operationId: SWARM_SECRET_LIST.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-swarm-secrets' },
      consumes: SWARM_SECRET_LIST.consumes,
    }).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => SWARM_SECRET_LIST.fetch({}));
      expect(error).toBeUndefined();
      const secrets = data ?? [];
      expect(secrets).toHaveLength(2);
      // One secret no service uses, one `dev-qits-artifacts` mounts.
      expect(secrets.map((secret) => secret.usedBy?.length)).toEqual([0, 1]);
      // No value: the door answers none, and the page reads none.
      expect(secrets.every((secret) => !('value' in secret))).toBe(true);
    }));

  it('show-swarm-secrets: a swarm holding no secrets lists none', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: NO_SECRETS,
      operationId: SWARM_SECRET_LIST.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-swarm-secrets' },
      consumes: SWARM_SECRET_LIST.consumes,
    }).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => SWARM_SECRET_LIST.fetch({}));
      expect(error).toBeUndefined();
      expect(data).toEqual([]);
    }));
});
