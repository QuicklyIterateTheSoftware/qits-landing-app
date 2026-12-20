import type { Consumed } from '@qits/angular';
import type {
  ListAuditResponses,
  ListTokensResponses,
  MintTokenResponses,
} from '../../api/onboarding';

/**
 * What the Onboarding page reads from qits-onboarding's answers (qits-4234, epic qits-2749). Each
 * operation over them (`onboarding.operations.ts`) narrows its answer to its list, so nothing can
 * read any other field, and its pact spec passes the same list as `consumes`. To read another
 * field, add it here.
 */

/**
 * `MINT_TOKEN`: the token just minted, shown once: the token itself, the redeem page with the token
 * in its fragment (`pageUrl`, also drawn as a QR code), the ready-made one-line command (`line`),
 * and the kind, label and expiry that name it. `id` keys nothing shown but the token's row.
 */
export const MINT_TOKEN = ['id', 'kind', 'label', 'expiresAt', 'token', 'pageUrl', 'line'] as const;

/** The token just minted, cut to what the page reads. */
export type MintedToken = Consumed<MintTokenResponses[201], typeof MINT_TOKEN>;

/**
 * `TOKEN_LIST`: the tokens, newest first, for the Tokens table: label, kind, state, who minted it
 * and when, when it expires, when it was redeemed and the peer it bought. `id` keys the row's
 * Revoke and its Audit.
 */
export const LIST_TOKENS = [
  'tokens[].id',
  'tokens[].kind',
  'tokens[].label',
  'tokens[].state',
  'tokens[].mintedBy',
  'tokens[].mintedAt',
  'tokens[].expiresAt',
  'tokens[].redeemedAt',
  'tokens[].peerId',
  'tokens[].peerName',
] as const;

/** One token, cut to what the Tokens table reads. */
export type TokenEntry = NonNullable<
  Consumed<ListTokensResponses[200], typeof LIST_TOKENS>['tokens']
>[number];

/** `TOKEN_REVOKE`: the token as revoked; the page checks it came back REVOKED. */
export const REVOKE_TOKEN = ['state'] as const;

/**
 * `AUDIT_LIST`: the audit, newest first, for the Audit table: when, what (mint, revoke, redeem,
 * adopt), how it ended and why, who did it, the token's kind and id (named by its label where the
 * Tokens table holds it), the peer and the detail. `id` keys the row.
 */
export const LIST_AUDIT = [
  'entries[].id',
  'entries[].at',
  'entries[].actor',
  'entries[].operation',
  'entries[].tokenId',
  'entries[].kind',
  'entries[].outcome',
  'entries[].reason',
  'entries[].peerId',
  'entries[].detail',
] as const;

/** One audit entry, cut to what the Audit table reads. */
export type AuditEntry = NonNullable<
  Consumed<ListAuditResponses[200], typeof LIST_AUDIT>['entries']
>[number];

/**
 * The refusal body's fields a write reads: the service's code (`bad-request`, `not-active`,
 * `not-found`, `upstream`) and its own words (`detail`).
 */
export const ONBOARDING_REFUSAL = ['error', 'detail'] as const;
