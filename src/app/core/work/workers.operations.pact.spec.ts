import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction } from '@qits/angular/testing';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { projectsGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart } from '../../../testing/pact-part';
import {
  WORK_LOADS,
  WORK_QUEUE,
  WORK_QUEUE_SET,
  WORKER_CREATE,
  WORKER_END,
  WORKER_LIST,
  WORKER_TRANSITION,
} from './workers.operations';

/**
 * The Workers page's part of qits-landing-app's pact with qits-projects-goservice (qits-5552), in the
 * same file as the other operations' (see `src/testing/pact-part.ts`). Each test runs the operation's
 * own `fetch` against a pact mock server that answers with a golden master: `STATE`, where the queue is on
 * and a new worker holds the one item in work, or one of a queue that is off, on trial, or whose worker
 * ends.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-projects-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS = [
  'getWorkQueue',
  'setWorkQueue',
  'listWorkers',
  'listWorkLoads',
  'createWorker',
  'endWorker',
  'transitionWorker',
];
const STATE = 'a queue with an item in work';
const ENDING = 'a queue with a worker that is ending';
const SEVERAL = 'a queue with several harnesses';
const LOW = 'a queue whose quota runs low';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-workers-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` against the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(projectsClient),
    ],
  });
  projectsClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-projects-goservice pact: the workers and their queue', () => {
  afterAll(() => {
    projectsClient.setConfig({ baseUrl: '' });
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
    for (const operation of [
      WORK_QUEUE,
      WORK_QUEUE_SET,
      WORKER_LIST,
      WORK_LOADS,
      WORKER_CREATE,
      WORKER_END,
      WORKER_TRANSITION,
    ]) {
      expect(operation.provider).toBe(PROVIDER);
    }
  });

  it('show-work-queue: the Workers tab shows the queue', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: WORK_QUEUE.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-work-queue' },
      consumes: WORK_QUEUE.consumes,
    }).executeTest(async (server) => {
      const { data } = await at(server.url, () => WORK_QUEUE.fetch({}));
      expect(data?.mode).toBe('ON');
      expect(data?.settings.targetPerWorker).toBe(1);
      expect(data?.settings.maxWorkerWorkspaces).toBe(2);
      expect(data?.workers[0].had).toBe(1);
      expect(data?.heldUp[0].note).toBeTruthy();
    }));

  it.each([
    ['a queue that is off', 'OFF', undefined],
    ['a queue on trial', 'DRY', 'the new worker'],
    [ENDING, 'ON', 'worker-1'],
    [SEVERAL, 'ON', 'worker-1'],
    [LOW, 'ON', 'worker-1'],
  ])('show-work-queue: %s', (state, mode, holder) =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state,
      operationId: WORK_QUEUE.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-work-queue' },
      consumes: WORK_QUEUE.consumes,
      ...(state === SEVERAL ? { lists: { '$.settings.harnesses': 'atLeastOne' } } : {}),
    }).executeTest(async (server) => {
      const { data } = await at(server.url, () => WORK_QUEUE.fetch({}));
      expect(data?.mode).toBe(mode);
      expect(data?.items[0]?.holder).toBe(holder);
    }),
  );

  it('set-work-queue: Save sets the mode and the numbers', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: WORK_QUEUE_SET.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'set-work-queue' },
      consumes: WORK_QUEUE_SET.consumes,
    }).executeTest(async (server) => {
      const { data } = await at(server.url, () =>
        WORK_QUEUE_SET.fetch({
          body: {
            mode: 'DRY',
            perWorker: 12,
            newWorkerAt: 6,
            workersPerWorkspace: 2,
            maxWorkerWorkspaces: 3,
          },
        }),
      );
      expect(data?.settings.perWorker).toBe(12);
      expect(data?.settings.targetPerWorker).toBe(12);
      expect(data?.settings.maxWorkerWorkspaces).toBe(3);
    }));

  it('set-work-queue: Save sets the harnesses of new workers', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: SEVERAL,
      operationId: WORK_QUEUE_SET.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'set-work-queue' },
      consumes: WORK_QUEUE_SET.consumes.filter((path) => !path.startsWith('nextWorker.passedOver')),
    }).executeTest(async (server) => {
      const { data } = await at(server.url, () =>
        WORK_QUEUE_SET.fetch({ body: { harnesses: ['AGY', 'CLAUDE'] } }),
      );
      // The mock server answers each recorded list by its first element.
      expect(data?.settings.harnesses[0]).toBe('AGY');
      expect(['AGY', 'CLAUDE']).toContain(data?.nextWorker.harness);
    }));

  it('show-workers: the Workers tab lists the workers and what they hold', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: WORKER_LIST.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-workers' },
      consumes: WORKER_LIST.consumes,
    }).executeTest(async (server) => {
      const { data } = await at(server.url, () => WORKER_LIST.fetch({}));
      expect(data?.workers[0].openItems).toHaveLength(1);
      expect(data?.workers[0].memoryMb).toBe(8192);
      expect(data?.workers[0].memoryTargetMb).toBe(8192);
      expect(data?.workers[0].oomKills).toBe(1);
      expect(data?.workers[0].lastOomMemoryMb).toBe(4096);
    }));

  it('show-workers: a worker that ends says what still holds it', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: ENDING,
      operationId: WORKER_LIST.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-workers' },
      consumes: WORKER_LIST.consumes,
    }).executeTest(async (server) => {
      const { data } = await at(server.url, () => WORKER_LIST.fetch({}));
      expect(data?.workers[0].heldBecause).toBeTruthy();
    }));

  it('show-workers: a worker that waits for quota says so', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: LOW,
      operationId: WORKER_LIST.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-workers' },
      consumes: WORKER_LIST.consumes,
    }).executeTest(async (server) => {
      const { data } = await at(server.url, () => WORKER_LIST.fetch({}));
      expect(data?.workers[0].waitsForQuota?.since).toBeTruthy();
    }));

  it('create-worker: New worker makes one', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: WORKER_CREATE.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'create-worker' },
      consumes: WORKER_CREATE.consumes,
    }).executeTest(async (server) => {
      const { data } = await at(server.url, () =>
        WORKER_CREATE.fetch({ body: { requestKey: 'page-1' } }),
      );
      expect(data?.name).toBeTruthy();
    }));

  it('end-worker: Decommission ends one and answers with its tickets', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: WORKER_END.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'end-worker' },
      consumes: WORKER_END.consumes,
    }).executeTest(async (server) => {
      const { workerId } = masters.operation(STATE, 'endWorker').params;
      const { data } = await at(server.url, () =>
        WORKER_END.fetch({
          path: { workerId },
          body: { reason: 'It is not needed.', force: false },
        }),
      );
      expect(data?.state).toBe('ENDING');
      expect(data?.openItems).toHaveLength(1);
    }));

  it('transition-worker: Switch harness transitions a worker to another harness', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: WORKER_TRANSITION.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'transition-worker' },
      consumes: WORKER_TRANSITION.consumes,
    }).executeTest(async (server) => {
      const { workerId } = masters.operation(STATE, 'transitionWorker').params;
      const { data } = await at(server.url, () =>
        WORKER_TRANSITION.fetch({
          path: { workerId },
          body: { harness: 'AGY', reason: 'Switch to Antigravity.' },
        }),
      );
      expect(data?.state).toBe('ENDING');
      expect(data?.transitionTarget).toBe('AGY');
      expect(data?.transitionStatus).toBe('ENDING');
      expect(data?.openItems).toHaveLength(1);
    }));

  it('list-work-loads: the Assignee picker reads open item counts per holder and the worker limit', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: WORK_LOADS.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'list-work-loads' },
      consumes: WORK_LOADS.consumes,
    }).executeTest(async (server) => {
      const { data } = await at(server.url, () => WORK_LOADS.fetch({}));
      expect(data?.perWorker).toBeGreaterThan(0);
      expect(data?.holders[0].openItems).toBe(1);
    }));
});
