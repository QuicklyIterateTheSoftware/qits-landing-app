import type { Consumed } from '@qits/angular';
import type {
  CreateSigningKeyResponses,
  ExportSigningKeyResponses,
  GetSigningKeyResponses,
} from '../../api/release';

/**
 * What the System section's Signing keys page (`/system/signing-keys`, qits-4182) reads of
 * qits-release-service's Android signing key doors (qits-4180). `signing-key.operations.ts`
 * declares each as `consumes`, so nothing else can be read, and
 * `signing-key.operations.pact.spec.ts` binds the same lists.
 */

/**
 * `SIGNING_KEY` (`getSigningKey`): the stored key's fingerprint (`certificateSha256`, uppercase hex
 * pairs joined by colons, as `apksigner` prints it), where it came from (`generated` / `imported`),
 * when and by whom. Never the key itself. A 404 (`no-signing-key`) is "No signing key yet", read by
 * its status alone. Not `kind`: the page reads the one `android` key.
 */
export const GET_SIGNING_KEY = ['certificateSha256', 'source', 'createdAt', 'createdBy'] as const;

/** The stored key, cut to what the page reads. */
export type SigningKey = Consumed<GetSigningKeyResponses[200], typeof GET_SIGNING_KEY>;

/**
 * `CREATE_SIGNING_KEY` (`createSigningKey`): the generated key's fingerprint, which the pact checks
 * is one; the page reads the key again after a 201 (`affects`) and shows that read.
 */
export const CREATE_SIGNING_KEY = ['certificateSha256'] as const;

/** A generated key, cut to what the page reads. */
export type CreatedSigningKey = Consumed<CreateSigningKeyResponses[201], typeof CREATE_SIGNING_KEY>;

/**
 * `EXPORT_SIGNING_KEY` (`exportSigningKey`): the PKCS#12 keystore (base64) and its password, the
 * two files the page saves, and the fingerprint they hold. Not `alias`: always `qits-release`, and
 * the files do not name it.
 */
export const EXPORT_SIGNING_KEY = ['keystore', 'password', 'certificateSha256'] as const;

/** An exported key, cut to what the page saves. */
export type ExportedSigningKey = Consumed<
  ExportSigningKeyResponses[200],
  typeof EXPORT_SIGNING_KEY
>;

/**
 * Every refusal of a signing key write (`SigningKeyProblem`): its `code` (`sealing-key-missing`,
 * `signing-key-exists`, `confirm-mismatch`, `no-signing-key`), which the page turns into its own
 * words, and the service's `message`, said beside them. Each write declares it as `errorConsumes`.
 */
export const SIGNING_KEY_REFUSAL = ['code', 'message'] as const;
