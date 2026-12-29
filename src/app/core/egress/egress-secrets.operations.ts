import { qitsOperation } from '@qits/angular';
import { listEgressSecrets, testEgressSecret } from '../../api/egress';
import {
  EGRESS_SECRET_REFUSAL,
  LIST_EGRESS_SECRETS,
  TEST_EGRESS_SECRET,
} from './egress-secrets.consumes';

/**
 * qits-egress-goservice's secret health and probe doors (qits-5777) declared as operations, for
 * the System section's Egress secrets page (`SystemEgressSecretsPage`).
 * `egress-secrets.operations.pact.spec.ts` binds each with the same provider (`qits-egress-service`,
 * as `qits-egress-goservice` declares in its `release.yml`), operationId and `consumes`.
 *
 * `GET /egress/api/secrets` answers `qits:admin`, `qits:admin-agent`, `qits:desk-admin`,
 * `qits:agent`, and `qits:system`. `POST /egress/api/secrets/{secret}/test` answers `qits:admin`,
 * `qits:admin-agent`, and `qits:system` ONLY (ordinary agents receive 403).
 */

/** Every egress secret declared in the adopted grant table, its health state, and metadata. */
export const EGRESS_SECRETS = qitsOperation({
  provider: 'qits-egress-service',
  operationId: 'listEgressSecrets',
  method: 'GET',
  call: listEgressSecrets,
  consumes: LIST_EGRESS_SECRETS,
});

/** Probes one declared secret's adopted target with `stored: true` (admins and system only). */
export const TEST_EGRESS_SECRET_OP = qitsOperation({
  provider: 'qits-egress-service',
  operationId: 'testEgressSecret',
  method: 'POST',
  call: testEgressSecret,
  consumes: TEST_EGRESS_SECRET,
  errorConsumes: EGRESS_SECRET_REFUSAL,
});
