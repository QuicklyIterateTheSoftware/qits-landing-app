import { qitsOperation } from '@qits/angular';
import { listAudit, listTokens, mintToken, revokeToken } from '../../api/onboarding';
import {
  LIST_AUDIT,
  LIST_TOKENS,
  MINT_TOKEN,
  ONBOARDING_REFUSAL,
  REVOKE_TOKEN,
} from './onboarding.consumes';

/**
 * qits-onboarding's private doors (epic qits-2749) declared as operations, for the Onboarding page
 * (`onboarding.page.ts`, qits-4234), which reads them through `qitsResource` and writes through
 * `qitsMutation`; `onboarding.operations.pact.spec.ts` binds each with the same provider,
 * operationId and `consumes`.
 *
 * The reads answer qits:admin, qits:system and qits:agent; the writes qits:admin and qits:system
 * only, everyone else a 403 without a body. The public redeem doors are the redeem page's and the
 * CLI's, never this page's.
 */

/**
 * Mints a one-time token (`mintToken`, `POST /onboarding/api/tokens`, body `{kind, label, ttl?,
 * targetId?}`): 201 and the token, answered this once. 400 `bad-request` (a broken rule, a target
 * qits-system does not know; `detail` says which), 502 `upstream` (qits-system could not say).
 */
export const TOKEN_MINT = qitsOperation({
  provider: 'qits-onboarding-goservice',
  operationId: 'mintToken',
  method: 'POST',
  call: mintToken,
  consumes: MINT_TOKEN,
  errorConsumes: ONBOARDING_REFUSAL,
});

/** The tokens, newest first (`listTokens`; `?state=` and `?kind=` narrow it), the Tokens table. */
export const TOKEN_LIST = qitsOperation({
  provider: 'qits-onboarding-goservice',
  operationId: 'listTokens',
  method: 'GET',
  call: listTokens,
  consumes: LIST_TOKENS,
});

/**
 * Revokes an ACTIVE token (`revokeToken`, `DELETE /onboarding/api/tokens/{id}`): the token as it
 * now is, REVOKED. 409 `not-active` (redeemed, expired or revoked already), 404 `not-found`.
 */
export const TOKEN_REVOKE = qitsOperation({
  provider: 'qits-onboarding-goservice',
  operationId: 'revokeToken',
  method: 'DELETE',
  call: revokeToken,
  consumes: REVOKE_TOKEN,
  errorConsumes: ONBOARDING_REFUSAL,
});

/** The audit, newest first (`listAudit`; `?tokenId=` narrows it to one token), the Audit table. */
export const AUDIT_LIST = qitsOperation({
  provider: 'qits-onboarding-goservice',
  operationId: 'listAudit',
  method: 'GET',
  call: listAudit,
  consumes: LIST_AUDIT,
});
