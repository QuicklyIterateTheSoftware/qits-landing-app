import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction } from '@qits/angular/testing';
import { client as artifactsClient } from '../../api/artifacts/client.gen';
import { provideHeyApiClient } from '../../api/artifacts/client/client.gen';
import { artifactsGoldenMasters as masters, isRecorded } from '../../../testing/golden-masters';
import { assertPactPart } from '../../../testing/pact-part';
import { BASELINE_BLOB, baselineBlobParams } from './baseline-blobs.operations';

/**
 * `BASELINE_BLOB`'s part of qits-landing-app's pact with qits-artifacts-goservice (qits-3013), in
 * `pacts/qits-landing-app_qits-artifacts-goservice.json` beside the artifact pages' and the docs
 * store's parts: a screenshot baseline's bytes, which `RawImages` reads for a changed
 * `.baselines/….png.ref` on the Changes tab and in an opened commit. The test runs the operation's
 * own `fetch` with the params `RawImages` sends.
 *
 * Two interactions, from qits-artifacts' states: `a ci-baselines repository holding a blob` (a
 * 1x1 PNG under its sha256: the answer is no JSON, so it binds the status and the `image/png`
 * media type, never the bytes) and `a ci-baselines repository without the blob` (a 404, the status
 * only). The repository and the digest are each state's params (`repository`, `id`), provider-state
 * expressions in the path.
 *
 * qits-artifacts records both from the release carrying qits-3013 on: until qits-maintenance moves
 * the `@qits/artifacts-golden-masters` pin there, each test skips itself and this spec leaves the
 * committed pact as it is (it holds no `getBlob` interaction). Once the pin holds them, the tests
 * run and `QITS_GOLDEN_UPDATE=true npm test` writes their part into the committed file.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-artifacts-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const HOLDING = 'a ci-baselines repository holding a blob';
const WITHOUT = 'a ci-baselines repository without the blob';

/** Whether the pinned golden masters record either state; until then the spec writes no pact. */
const RECORDED =
  isRecorded(HOLDING, BASELINE_BLOB.operationId, masters) ||
  isRecorded(WITHOUT, BASELINE_BLOB.operationId, masters);

let dir = '';
let pact: PactV4;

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

/** The store repository and the digest `state` recorded its blob read for. */
const blobOf = (state: string) => {
  const params = masters.operation(state, BASELINE_BLOB.operationId).params as Record<
    string,
    string
  >;
  return { repo: params['repository'], id: params['id'] };
};

describe('qits-landing-app → qits-artifacts-goservice pact: baseline blobs', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'qits-landing-baseline-blobs-pact-'));
    pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });
  });

  afterAll(() => {
    artifactsClient.setConfig({ baseUrl: '' });
    try {
      if (RECORDED)
        assertPactPart(
          join(dir, `${CONSUMER}-${PROVIDER}.json`),
          COMMITTED,
          [BASELINE_BLOB.operationId],
          'QITS_GOLDEN_UPDATE',
        );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(!isRecorded(HOLDING, BASELINE_BLOB.operationId, masters))(
    'show-changed-image: a baseline’s bytes from the store',
    () => {
      if (BASELINE_BLOB.provider !== PROVIDER) throw new Error('getBlob is not the artifacts one');
      return addGoldenInteraction(pact, masters, {
        provider: PROVIDER,
        state: HOLDING,
        operationId: BASELINE_BLOB.operationId,
        trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-changed-image' },
        consumes: BASELINE_BLOB.consumes,
        response: { contentType: 'image/png' },
      }).executeTest(async (server) => {
        const { repo, id } = blobOf(HOLDING);
        const { data, error } = await at(server.url, () =>
          BASELINE_BLOB.fetch(baselineBlobParams(id, repo)),
        );
        expect(error).toBeUndefined();
        const blob = data instanceof Blob ? data : undefined;
        expect(blob?.type).toMatch(/^image\/png/);
      });
    },
  );

  it.skipIf(!isRecorded(WITHOUT, BASELINE_BLOB.operationId, masters))(
    'show-changed-image: a baseline the store does not hold, a 404',
    () => {
      if (BASELINE_BLOB.provider !== PROVIDER) throw new Error('getBlob is not the artifacts one');
      return addGoldenInteraction(pact, masters, {
        provider: PROVIDER,
        state: WITHOUT,
        operationId: BASELINE_BLOB.operationId,
        trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-changed-image' },
        consumes: BASELINE_BLOB.consumes,
      }).executeTest(async (server) => {
        const { repo, id } = blobOf(WITHOUT);
        const { response } = await at(server.url, () =>
          BASELINE_BLOB.fetch(baselineBlobParams(id, repo)),
        );
        expect(response?.status).toBe(404);
      });
    },
  );
});
