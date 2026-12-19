import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as artifactsClient } from '../../api/artifacts/client.gen';
import { provideHeyApiClient } from '../../api/artifacts/client/client.gen';
import { addGoldenInteraction } from '@qits/angular/testing';
import { assertPactPart } from '../../../testing/pact-part';
import { isRecorded, artifactsGoldenMasters as masters } from '../../../testing/golden-masters';
import { UPSTREAM_LIST } from './upstreams.operations';

/**
 * The upstreams' part of qits-landing-app's pact with qits-artifacts-goservice (qits-2357,
 * qits-4207, `upstreams.operations.ts`), in `pacts/qits-landing-app_qits-artifacts-goservice.json`
 * — the same file `repository-packages.operations.pact.spec.ts` and `artifacts.operations.pact.spec.ts`
 * own their operations of (`assertPactPart`).
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-artifacts-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

/** The operations this spec owns in that file. */
const OPERATIONS = ['listMirrorUpstreams'];

const DEFAULT_CACHES = 'the default caches';
const NO_REGISTRIES = 'a mirror fronting no registries';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-mirror-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(artifactsClient),
    ],
  });
  artifactsClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-artifacts-goservice pact: the OCI upstreams', () => {
  afterAll(() => {
    artifactsClient.setConfig({ baseUrl: '' });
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
    expect(UPSTREAM_LIST.provider).toBe(PROVIDER);
  });

  it('show-mirror-upstreams: the page lists the registries the mirror fronts', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: DEFAULT_CACHES,
      operationId: UPSTREAM_LIST.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-mirror-upstreams' },
      consumes: UPSTREAM_LIST.consumes,
    }).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => UPSTREAM_LIST.fetch({}));
      expect(error).toBeUndefined();
      // The mock answers each row with the recording's first by type.
      const upstreams = data?.upstreams ?? [];
      expect(upstreams.length).toBeGreaterThan(0);
      expect(upstreams[0].host).toBe('docker.io');
      expect(upstreams[0].namespace).toBe('hub');
    }));

  it.skipIf(!isRecorded(NO_REGISTRIES, UPSTREAM_LIST.operationId, masters))(
    'show-mirror-upstreams: a mirror fronting no registries lists none',
    () =>
      addGoldenInteraction(pact, masters, {
        provider: PROVIDER,
        state: NO_REGISTRIES,
        operationId: UPSTREAM_LIST.operationId,
        trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-mirror-upstreams' },
        consumes: UPSTREAM_LIST.consumes,
      }).executeTest(async (server) => {
        const { data, error } = await at(server.url, () => UPSTREAM_LIST.fetch({}));
        expect(error).toBeUndefined();
        expect(data).toEqual({ upstreams: [] });
      }),
  );
});
