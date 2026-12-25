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
import { isRecorded, projectsGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart } from '../../../testing/pact-part';
import { addImageParams } from './image-paste';
import { ADD_IMAGE } from './images.operations';

/**
 * The image store's part of qits-landing-app's pact with qits-projects-goservice (qits-5210;
 * `images.operations.ts`), in `pacts/qits-landing-app_qits-projects-goservice.json` beside the
 * other operations' parts: `ADD_IMAGE` (`addImage`, `attach-pasted-image`), the write a comment box
 * makes for a pasted image (`uiImagePaste`), run with `addImageParams` of what the recording sent
 * (its label and its one-pixel PNG) for the state's project, binding the answer's `markdown` alone.
 *
 * qits-projects records `addImage` in "a project exists" from the release carrying qits-5210 on;
 * until the `@qits/projects-goservice-golden-masters` pin reaches it, the test skips itself and the
 * committed pact holds no such interaction. Once the pin holds it, the test runs and
 * `QITS_GOLDEN_UPDATE=true npm test` writes its part into the committed file. No refusal of it is recorded, so the pact binds none;
 * the directive's spec covers them.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-projects-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS = ['addImage'];
const STATE = 'a project exists';
/** The pin records the write: until it does, the test skips itself and no pact part is checked. */
const RECORDED = isRecorded(STATE, 'addImage', masters);

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-images-pact-'));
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

describe('qits-landing-app → qits-projects-goservice pact: the image store', () => {
  afterAll(() => {
    projectsClient.setConfig({ baseUrl: '' });
    try {
      if (RECORDED)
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
    expect(ADD_IMAGE.provider).toBe(PROVIDER);
  });

  it.skipIf(!RECORDED)(
    'attach-pasted-image: a pasted image is stored, answered with its Markdown',
    () =>
      addGoldenInteraction(pact, masters, {
        provider: PROVIDER,
        state: STATE,
        operationId: ADD_IMAGE.operationId,
        trigger: { kind: 'ui', app: CONSUMER, interaction: 'attach-pasted-image' },
        consumes: ADD_IMAGE.consumes,
      }).executeTest(async (server) => {
        const recorded = masters.operation(STATE, ADD_IMAGE.operationId);
        const sent = recorded.body as { readonly dataBase64: string; readonly label?: string };
        const { data, error } = await at(server.url, () =>
          ADD_IMAGE.fetch(
            addImageParams(recorded.params['projectId'], sent.dataBase64, sent.label),
          ),
        );
        expect(error).toBeUndefined();
        expect(data?.markdown).toMatch(/^!\[.*\]\(https:\/\/.+\/content\)$/);
      }),
  );
});
