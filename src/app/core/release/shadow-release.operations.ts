import { qitsOperation } from '@qits/angular';
import {
  getReleaseRequest,
  getReleaseRequestStepLog,
  getShadowSummary,
  listProjectReleaseRequests,
  listShadowPairs,
} from '../../api/release';
import {
  GET_MIRROR_REQUEST,
  GET_MIRROR_STEP_LOG,
  GET_SHADOW_SUMMARY,
  LIST_PROJECT_RELEASES,
  LIST_SHADOW_PAIRS,
} from './shadow-release.consumes';

/**
 * qits-release-service's reads of the shadow run (epic qits-3367, feature qits-3380), declared as
 * operations. Every one is a read; the app writes nothing to the new service.
 * `shadow-release.operations.pact.spec.ts` binds each with the same provider, operationId and
 * `consumes`.
 */

/**
 * The shadow run's pairs (`listShadowPairs`): with `repoId`, one repository's; without, all of
 * them (the project's list and the Shadow run page keep the open project's).
 */
export const SHADOW_PAIRS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listShadowPairs',
  method: 'GET',
  call: listShadowPairs,
  consumes: LIST_SHADOW_PAIRS,
});

/** The shadow run in sum (`getShadowSummary`). */
export const SHADOW_SUMMARY = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getShadowSummary',
  method: 'GET',
  call: getShadowSummary,
  consumes: GET_SHADOW_SUMMARY,
});

/** One mirror request with its standing checkout (`getReleaseRequest`). */
export const MIRROR_REQUEST = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequest',
  method: 'GET',
  call: getReleaseRequest,
  consumes: GET_MIRROR_REQUEST,
});

/** One page of a step's log (`getReleaseRequestStepLog`), read when a person opens it. */
export const MIRROR_STEP_LOG = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestStepLog',
  method: 'GET',
  call: getReleaseRequestStepLog,
  consumes: GET_MIRROR_STEP_LOG,
});

/**
 * Every request of one project (`listProjectReleaseRequests?state=all`, qits-3653), for each
 * repository's last release on the Components page.
 */
export const PROJECT_RELEASES = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listProjectReleaseRequests',
  method: 'GET',
  call: listProjectReleaseRequests,
  consumes: LIST_PROJECT_RELEASES,
});
