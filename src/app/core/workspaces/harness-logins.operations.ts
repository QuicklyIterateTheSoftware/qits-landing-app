import { qitsOperation } from '@qits/angular';
import {
  cancelSignIn,
  getSignIn,
  listLogins,
  startSignIn,
  submitSignInCode,
} from '../../api/workspaces';
import { LIST_HARNESS_LOGINS, SIGN_IN_REFUSAL, SIGN_IN_STATUS } from './harness-logins.consumes';

/**
 * Platform-wide harness sign-in operations on `qits-workspaces-goservice` (qits-5830):
 * reads shared Claude and Antigravity egress status and drives interactive OAuth sign-ins
 * from `/agent-configuration` without a target selector.
 */

/** Shared Claude and Antigravity login status from `qits-egress` (`GET /workspaces/api/logins`). */
export const HARNESS_LOGINS = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'listLogins',
  method: 'GET',
  call: listLogins,
  consumes: LIST_HARNESS_LOGINS,
});

/** Starts an interactive sign-in for `claude` or `agy` (`POST /workspaces/api/sign-ins`). */
export const HARNESS_SIGN_IN_START = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'startSignIn',
  method: 'POST',
  call: startSignIn,
  consumes: SIGN_IN_STATUS,
  errorConsumes: SIGN_IN_REFUSAL,
});

/** Reads the current status of a running sign-in (`GET /workspaces/api/sign-ins/{signInId}`). */
export const HARNESS_SIGN_IN_READ = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'getSignIn',
  method: 'GET',
  call: getSignIn,
  consumes: SIGN_IN_STATUS,
  errorConsumes: SIGN_IN_REFUSAL,
});

/** Submits the browser's authorization code (`POST /workspaces/api/sign-ins/{signInId}/code`). */
export const HARNESS_SIGN_IN_CODE = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'submitSignInCode',
  method: 'POST',
  call: submitSignInCode,
  consumes: SIGN_IN_STATUS,
  errorConsumes: SIGN_IN_REFUSAL,
});

/** Cancels a running sign-in (`DELETE /workspaces/api/sign-ins/{signInId}`). */
export const HARNESS_SIGN_IN_CANCEL = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'cancelSignIn',
  method: 'DELETE',
  call: cancelSignIn,
  consumes: SIGN_IN_STATUS,
  errorConsumes: SIGN_IN_REFUSAL,
});
