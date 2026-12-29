import type { Consumed } from '@qits/angular';
import type { ListEgressSecretsResponses, TestEgressSecretResponses } from '../../api/egress';

/**
 * What the System section's Egress secrets page (`/system/egress/secrets`, qits-5777) reads of
 * qits-egress-goservice's secret management doors. `egress-secrets.operations.ts` declares each as
 * `consumes`, so nothing else can be read, and `egress-secrets.operations.pact.spec.ts` binds the
 * same lists.
 */

/**
 * `EGRESS_SECRETS` (`listEgressSecrets`): every egress secret declared in the adopted grant table,
 * its observed health state, expiry, open issue, routes, prefilled token metadata, and
 * single-statement CLI replacement command — never a secret value or hash.
 */
export const LIST_EGRESS_SECRETS = [
  'secrets[].name',
  'secrets[].shortName',
  'secrets[].projectSlug',
  'secrets[].settingKey',
  'secrets[].command',
  'secrets[].configured',
  'secrets[].status',
  'secrets[].consecutive401',
  'secrets[].first401At',
  'secrets[].last401At',
  'secrets[].lastAcceptedAt',
  'secrets[].expiresAt',
  'secrets[].lastProbeAt',
  'secrets[].lastProbeStatus',
  'secrets[].openIssue',
  'secrets[].routes[].principal',
  'secrets[].routes[].name',
  'secrets[].routes[].target',
  'secrets[].routes[].inject',
  'secrets[].routes[].methods',
  'secrets[].provider',
  'secrets[].description',
  'secrets[].createTokenUrl',
  'secrets[].createTokenNote',
  'secrets[].permissions',
] as const;

/** The declared egress secrets list, cut to what the page reads. */
export type EgressSecretList = Consumed<
  ListEgressSecretsResponses[200],
  typeof LIST_EGRESS_SECRETS
>;

/** One declared egress secret, cut to what the page reads. */
export type EgressSecret = EgressSecretList['secrets'][number];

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
