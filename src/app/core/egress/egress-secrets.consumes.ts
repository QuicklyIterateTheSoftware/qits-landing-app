import type { Consumed } from '@qits/angular';
import type { ListEgressSecretsResponses, TestEgressSecretResponses } from '../../api/egress';

/**
 * What the System section's Egress secrets page (`/system/egress/secrets`, qits-5777) reads of
 * qits-egress-goservice's secret management doors. `egress-secrets.operations.ts` declares each as
 * `consumes`, so nothing else can be read, and `egress-secrets.operations.pact.spec.ts` binds the
 * same lists.
 */

/**
 * `EGRESS_SECRETS` (`listEgressSecrets`): every secret held by `qits-egress-goservice` — grant
 * secrets (`GRANT_SECRET`), managed harness OAuth logins (`HARNESS_OAUTH`), and OAuth client
 * secrets (`OAUTH_CLIENT_SECRET`) — with observed health state, expiry, open issue, routes,
 * intercepted hosts, prefilled token metadata, management link, and single-statement CLI
 * replacement command — never a secret value, token, client secret, or hash.
 */
export const LIST_EGRESS_SECRETS = [
  'secrets[].name',
  'secrets[].shortName',
  'secrets[].kind',
  'secrets[].testable',
  'secrets[].projectSlug',
  'secrets[].settingKey',
  'secrets[].command',
  'secrets[].managePath',
  'secrets[].configured',
  'secrets[].status',
  'secrets[].consecutive401',
  'secrets[].first401At',
  'secrets[].last401At',
  'secrets[].lastAcceptedAt',
  'secrets[].expiresAt',
  'secrets[].refreshExpiresAt',
  'secrets[].lastRefreshAt',
  'secrets[].lastRefreshError',
  'secrets[].lastProbeAt',
  'secrets[].lastProbeStatus',
  'secrets[].openIssue',
  'secrets[].accountLabel',
  'secrets[].routes[].principal',
  'secrets[].routes[].name',
  'secrets[].routes[].target',
  'secrets[].routes[].inject',
  'secrets[].routes[].methods',
  'secrets[].hosts',
  'secrets[].provider',
  'secrets[].description',
  'secrets[].createTokenUrl',
  'secrets[].createTokenNote',
  'secrets[].permissions',
  'inventory[].name',
  'inventory[].shortName',
  'inventory[].kind',
  'inventory[].testable',
  'inventory[].projectSlug',
  'inventory[].settingKey',
  'inventory[].command',
  'inventory[].managePath',
  'inventory[].configured',
  'inventory[].status',
  'inventory[].consecutive401',
  'inventory[].first401At',
  'inventory[].last401At',
  'inventory[].lastAcceptedAt',
  'inventory[].expiresAt',
  'inventory[].refreshExpiresAt',
  'inventory[].lastRefreshAt',
  'inventory[].lastRefreshError',
  'inventory[].lastProbeAt',
  'inventory[].lastProbeStatus',
  'inventory[].openIssue',
  'inventory[].accountLabel',
  'inventory[].routes[].principal',
  'inventory[].routes[].name',
  'inventory[].routes[].target',
  'inventory[].routes[].inject',
  'inventory[].routes[].methods',
  'inventory[].hosts',
  'inventory[].provider',
  'inventory[].description',
  'inventory[].createTokenUrl',
  'inventory[].createTokenNote',
  'inventory[].permissions',
] as const;

/** The unified egress secrets response, cut to what the page reads. */
export type EgressSecretList = Consumed<
  ListEgressSecretsResponses[200],
  typeof LIST_EGRESS_SECRETS
>;

/** One secret entry in the unified egress inventory, cut to what the page reads. */
export type EgressSecret = EgressSecretList['inventory'][number];

/**
 * `TEST_EGRESS_SECRET_OP` (`testEgressSecret`): the result of probing the secret's adopted target
 * with the stored secret (`{ stored: true }`).
 */
export const TEST_EGRESS_SECRET = ['accepted', 'status', 'target', 'detail', 'expiresAt'] as const;

/** One probe result, cut to what the page reads. */
export type EgressSecretTestResult = Consumed<
  TestEgressSecretResponses[200],
  typeof TEST_EGRESS_SECRET
>;

/** Error body returned by `qits-egress-goservice` on 400/403/404/422/502. */
export const EGRESS_SECRET_REFUSAL = ['error'] as const;
