import { qitsOperation } from '@qits/angular';
import { createSigningKey, exportSigningKey, getSigningKey } from '../../api/release';
import {
  CREATE_SIGNING_KEY,
  EXPORT_SIGNING_KEY,
  GET_SIGNING_KEY,
  SIGNING_KEY_REFUSAL,
} from './signing-key.consumes';

/**
 * qits-release's Android signing key doors (qits-4180) declared as operations, for the System
 * section's Signing keys page (`SystemSigningKeysPage`, qits-4182), which reads the key through
 * `qitsResource` and writes through `qitsMutation`; `signing-key.operations.pact.spec.ts` binds
 * each with the same provider, operationId and `consumes`.
 *
 * The read answers the usual read roles; generate and export answer admins only: a person's admin
 * sign-in (`qits:admin`) or an admin agent (`qits:admin-agent`, qits-5558). The desk and ordinary
 * agents get a 403. Without `QITS_RELEASE_SEALING_KEY` qits-release answers both writes 503
 * `sealing-key-missing`; the read answers without it.
 */

/**
 * The stored key (`getSigningKey`, `GET /release/api/signing-keys/android`): its fingerprint,
 * source, created at and by. 404 `no-signing-key` before one is generated or imported.
 */
export const SIGNING_KEY = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getSigningKey',
  method: 'GET',
  call: getSigningKey,
  consumes: GET_SIGNING_KEY,
});

/**
 * Generates the key once (`createSigningKey`, `POST /release/api/signing-keys/android`): 201 and
 * the stored key; 409 `signing-key-exists` when one is stored (a key is never replaced), 503
 * `sealing-key-missing`. The page asks first and never queues it offline.
 */
export const SIGNING_KEY_GENERATE = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'createSigningKey',
  method: 'POST',
  call: createSigningKey,
  consumes: CREATE_SIGNING_KEY,
  errorConsumes: SIGNING_KEY_REFUSAL,
});

/**
 * Hands the key to the admin who names its fingerprint (`exportSigningKey`,
 * `POST /release/api/signing-keys/android/export`, body `{ confirm: <certificateSha256> }`): the
 * keystore (base64) and its password. 400 `confirm-mismatch`, 404 `no-signing-key`, 503
 * `sealing-key-missing`. Every export is published as `SigningKeyExported` naming the caller, and
 * may be done again.
 */
export const SIGNING_KEY_EXPORT = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'exportSigningKey',
  method: 'POST',
  call: exportSigningKey,
  consumes: EXPORT_SIGNING_KEY,
  errorConsumes: SIGNING_KEY_REFUSAL,
});
