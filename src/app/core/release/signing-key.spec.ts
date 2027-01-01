import { QitsApiError } from '@qits/angular';
import { releaseGoldenMasters as masters } from '../../../testing/golden-masters';
import { SEALING_KEY_MISSING, signingKeyRefusal } from './signing-key';
import { SIGNING_KEY_GENERATE } from './signing-key.operations';

const KEY = 'a generated android signing key';

describe('signing key (qits-4182, qits-2406)', () => {
  it('says a missing sealing key when Generate is refused with 503', () => {
    // A 503's body as qits-release answers it; no recording holds one (its states have the key).
    const body = { code: 'sealing-key-missing', message: 'QITS_RELEASE_SEALING_KEY is not set' };
    expect(signingKeyRefusal(new QitsApiError(503, body, SIGNING_KEY_GENERATE))).toBe(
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
    expect(signingKeyRefusal(refusal)).toBe(
      'A signing key is stored already; it is never replaced.',
    );
  });

  it('says a role that may not write, and anything else with the service’s message', () => {
    expect(signingKeyRefusal(new QitsApiError(403, null, SIGNING_KEY_GENERATE))).toBe(
      'Generating the signing key needs an admin: a person’s sign-in (qits:admin) or an admin agent.',
    );
    expect(
      signingKeyRefusal(new QitsApiError(500, { message: 'not recorded' }, SIGNING_KEY_GENERATE)),
    ).toBe('The signing key could not be generated. not recorded');
    // A 503 without the code is qits-release not answering, not a missing sealing key.
    expect(signingKeyRefusal(new QitsApiError(503, null, SIGNING_KEY_GENERATE))).toBe(
      'The signing key could not be generated.',
    );
    expect(signingKeyRefusal(new Error('network'))).toBe('The signing key could not be generated.');
  });
});
