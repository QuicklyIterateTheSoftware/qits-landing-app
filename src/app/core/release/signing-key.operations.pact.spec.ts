import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { QitsApiError } from '@qits/angular';
import { addGoldenInteraction } from '@qits/angular/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import { assertPactPart } from '../../../testing/pact-part';
import { isRecorded, releaseGoldenMasters as masters } from '../../../testing/golden-masters';
import type { InteractionSlug } from '../../interactions';
import { confirmPrefix, signingKeyFiles, signingKeyRefusal } from './signing-key';
import { SIGNING_KEY, SIGNING_KEY_EXPORT, SIGNING_KEY_GENERATE } from './signing-key.operations';

/**
 * The Signing keys page's part of `pacts/qits-landing-app_qits-release-service.json` (qits-4182,
 * `signing-key.operations.ts`; `assertPactPart`).
 *
 * The page reads the key (`show-signing-key`) in "a generated android signing key" (its
 * fingerprint, source, created at and by) and in "no signing key" (404, the status only: "No
 * signing key yet"). Generate (`generate-signing-key`) makes one in "no signing key" (201, its
 * fingerprint) and is refused in "a generated android signing key" (409 `signing-key-exists`, its
 * `code` and `message`). Export (`export-signing-key`) hands the key out in "a generated android
 * signing key", sending the read's fingerprint as `confirm` (the keystore, its password and the
 * fingerprint). No recording holds a 503 `sealing-key-missing`: the provider's states run with a
 * sealing key, so that refusal is the plain and browser specs' (a status, with any body).
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS = [
  SIGNING_KEY.operationId,
  SIGNING_KEY_GENERATE.operationId,
  SIGNING_KEY_EXPORT.operationId,
];

const KEY = 'a generated android signing key';
const NO_KEY = 'no signing key';

/** Every recording this spec binds; until the pin holds them all, nothing is bound or checked. */
const RECORDED = (
  [
    [KEY, SIGNING_KEY],
    [NO_KEY, SIGNING_KEY],
    [NO_KEY, SIGNING_KEY_GENERATE],
    [KEY, SIGNING_KEY_GENERATE],
    [KEY, SIGNING_KEY_EXPORT],
  ] as const
).every(([state, op]) => isRecorded(state, op.operationId, masters));

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-signing-key-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** The interaction for `op` in `state`, triggered by `slug`, binding `consumes` of its answer. */
const given = (
  op: { provider: string; operationId: string; consumes: readonly string[] },
  state: string,
  slug: InteractionSlug,
  consumes: readonly string[] = op.consumes,
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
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
      provideHttpClient(withFetch()),
      provideHeyApiClient(releaseClient),
    ],
  });
  releaseClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

/** The fingerprint "a generated android signing key" recorded, which Export sends back. */
const recordedFingerprint = (): string =>
  masters.body<{ certificateSha256: string }>(KEY, SIGNING_KEY.operationId).certificateSha256;

describe('qits-landing-app → qits-release-service pact: the signing key', () => {
  afterAll(() => {
    releaseClient.setConfig({ baseUrl: '' });
    try {
      if (RECORDED) {
        assertPactPart(
          join(dir, `${CONSUMER}-${PROVIDER}.json`),
          COMMITTED,
          OPERATIONS,
          'QITS_GOLDEN_UPDATE',
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('declares the provider this spec binds', () => {
    for (const op of [SIGNING_KEY, SIGNING_KEY_GENERATE, SIGNING_KEY_EXPORT])
      expect(op.provider).toBe(PROVIDER);
  });

  it.skipIf(!RECORDED)('show-signing-key: the page shows the stored key’s fingerprint', () =>
    given(SIGNING_KEY, KEY, 'show-signing-key').executeTest(async (server) => {
      const { data, error } = await at(server.url, () => SIGNING_KEY.fetch({}));
      expect(error).toBeUndefined();
      expect(data?.certificateSha256).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
      expect(data?.source).toBe('generated');
      expect(data?.createdAt).toBeTruthy();
      expect(data?.createdBy).toBeTruthy();
    }),
  );

  it.skipIf(!RECORDED)('show-signing-key: no key stored is a 404', () =>
    given(SIGNING_KEY, NO_KEY, 'show-signing-key', []).executeTest(async (server) => {
      const { data, response } = await at(server.url, () => SIGNING_KEY.fetch({}));
      expect(data).toBeUndefined();
      expect(response?.status).toBe(404);
    }),
  );

  it.skipIf(!RECORDED)('generate-signing-key: Generate makes the key once', () =>
    given(SIGNING_KEY_GENERATE, NO_KEY, 'generate-signing-key').executeTest(async (server) => {
      const { data, error, response } = await at(server.url, () => SIGNING_KEY_GENERATE.fetch({}));
      expect(error).toBeUndefined();
      expect(response?.status).toBe(201);
      expect(data?.certificateSha256).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    }),
  );

  it.skipIf(!RECORDED)(
    'generate-signing-key: a key stored already is refused, and never replaced',
    () =>
      given(
        SIGNING_KEY_GENERATE,
        KEY,
        'generate-signing-key',
        SIGNING_KEY_GENERATE.errorConsumes,
      ).executeTest(async (server) => {
        const { data, error, response } = await at(server.url, () =>
          SIGNING_KEY_GENERATE.fetch({}),
        );
        expect(data).toBeUndefined();
        expect(response?.status).toBe(409);
        const refusal = new QitsApiError(409, error, SIGNING_KEY_GENERATE);
        expect(signingKeyRefusal('generate', refusal)).toBe(
          'A signing key is stored already; it is never replaced.',
        );
      }),
  );

  it.skipIf(!RECORDED)(
    'export-signing-key: the stored fingerprint as confirm hands out the keystore and its password',
    () =>
      given(SIGNING_KEY_EXPORT, KEY, 'export-signing-key').executeTest(async (server) => {
        const fingerprint = recordedFingerprint();
        // The request the provider recorded sends the same fingerprint the read shows.
        expect(masters.operation(KEY, SIGNING_KEY_EXPORT.operationId).body).toEqual({
          confirm: fingerprint,
        });
        const { data, error } = await at(server.url, () =>
          SIGNING_KEY_EXPORT.fetch({ body: { confirm: fingerprint } }),
        );
        expect(error).toBeUndefined();
        if (!data) throw new Error('the export answered nothing');
        expect(data.certificateSha256).toBeTruthy();
        expect(confirmPrefix(fingerprint)).toHaveLength(8);
        const files = signingKeyFiles(data);
        expect(files.map((file) => file.name)).toEqual([
          'qits-android-signing.p12',
          'qits-android-signing.password',
        ]);
      }),
  );
});
