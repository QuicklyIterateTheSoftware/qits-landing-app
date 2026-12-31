import type {
  ListDevicesResponses,
  ListPasskeysResponses,
  ListRegisterTokensResponses,
  ListRememberedDevicesResponses,
  ListServiceClientsResponses,
  ListUsersResponses,
  MintRegisterTokenResponses,
} from '../../api/idp';
import type { Consumed } from '@qits/angular';
import type { CliDownload } from './device-links.consumes';

/**
 * What the native IdP admin pages (`/idp/clients`, `/idp/users`, `/idp/devices`; qits-6073) read
 * of `qits-idp-service`: `idp-admin.operations.ts` declares each list as `consumes`, and
 * `idp-admin.operations.pact.spec.ts` binds the same lists.
 */

/** `IDP_SERVICE_CLIENTS`: each service client's id, creation time, and last secret rotation. */
export const LIST_SERVICE_CLIENTS = ['[].clientId', '[].createdAt', '[].rotatedAt'] as const;

/** `IDP_USERS`: each person's username, creation time, and roles. */
export const LIST_USERS = ['[].username', '[].createdAt', '[].roles'] as const;

/** `IDP_INVITATIONS`: every register/device token ever minted, without the secret token value. */
export const LIST_INVITATIONS = [
  '[].id',
  '[].state',
  '[].purpose',
  '[].username',
  '[].deviceName',
  '[].mintedByName',
  '[].createdAt',
  '[].expiresAt',
  '[].consumedAt',
  '[].createdUsername',
  '[].revokedAt',
  '[].revokedByName',
] as const;

/**
 * `IDP_INVITE_USER`: a newly minted invitation link that connects a device.
 * `cliDownloads` is optional on the wire (omitted when qits-artifacts is unavailable or in the
 * golden master recording), so it is not listed here.
 */
export const MINT_INVITATION = [
  'id',
  'expiresAt',
  'privateUrl',
  'publicUrl',
  'publicOpen',
] as const;

/** `IDP_DEVICES`: each credential family of the signed-in person. */
export const LIST_DEVICES = [
  '[].id',
  '[].clientId',
  '[].kind',
  '[].createdAt',
  '[].expiresAt',
  '[].revokedAt',
] as const;

/** `IDP_REMEMBERED_DEVICES`: each remembered browser of the signed-in person. */
export const LIST_REMEMBERED_DEVICES = [
  '[].id',
  '[].label',
  '[].lastUsedAt',
  '[].expiresAt',
  '[].current',
] as const;

/** `IDP_PASSKEYS`: each registered WebAuthn passkey of the signed-in person. */
export const LIST_PASSKEYS = ['[].credentialId', '[].aaguid', '[].createdAt'] as const;

/** A 204 write whose body is empty: the pages read only the status. */
export const STATUS_ONLY = [] as const;

/** An IdP refusal's OAuth error body (403 / 409). */
export const IDP_ERROR_REFUSAL = ['error', 'error_description'] as const;

export type ServiceClientList = Consumed<
  ListServiceClientsResponses[200],
  typeof LIST_SERVICE_CLIENTS
>;
export type ServiceClient = ServiceClientList[number];

export type IdpUserList = Consumed<ListUsersResponses[200], typeof LIST_USERS>;
export type IdpUser = IdpUserList[number];

export type IdpInvitationList = Consumed<ListRegisterTokensResponses[200], typeof LIST_INVITATIONS>;
export type IdpInvitation = IdpInvitationList[number];

export type MintedInvitation = Consumed<MintRegisterTokenResponses[201], typeof MINT_INVITATION> & {
  readonly cliDownloads?: readonly CliDownload[];
};

export type IdpDeviceList = Consumed<ListDevicesResponses[200], typeof LIST_DEVICES>;
export type IdpDevice = IdpDeviceList[number];

export type IdpRememberedDeviceList = Consumed<
  ListRememberedDevicesResponses[200],
  typeof LIST_REMEMBERED_DEVICES
>;
export type IdpRememberedDevice = IdpRememberedDeviceList[number];

export type IdpPasskeyList = Consumed<ListPasskeysResponses[200], typeof LIST_PASSKEYS>;
export type IdpPasskey = IdpPasskeyList[number];
