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
import { REPOSITORY_LIST } from './repositories.operations';

/**
 * The cache roots' part of qits-landing-app's pact with qits-artifacts-goservice (qits-2471,
 * qits-4207, `repositories.operations.ts`), in `pacts/qits-landing-app_qits-artifacts-goservice.json`
 * — the same file the artifacts, upstreams' and repository packages' specs own their operations of
 * (`assertPactPart`).
 *
 * The Mirror section's Caches page lists every cache root the mirror holds
 * (`show-mirror-repositories`): in "the default caches" (central, golang, google, hub, npmjs, quay,
 * redhat), and in "a mirror holding no cache roots" (`repositories: []`). The test runs the
 * operation's own `fetch`; the interaction's `operationId` and `consumes` are the operation's.
 *
 * "The default caches" binds the list as "each like, at least 1" (qits-3107), not with the exact
 * length a recorded list keeps by default: the mirror adds roots (`golang`, `google`), and the page
 * shows however many there are. `lists: { '$.repositories': 'atLeastOne' }` asks the helper for
 * that (qits-3132); the mock still answers every recorded root.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-artifacts-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

/** The operations this spec owns in that file. */
const OPERATIONS = ['listMirrorRepositories'];

const DEFAULT_CACHES = 'the default caches';
const NO_ROOTS = 'a mirror holding no cache roots';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-mirror-roots-pact-'));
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

describe('qits-landing-app → qits-artifacts-goservice pact: the cache roots', () => {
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
    expect(REPOSITORY_LIST.provider).toBe(PROVIDER);
  });

  it('show-mirror-repositories: the page lists every cache root', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: DEFAULT_CACHES,
      operationId: REPOSITORY_LIST.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-mirror-repositories' },
      consumes: REPOSITORY_LIST.consumes,
      lists: { '$.repositories': 'atLeastOne' },
    }).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => REPOSITORY_LIST.fetch({}));
      expect(error).toBeUndefined();
      // The mock answers every recorded root; the pact binds at least one, each like the first.
      const roots = data?.repositories ?? [];
      expect(roots.length).toBeGreaterThan(0);
      expect(roots[0].name).toBe('central');
      expect(roots[0].type).toBe('maven-proxy');
    }));

  it.skipIf(!isRecorded(NO_ROOTS, REPOSITORY_LIST.operationId, masters))(
    'show-mirror-repositories: a mirror holding no cache roots lists none',
    () =>
      addGoldenInteraction(pact, masters, {
        provider: PROVIDER,
        state: NO_ROOTS,
        operationId: REPOSITORY_LIST.operationId,
        trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-mirror-repositories' },
        consumes: REPOSITORY_LIST.consumes,
      }).executeTest(async (server) => {
        const { data, error } = await at(server.url, () => REPOSITORY_LIST.fetch({}));
        expect(error).toBeUndefined();
        expect(data).toEqual({ repositories: [] });
      }),
  );
});
