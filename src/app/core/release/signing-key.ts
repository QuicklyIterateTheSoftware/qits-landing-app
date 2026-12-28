import { QitsApiError } from '@qits/angular';
import type { ExportedSigningKey } from './signing-key.consumes';

/**
 * The Signing keys page's pure parts (qits-4182): the export's confirmation against the
 * fingerprint, the two files an export saves, and every refusal in the page's words.
 */

/** How many hex characters of the fingerprint Export asks the admin to type. */
export const CONFIRM_LENGTH = 8;

/** The keystore's file name, the CLI's and the bootstrap's (`qits signing-keys export`). */
export const KEYSTORE_FILE = 'qits-android-signing.p12';

/** The password's file name, the CLI's and the bootstrap's. */
export const PASSWORD_FILE = 'qits-android-signing.password';

/** The media type of a PKCS#12 keystore. */
export const KEYSTORE_MEDIA_TYPE = 'application/x-pkcs12';

/** One file ready to save: its name and its bytes (`saveFile`'s shape). */
export interface SigningKeyFile {
  readonly name: string;
  readonly blob: Blob;
}

/** `fingerprint`'s hex digits alone, uppercase: `02:FE:EF:…` is `02FEEF…`. */
const hexOf = (text: string): string => text.replace(/[^0-9a-f]/gi, '').toUpperCase();

/**
 * The fingerprint's first {@link CONFIRM_LENGTH} hex characters, without colons: what Export asks
 * the admin to type (`02:FE:EF:64:91:…` asks for `02FEEF64`).
 */
export function confirmPrefix(fingerprint: string): string {
  return hexOf(fingerprint).slice(0, CONFIRM_LENGTH);
}

/**
 * Whether `typed` names the fingerprint's first {@link CONFIRM_LENGTH} hex characters, in any case,
 * with or without the colons (`02feef64` and `02:FE:EF:64` both confirm `02:FE:EF:64:…`). Only hex
 * digits, colons and spaces count as typed; anything else confirms nothing.
 */
export function confirmsFingerprint(typed: string, fingerprint: string): boolean {
  if (/[^0-9a-f:\s]/i.test(typed)) return false;
  const prefix = confirmPrefix(fingerprint);
  return prefix.length === CONFIRM_LENGTH && hexOf(typed) === prefix;
}

/** The bytes of base64 `text` (the keystore as the door answers it). */
function bytesOf(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * The two files an export saves, as the CLI writes them: the keystore's bytes
 * (`qits-android-signing.p12`) and its password on one line (`qits-android-signing.password`).
 * None when the answer lacks either.
 */
export function signingKeyFiles(exported: ExportedSigningKey): readonly SigningKeyFile[] {
  const { keystore, password } = exported;
  if (!keystore || !password) return [];
  return [
    { name: KEYSTORE_FILE, blob: new Blob([bytesOf(keystore)], { type: KEYSTORE_MEDIA_TYPE }) },
    { name: PASSWORD_FILE, blob: new Blob([`${password}\n`], { type: 'text/plain' }) },
  ];
}

/** What a signing key write was: Generate or Export. */
export type SigningKeyWrite = 'generate' | 'export';

/** The sentence a missing sealing key gets, whichever write it refused. */
export const SEALING_KEY_MISSING =
  'qits-release has no sealing key (QITS_RELEASE_SEALING_KEY), so it can neither generate nor ' +
  'export a signing key. Set it as a secret setting of qits-release, then try again.';

/**
 * A refused write in the page's words: a missing sealing key (503 `sealing-key-missing`), a key
 * stored already (409), a fingerprint that does not match (400), no key (404), a role that may not
 * write it (403, admins only: a person or an admin agent), or anything else with the service's message.
 */
export function signingKeyRefusal(write: SigningKeyWrite, error: unknown): string {
  const refused = error instanceof QitsApiError ? error : undefined;
  const body = (refused?.error ?? undefined) as { code?: string; message?: string } | undefined;
  const code = body?.code;
  if (code === 'sealing-key-missing') return SEALING_KEY_MISSING;
  if (code === 'signing-key-exists')
    return 'A signing key is stored already; it is never replaced.';
  if (code === 'confirm-mismatch') return 'That is not the stored key’s fingerprint.';
  if (code === 'no-signing-key') return 'No signing key is stored.';
  if (refused?.status === 403) {
    return write === 'generate'
      ? 'Generating the signing key needs an admin: a person’s sign-in (qits:admin) or an admin agent.'
      : 'Exporting the signing key needs an admin: a person’s sign-in (qits:admin) or an admin agent.';
  }
  const what =
    write === 'generate'
      ? 'The signing key could not be generated.'
      : 'The signing key could not be exported.';
  return body?.message ? `${what} ${body.message}` : what;
}
