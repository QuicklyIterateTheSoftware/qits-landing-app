import type { Consumed } from '@qits/angular';
import type { GetSignInResponses, ListLoginsResponses } from '../../api/workspaces';

/**
 * What the app reads from qits-workspaces' platform-wide harness sign-in doors (qits-5830):
 * `GET /workspaces/api/logins` and `POST/GET/DELETE /workspaces/api/sign-ins*`.
 */

/** `HARNESS_LOGINS`: Claude and Antigravity status as `qits-egress` knows it. */
export const LIST_HARNESS_LOGINS = [
  'logins[].harness',
  'logins[].held',
  'logins[].usable',
  'logins[].state',
  'logins[].expiresAt',
  'logins[].refreshExpiresAt',
  'logins[].idTokenEmail',
  'logins[].source',
  'logins[].updatedAt',
  'logins[].lastRefreshAt',
  'logins[].lastRefreshError',
  'logins[].activeSignInId',
] as const;

export type HarnessLoginsAnswer = Consumed<ListLoginsResponses[200], typeof LIST_HARNESS_LOGINS>;
export type HarnessLoginRow = HarnessLoginsAnswer['logins'][number];

/** `HARNESS_SIGN_IN_*`: one interactive harness sign-in flow. */
export const SIGN_IN_STATUS = [
  'signInId',
  'harness',
  'state',
  'url',
  'detail',
  'startedAt',
  'updatedAt',
] as const;

export type HarnessSignInFlow = Consumed<GetSignInResponses[200], typeof SIGN_IN_STATUS>;

/** `ApiError` body on sign-in refusals (`400`, `404`, `409 SIGN_IN_RUNNING`, `503`). */
export const SIGN_IN_REFUSAL = ['code', 'message'] as const;
