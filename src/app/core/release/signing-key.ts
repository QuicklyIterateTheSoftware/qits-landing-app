import { QitsApiError } from '@qits/angular';

/**
 * The Signing keys page's pure parts (qits-4182, qits-2406): every refusal of Generate in the
 * page's words.
 */

/** The sentence a missing sealing key gets when Generate is refused. */
export const SEALING_KEY_MISSING =
  'qits-release has no sealing key (QITS_RELEASE_SEALING_KEY), so it cannot generate a signing ' +
  'key. Set it as a secret setting of qits-release, then try again.';

/**
 * A refused Generate in the page's words: a missing sealing key (503 `sealing-key-missing`), a key
 * stored already (409), a role that may not write it (403, admins only: a person or an admin
 * agent), or anything else with the service's message.
 */
export function signingKeyRefusal(error: unknown): string {
  const refused = error instanceof QitsApiError ? error : undefined;
  const body = (refused?.error ?? undefined) as { code?: string; message?: string } | undefined;
  const code = body?.code;
  if (code === 'sealing-key-missing') return SEALING_KEY_MISSING;
  if (code === 'signing-key-exists')
    return 'A signing key is stored already; it is never replaced.';
  if (refused?.status === 403) {
    return 'Generating the signing key needs an admin: a person’s sign-in (qits:admin) or an admin agent.';
  }
  const what = 'The signing key could not be generated.';
  return body?.message ? `${what} ${body.message}` : what;
}
