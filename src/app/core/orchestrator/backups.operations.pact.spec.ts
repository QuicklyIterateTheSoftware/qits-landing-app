import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { addGoldenInteraction, assertPactPart } from '@qits/angular/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as orchestratorClient } from '../../api/orchestrator/client.gen';
import { provideHeyApiClient } from '../../api/orchestrator/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { isRecorded, orchestratorGoldenMasters as masters } from '../../../testing/golden-masters';
import { BACKUP_OVERVIEW, COMPONENT_BACKUP } from './backups.operations';

/**
 * The backup pages' part of qits-landing-app's pact with qits-orchestrator-goservice (qits-6000,
 * `backups.operations.ts`), merged into `pacts/qits-landing-app_qits-orchestrator-goservice.json`
 * via `assertPactPart`.
 *
 * - "a component with recorded backups":
 *   - `listBackups` (`show-backups-overview`) returns the platform backup overview with shared-once
 *     `repoTotalBytes` and components sorted largest-first.
 *   - `getComponentBackup` (`show-component-backup`) returns one component's backup detail with
 *     backed-up databases, retention copies, excluded tables/directories with reasons, recent
 *     snapshots, and the last restore test.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-orchestrator-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

/** The operations this spec owns in that file. */
const OPERATIONS = [BACKUP_OVERVIEW.operationId, COMPONENT_BACKUP.operationId];

const RECORDED_STATE = 'a component with recorded backups';

const RECORDED = (
  [
    [RECORDED_STATE, BACKUP_OVERVIEW],
    [RECORDED_STATE, COMPONENT_BACKUP],
  ] as const
).every(([state, op]) => isRecorded(state, op.operationId, masters));

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-backups-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(orchestratorClient),
    ],
  });
  orchestratorClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

const given = (
  op: { provider: string; operationId: string; consumes: readonly string[] },
  state: string,
  interaction: InteractionSlug,
  consumes: readonly string[] = op.consumes,
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction },
    consumes,
  });
};

const param = (state: string, operationId: string, name: string): string =>
  masters.operation(state, operationId).params[name];

describe('qits-landing-app → qits-orchestrator-goservice pact: backups', () => {
  afterAll(() => {
    orchestratorClient.setConfig({ baseUrl: '' });
    try {
      if (RECORDED) {
        const generated = join(dir, `${CONSUMER}-${PROVIDER}.json`);
        assertPactPart(generated, COMMITTED, OPERATIONS, 'QITS_GOLDEN_UPDATE');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('declares the provider this spec binds', () => {
    for (const op of [BACKUP_OVERVIEW, COMPONENT_BACKUP]) {
      expect(op.provider).toBe(PROVIDER);
    }
  });

  it.skipIf(!RECORDED)(
    'show-backups-overview: lists repository total and component backup summaries',
    () =>
      given(BACKUP_OVERVIEW, RECORDED_STATE, 'show-backups-overview').executeTest(
        async (server) => {
          const { data, error } = await at(server.url, () => BACKUP_OVERVIEW.fetch({}));
          expect(error).toBeUndefined();
          expect(data?.repoTotalBytes).toBeGreaterThan(0);
          expect(data?.components.length).toBeGreaterThan(0);
          expect(data?.components[0]?.projectSlug).toBe('qits');
          expect(data?.components[0]?.repositoryName).toBe('qits-release-service');
        },
      ),
  );

  it.skipIf(!RECORDED)(
    'show-component-backup: returns databases, copies, excluded items, snapshots, and restore test',
    () =>
      given(COMPONENT_BACKUP, RECORDED_STATE, 'show-component-backup').executeTest(
        async (server) => {
          const slug = param(RECORDED_STATE, COMPONENT_BACKUP.operationId, 'slug');
          const repo = param(RECORDED_STATE, COMPONENT_BACKUP.operationId, 'repo');
          const { data, error } = await at(server.url, () =>
            COMPONENT_BACKUP.fetch({ path: { slug, repo } }),
          );
          expect(error).toBeUndefined();
          expect(data?.projectSlug).toBe(slug);
          expect(data?.backedUp).toBe(true);
          expect(data?.databases[0]?.database).toBe('qits_release');
          expect(data?.databases[0]?.copies?.daily).toBe(7);
          expect(data?.databases[0]?.excludedTables[0]?.table).toBe('release_step_log');
          expect(data?.directories[0]?.backedUp).toBe(false);
          expect(data?.directories[0]?.reason).toBeTruthy();
          expect(data?.recentSnapshots[0]?.snapshotId).toBeTruthy();
          expect(data?.lastRestoreTest?.status).toBe('SUCCEEDED');
        },
      ),
  );
});
