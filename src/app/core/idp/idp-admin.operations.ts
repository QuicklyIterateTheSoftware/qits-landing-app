import { qitsOperation } from '@qits/angular';
import {
  deletePasskey,
  listDevices,
  listPasskeys,
  listRegisterTokens,
  listRememberedDevices,
  listServiceClients,
  listUsers,
  mintRegisterToken,
  revokeDevice,
  revokeRegisterToken,
  revokeRememberedDevice,
} from '../../api/idp';
import {
  IDP_ERROR_REFUSAL,
  LIST_DEVICES,
  LIST_INVITATIONS,
  LIST_PASSKEYS,
  LIST_REMEMBERED_DEVICES,
  LIST_SERVICE_CLIENTS,
  LIST_USERS,
  MINT_INVITATION,
  STATUS_ONLY,
} from './idp-admin.consumes';

/**
 * Operations for the native IdP admin pages (`/idp/clients`, `/idp/users`, `/idp/devices`;
 * qits-6073), bound by `idp-admin.operations.pact.spec.ts`.
 */

/** Every service client registered with the identity provider (`GET /idp/api/service-clients`). */
export const IDP_SERVICE_CLIENTS = qitsOperation({
  provider: 'qits-idp-service',
  operationId: 'listServiceClients',
  method: 'GET',
  call: listServiceClients,
  consumes: LIST_SERVICE_CLIENTS,
  errorConsumes: IDP_ERROR_REFUSAL,
});

/** Every user account on the identity provider (`GET /idp/api/users`). */
export const IDP_USERS = qitsOperation({
  provider: 'qits-idp-service',
  operationId: 'listUsers',
  method: 'GET',
  call: listUsers,
  consumes: LIST_USERS,
  errorConsumes: IDP_ERROR_REFUSAL,
});

/** Every register/device token ever minted (`GET /idp/api/register-tokens`). */
export const IDP_INVITATIONS = qitsOperation({
  provider: 'qits-idp-service',
  operationId: 'listRegisterTokens',
  method: 'GET',
  call: listRegisterTokens,
  consumes: LIST_INVITATIONS,
  errorConsumes: IDP_ERROR_REFUSAL,
});

/** Mints a one-time invitation link (`POST /idp/api/register-tokens`). */
export const IDP_INVITE_USER = qitsOperation({
  provider: 'qits-idp-service',
  operationId: 'mintRegisterToken',
  method: 'POST',
  call: mintRegisterToken,
  consumes: MINT_INVITATION,
  errorConsumes: IDP_ERROR_REFUSAL,
});

/** Revokes an open register/device token (`DELETE /idp/api/register-tokens/{id}`). */
export const IDP_REVOKE_INVITATION = qitsOperation({
  provider: 'qits-idp-service',
  operationId: 'revokeRegisterToken',
  method: 'DELETE',
  call: revokeRegisterToken,
  consumes: STATUS_ONLY,
  errorConsumes: IDP_ERROR_REFUSAL,
});

/** Credential families of the signed-in person (`GET /idp/api/devices`). */
export const IDP_DEVICES = qitsOperation({
  provider: 'qits-idp-service',
  operationId: 'listDevices',
  method: 'GET',
  call: listDevices,
  consumes: LIST_DEVICES,
});

/** Revokes a credential family (`DELETE /idp/api/devices/{familyId}`). */
export const IDP_REVOKE_DEVICE = qitsOperation({
  provider: 'qits-idp-service',
  operationId: 'revokeDevice',
  method: 'DELETE',
  call: revokeDevice,
  consumes: STATUS_ONLY,
});

/** Remembered browsers of the signed-in person (`GET /idp/api/remembered-devices`). */
export const IDP_REMEMBERED_DEVICES = qitsOperation({
  provider: 'qits-idp-service',
  operationId: 'listRememberedDevices',
  method: 'GET',
  call: listRememberedDevices,
  consumes: LIST_REMEMBERED_DEVICES,
});

/** Forgets a remembered browser (`DELETE /idp/api/remembered-devices/{id}`). */
export const IDP_REVOKE_REMEMBERED_DEVICE = qitsOperation({
  provider: 'qits-idp-service',
  operationId: 'revokeRememberedDevice',
  method: 'DELETE',
  call: revokeRememberedDevice,
  consumes: STATUS_ONLY,
});

/** Registered passkeys of the signed-in person (`GET /idp/api/passkeys`). */
export const IDP_PASSKEYS = qitsOperation({
  provider: 'qits-idp-service',
  operationId: 'listPasskeys',
  method: 'GET',
  call: listPasskeys,
  consumes: LIST_PASSKEYS,
});

/** Deletes a passkey (`DELETE /idp/api/passkeys/{credentialId}`). */
export const IDP_DELETE_PASSKEY = qitsOperation({
  provider: 'qits-idp-service',
  operationId: 'deletePasskey',
  method: 'DELETE',
  call: deletePasskey,
  consumes: STATUS_ONLY,
  errorConsumes: IDP_ERROR_REFUSAL,
});
