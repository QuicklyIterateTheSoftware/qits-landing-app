import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as githostClient } from '../../api/githost/client.gen';
import { provideHeyApiClient } from '../../api/githost/client/client.gen';
import { addGoldenInteraction, exampleQuery } from '@qits/angular/testing';
import { assertPactPart } from '../../../testing/pact-part';
import { githostGoldenMasters as masters, singleQueryValue } from '../../../testing/golden-masters';
import { RAW_FILE, rawImageParams } from './raw-images.operations';

/**
 * `RAW_FILE`'s part of qits-landing-app's pact with qits-githost-service (qits-734), in
 * `pacts/qits-landing-app_qits-githost-service.json` beside `loc.operations.pact.spec.ts`'s. Moved
 * here from `RawImagesStore`'s pact spec when the store went (qits-2146), unchanged: the test runs
 * the operation's own `fetch` with the params `RawImages` sends.
 *
 * One interaction: an image's bytes, from qits-githost's state `a repository with an image on
 * main, asked for by its name` (a 1x1 PNG at `docs/screenshot.png`). The answer is no JSON, so it binds the status, the
 * `Content-Type` and that the body is a PNG (`response`), never the bytes. The recording reads the
 * image at `rev=main`, so the request does too; the app itself always passes a full commit sha.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-githost-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const STATE = 'a repository with an image on main, asked for by its name';

let dir = '';
let pact: PactV4;

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(githostClient),
    ],
  });
  githostClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-githost-service pact: raw images', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'qits-landing-pact-'));
    pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });
  });

  afterAll(() => {
    githostClient.setConfig({ baseUrl: '' });
    try {
      assertPactPart(
        join(dir, `${CONSUMER}-${PROVIDER}.json`),
        COMMITTED,
        ['getRaw'],
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('show-changed-image: an image’s bytes at a revision', () => {
    const op = masters.operation(STATE, 'getRaw');
    // The state's own bytes, so the mock server answers with a real PNG.
    const png = Uint8Array.from(atob(op.params['body']), (c) => c.charCodeAt(0));
    return addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: RAW_FILE.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-changed-image' },
      consumes: RAW_FILE.consumes,
      response: { contentType: 'image/png', body: png },
    }).executeTest(async (server) => {
      const query = exampleQuery(op);
      const rev = singleQueryValue(query['rev']);
      const path = singleQueryValue(query['path']);
      const { data, error } = await at(server.url, () =>
        RAW_FILE.fetch(
          rawImageParams(
            { project: op.params['projectSlug'], name: op.params['repoName'] },
            rev,
            path,
          ),
        ),
      );
      expect(error).toBeUndefined();
      const blob = data instanceof Blob ? data : undefined;
      expect(blob?.type).toMatch(/^image\/png/);
      expect(blob?.size).toBe(png.length);
    });
  });
});
