import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { addGoldenInteraction, assertPactPart } from '@qits/angular/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as egressClient } from '../../api/egress/client.gen';
import { provideHeyApiClient } from '../../api/egress/client/client.gen';
import { egressGoldenMasters as masters } from '../../../testing/golden-masters';
import { signInAs, stateBearer } from '../../../testing/state-bearer';
import type { InteractionSlug } from '../../interactions';
import { EGRESS_SECRETS, TEST_EGRESS_SECRET_OP } from './egress-secrets.operations';

/**
 * qits-landing-app's pact with qits-egress-service (qits-5777, `egress-secrets.operations.ts`),
 * the whole of `pacts/qits-landing-app_qits-egress-service.json`.
 *
 * - "egress secrets are tracked": `listEgressSecrets` (`show-egress-secrets`, returning both
 *   `HETZNER_DNS` and `PROJECT_QITS_GITHUB_BACKUP` with routes, prefilled link metadata, and open
 *   issue) and `testEgressSecret` (`test-egress-secret`, probing `HETZNER_DNS` with
 *   `{ stored: true }`, answered 200 accepted).
 * - "no grant table is held": `listEgressSecrets` (`show-egress-secrets`, empty list `{ secrets: [] }`).
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-egress-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS = [EGRESS_SECRETS.operationId, TEST_EGRESS_SECRET_OP.operationId];

const TRACKED = 'egress secrets are tracked';
const EMPTY = 'no grant table is held';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-egress-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** The interaction for `op` in `state`, triggered by `slug`, binding `consumes` of its answer. */
const given = (
  op: { provider: string; operationId: string; consumes: readonly string[] },
  state: string,
  slug: InteractionSlug,
  consumes: readonly string[] = op.consumes,
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  signInAs(masters, state, op.operationId);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes,
  });
};

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch(), withInterceptors([stateBearer])),
      provideHeyApiClient(egressClient),
    ],
  });
  egressClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-egress-service pact: egress secrets', () => {
  afterAll(() => {
    egressClient.setConfig({ baseUrl: '' });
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
    for (const op of [EGRESS_SECRETS, TEST_EGRESS_SECRET_OP]) {
      expect(op.provider).toBe(PROVIDER);
    }
  });

  it('show-egress-secrets: lists tracked secrets, status, routes, open issue and replacement metadata', () =>
    given(EGRESS_SECRETS, TRACKED, 'show-egress-secrets').executeTest(async (server) => {
      const { data, error } = await at(server.url, () => EGRESS_SECRETS.fetch({}));
      expect(error).toBeUndefined();
      expect(data?.secrets.map((s) => s.name)).toEqual([
        'HETZNER_DNS',
        'PROJECT_QITS_GITHUB_BACKUP',
      ]);
      const github = data?.secrets.find((s) => s.name === 'PROJECT_QITS_GITHUB_BACKUP');
      expect(github?.status).toBe('REFUSED');
      expect(github?.openIssue).toBe('qits-42');
      expect(github?.command).toBe('qits egress secrets set GITHUB_BACKUP --project qits');
      expect(github?.createTokenNote).toContain('All repositories');
      expect(github?.permissions).toHaveLength(2);
    }));

  it('show-egress-secrets: returns an empty list when no grant table is held', () =>
    given(EGRESS_SECRETS, EMPTY, 'show-egress-secrets', ['secrets']).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => EGRESS_SECRETS.fetch({}));
      expect(error).toBeUndefined();
      expect(data?.secrets).toEqual([]);
    }));

  it('test-egress-secret: probes the stored secret against its adopted target', () =>
    given(TEST_EGRESS_SECRET_OP, TRACKED, 'test-egress-secret').executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        TEST_EGRESS_SECRET_OP.fetch({
          path: { secret: 'HETZNER_DNS' },
          body: { stored: true },
        }),
      );
      expect(error).toBeUndefined();
      expect(data?.accepted).toBe(true);
      expect(data?.status).toBe(200);
      expect(data?.target).toContain('api.hetzner.cloud');
    }));
});
