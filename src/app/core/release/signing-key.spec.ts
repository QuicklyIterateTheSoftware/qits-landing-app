import { QitsApiError } from '@qits/angular';
import { releaseGoldenMasters as masters } from '../../../testing/golden-masters';
import {
  confirmPrefix,
  confirmsFingerprint,
  KEYSTORE_MEDIA_TYPE,
  SEALING_KEY_MISSING,
  signingKeyFiles,
  signingKeyRefusal,
} from './signing-key';
import { answerWithGaps } from '../../../testing/release-request';
import type { ExportedSigningKey } from './signing-key.consumes';
import { SIGNING_KEY_EXPORT, SIGNING_KEY_GENERATE } from './signing-key.operations';

const KEY = 'a generated android signing key';

/** The export qits-release recorded in "a generated android signing key". */
const exported = (): ExportedSigningKey =>
  masters.body<ExportedSigningKey>(KEY, 'exportSigningKey');

/** The recorded fingerprint, `02:FE:EF:64:…`. */
const fingerprint = (): string => exported().certificateSha256 ?? '';

describe('signing key (qits-4182)', () => {
  it('asks for the fingerprint’s first 8 hex characters, without colons', () => {
    expect(fingerprint()).toMatch(/^02:FE:EF:64:/);
    expect(confirmPrefix(fingerprint())).toBe('02FEEF64');
  });

  it('confirms those characters in any case, with or without colons and spaces', () => {
    for (const typed of ['02FEEF64', '02feef64', '02:FE:EF:64', ' 02 fe ef 64 ', '02:fe:ef:64:'])
      expect(confirmsFingerprint(typed, fingerprint())).toBe(true);
  });

  it('confirms nothing short, longer, wrong or with other characters', () => {
    for (const typed of ['', '02FEEF6', '02FEEF649', '02FEEF65', '02FEEF64x', 'g2FEEF64'])
      expect(confirmsFingerprint(typed, fingerprint())).toBe(false);
    expect(confirmsFingerprint('', '')).toBe(false);
  });

  it('saves the keystore’s bytes and the password on one line, under the CLI’s names', async () => {
    const answer = exported();
    const [keystore, password] = signingKeyFiles(answer);
    expect(keystore.name).toBe('qits-android-signing.p12');
    expect(keystore.blob.type).toBe(KEYSTORE_MEDIA_TYPE);
    const bytes = new Uint8Array(await keystore.blob.arrayBuffer());
    expect(bytes.length).toBe(atob(answer.keystore ?? '').length);
    // DER: a PKCS#12 PFX starts with a SEQUENCE (0x30).
    expect(bytes[0]).toBe(0x30);
    expect(password.name).toBe('qits-android-signing.password');
    expect(await password.blob.text()).toBe(`${answer.password}\n`);
  });

  it('saves nothing when the answer lacks the keystore or the password', () => {
    expect(signingKeyFiles(answerWithGaps(exported(), { keystore: undefined }))).toEqual([]);
    expect(signingKeyFiles({ ...exported(), password: '' })).toEqual([]);
  });

  it('says a missing sealing key, for Generate and for Export', () => {
    // A 503's body as qits-release answers it; no recording holds one (its states have the key).
    const body = { code: 'sealing-key-missing', message: 'QITS_RELEASE_SEALING_KEY is not set' };
    expect(signingKeyRefusal('generate', new QitsApiError(503, body, SIGNING_KEY_GENERATE))).toBe(
      SEALING_KEY_MISSING,
    );
    expect(signingKeyRefusal('export', new QitsApiError(503, body, SIGNING_KEY_EXPORT))).toBe(
      SEALING_KEY_MISSING,
    );
    expect(SEALING_KEY_MISSING).toContain('QITS_RELEASE_SEALING_KEY');
  });

  it('says a key stored already from the recorded 409', () => {
    const refusal = new QitsApiError(
      409,
      masters.body(KEY, 'createSigningKey'),
      SIGNING_KEY_GENERATE,
    );
    expect(signingKeyRefusal('generate', refusal)).toBe(
      'A signing key is stored already; it is never replaced.',
    );
  });

  it('says a role that may not write, a mismatch, and anything else with the service’s message', () => {
    expect(signingKeyRefusal('export', new QitsApiError(403, null, SIGNING_KEY_EXPORT))).toBe(
      'Exporting the signing key needs an admin: a person’s sign-in (qits:admin) or an admin agent.',
    );
    expect(signingKeyRefusal('generate', new QitsApiError(403, null, SIGNING_KEY_GENERATE))).toBe(
      'Generating the signing key needs an admin: a person’s sign-in (qits:admin) or an admin agent.',
    );
    expect(
      signingKeyRefusal(
        'export',
        new QitsApiError(400, { code: 'confirm-mismatch' }, SIGNING_KEY_EXPORT),
      ),
    ).toBe('That is not the stored key’s fingerprint.');
    expect(
      signingKeyRefusal(
        'export',
        new QitsApiError(500, { message: 'not recorded' }, SIGNING_KEY_EXPORT),
      ),
    ).toBe('The signing key could not be exported. not recorded');
    // A 503 without the code is qits-release not answering, not a missing sealing key.
    expect(signingKeyRefusal('generate', new QitsApiError(503, null, SIGNING_KEY_GENERATE))).toBe(
      'The signing key could not be generated.',
    );
    expect(signingKeyRefusal('generate', new Error('network'))).toBe(
      'The signing key could not be generated.',
    );
  });
});
