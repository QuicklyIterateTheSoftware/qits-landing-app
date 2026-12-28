import { qitsOperation } from '@qits/angular';
import {
  fileParityTicket,
  getProjectParity,
  getReleaseRequestReports,
  ignoreParityEntry,
} from '../../api/release';
import {
  FILE_PARITY_TICKET,
  GET_PROJECT_PARITY,
  GET_RELEASE_REQUEST_REPORTS,
  IGNORE_PARITY_ENTRY,
  PARITY_REFUSAL,
} from './parity.consumes';

/**
 * qits-release-service's CLI/landing feature parity doors (qits-3721) declared as operations;
 * `parity.operations.pact.spec.ts` binds each with the same provider, operationId and `consumes`.
 * The qits CLI consumes the same four.
 */

/**
 * A request's reports (`getReleaseRequestReports`,
 * `GET /release/api/repositories/{repoId}/release-requests/{requestId}/reports`): its fold's
 * parity report, or `parity: null` before the fold has one. The release request page's Reports tab.
 */
export const RELEASE_REQUEST_REPORTS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestReports',
  method: 'GET',
  call: getReleaseRequestReports,
  consumes: GET_RELEASE_REQUEST_REPORTS,
});

/**
 * The project's parity state (`getProjectParity`, `GET /release/api/projects/{projectId}/parity`):
 * each mirrored repository's report at its newest release, its own operations only, with each
 * entry's actions. The Feature parity page and the Components tiles' `<n> unmatched`.
 */
export const PROJECT_PARITY = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getProjectParity',
  method: 'GET',
  call: getProjectParity,
  consumes: GET_PROJECT_PARITY,
});

/**
 * Add / Remove (`fileParityTicket`, `POST /release/api/projects/{projectId}/parity/tickets`, body
 * `{provider, operationId, madeBy, kind}`): files a ticket to make the operation in the app that
 * lacks it, or to drop it from the app that makes it. 201 filed now, 200 filed before (the same
 * ticket). Any person or agent of the project.
 */
export const FILE_PARITY_TICKET_WRITE = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'fileParityTicket',
  method: 'POST',
  call: fileParityTicket,
  consumes: FILE_PARITY_TICKET,
  errorConsumes: PARITY_REFUSAL,
});

/**
 * Ignore (`ignoreParityEntry`, `POST /release/api/projects/{projectId}/parity/ignores`, body
 * `{provider, operationId, madeBy, reason}`): commits the exclusion into the lacking app's
 * `release.yml` on a maintenance branch and puts it on that app's release request. Admins only
 * (`qits:admin` or `qits:admin-agent`; 403, no body, for anybody else); 409 when the lacking app already ignores it.
 */
export const IGNORE_PARITY_ENTRY_WRITE = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'ignoreParityEntry',
  method: 'POST',
  call: ignoreParityEntry,
  consumes: IGNORE_PARITY_ENTRY,
  errorConsumes: PARITY_REFUSAL,
});
