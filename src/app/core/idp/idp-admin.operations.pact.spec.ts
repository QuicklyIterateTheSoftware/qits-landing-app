import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction, assertPactPart } from '@qits/angular/testing';
import { client as idpClient } from '../../api/idp/client.gen';
import { provideHeyApiClient } from '../../api/idp/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { idpGoldenMasters as masters, isRecorded } from '../../../testing/golden-masters';
import { signInAs, stateBearer } from '../../../testing/state-bearer';
import { IDP_ERROR_REFUSAL } from './idp-admin.consumes';
import {
  IDP_DELETE_PASSKEY,
  IDP_DEVICES,
  IDP_INVITATIONS,
  IDP_INVITE_USER,
  IDP_PASSKEYS,
  IDP_REMEMBERED_DEVICES,
  IDP_REVOKE_DEVICE,
  IDP_REVOKE_INVITATION,
  IDP_REVOKE_REMEMBERED_DEVICE,
  IDP_SERVICE_CLIENTS,
  IDP_USERS,
} from './idp-admin.operations';

/**
 * qits-landing-app's pact with qits-idp-service for the native IdP admin pages (`/idp/clients`,
 * `/idp/users`, `/idp/devices`; qits-6073), a part of `pacts/qits-landing-app_qits-idp-service.json`
 * beside `user-subjects.operations.pact.spec.ts` and `device-links.operations.pact.spec.ts`.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-idp-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const OPERATIONS = [
  IDP_SERVICE_CLIENTS.operationId,
  IDP_USERS.operationId,
  IDP_INVITATIONS.operationId,
  IDP_INVITE_USER.operationId,
  IDP_REVOKE_INVITATION.operationId,
  IDP_DEVICES.operationId,
  IDP_REVOKE_DEVICE.operationId,
  IDP_REMEMBERED_DEVICES.operationId,
  IDP_REVOKE_REMEMBERED_DEVICE.operationId,
  IDP_PASSKEYS.operationId,
  IDP_DELETE_PASSKEY.operationId,
] as const;

const ADMIN = 'an admin signed in to the CLI';
const ADMIN_CLIENT = 'a database service client, read by an admin signed in to the CLI';
const ADMIN_OPEN_INVITE = 'an open invitation, read by an admin signed in to the CLI';
const ADMIN_MINT_CONNECT =
  'an admin signed in to the CLI making an invitation that connects a device';
const ADMIN_USED_INVITE =
  'a register token a person registered with, read by an admin signed in to the CLI';
const NOT_AN_ADMIN = 'a person without the admin role signed in to the CLI';
const DEVICES_BEARER = 'a person signed in to the CLI and to git, read with a bearer';
const REMEMBERED_BEARER = 'a remembered device, read with a bearer';
const PASSKEYS_BEARER = 'a registered passkey, read with a bearer';
const LAST_PASSKEY_BEARER = 'a person whose only sign-in is one passkey, calling with a bearer';

const RECORDED =
  isRecorded(ADMIN_CLIENT, IDP_SERVICE_CLIENTS.operationId, masters) &&
  isRecorded(NOT_AN_ADMIN, IDP_SERVICE_CLIENTS.operationId, masters) &&
  isRecorded(ADMIN, IDP_USERS.operationId, masters) &&
  isRecorded(NOT_AN_ADMIN, IDP_USERS.operationId, masters) &&
  isRecorded(ADMIN_OPEN_INVITE, IDP_INVITATIONS.operationId, masters) &&
  isRecorded(NOT_AN_ADMIN, IDP_INVITATIONS.operationId, masters) &&
  isRecorded(ADMIN_MINT_CONNECT, IDP_INVITE_USER.operationId, masters) &&
  isRecorded(NOT_AN_ADMIN, IDP_INVITE_USER.operationId, masters) &&
  isRecorded(ADMIN_OPEN_INVITE, IDP_REVOKE_INVITATION.operationId, masters) &&
  isRecorded(ADMIN_USED_INVITE, IDP_REVOKE_INVITATION.operationId, masters) &&
  isRecorded(DEVICES_BEARER, IDP_DEVICES.operationId, masters) &&
  isRecorded(DEVICES_BEARER, IDP_REVOKE_DEVICE.operationId, masters) &&
  isRecorded(REMEMBERED_BEARER, IDP_REMEMBERED_DEVICES.operationId, masters) &&
  isRecorded(REMEMBERED_BEARER, IDP_REVOKE_REMEMBERED_DEVICE.operationId, masters) &&
  isRecorded(PASSKEYS_BEARER, IDP_PASSKEYS.operationId, masters) &&
  isRecorded(PASSKEYS_BEARER, IDP_DELETE_PASSKEY.operationId, masters) &&
  isRecorded(LAST_PASSKEY_BEARER, IDP_DELETE_PASSKEY.operationId, masters);

const given = (
  pact: PactV4,
  state: string,
  operationId: string,
  slug: InteractionSlug,
  consumes: readonly string[],
) => {
  signInAs(masters, state, operationId);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes,
  });
};

function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch(), withInterceptors([stateBearer])),
      provideHeyApiClient(idpClient),
    ],
  });
  idpClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-idp-service pact: native IdP admin pages', () => {
  it('declares the provider this spec binds', () => {
    for (const op of [
      IDP_SERVICE_CLIENTS,
      IDP_USERS,
      IDP_INVITATIONS,
      IDP_INVITE_USER,
      IDP_REVOKE_INVITATION,
      IDP_DEVICES,
      IDP_REVOKE_DEVICE,
      IDP_REMEMBERED_DEVICES,
      IDP_REVOKE_REMEMBERED_DEVICE,
      IDP_PASSKEYS,
      IDP_DELETE_PASSKEY,
    ]) {
      expect(op.provider).toBe(PROVIDER);
    }
  });

  describe.skipIf(!RECORDED)('recorded by the pinned idp golden masters', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qits-landing-idp-admin-pact-'));
    const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

    afterAll(() => {
      idpClient.setConfig({ baseUrl: '' });
      try {
        assertPactPart(
          join(dir, `${CONSUMER}-${PROVIDER}.json`),
          COMMITTED,
          OPERATIONS,
          'QITS_GOLDEN_UPDATE',
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('show-idp-clients: lists service clients for an admin', () =>
      given(
        pact,
        ADMIN_CLIENT,
        IDP_SERVICE_CLIENTS.operationId,
        'show-idp-clients',
        IDP_SERVICE_CLIENTS.consumes,
      ).executeTest(async (server) => {
        const { data, error } = await at(server.url, () => IDP_SERVICE_CLIENTS.fetch({}));
        expect(error).toBeUndefined();
        expect(data?.length).toBeGreaterThan(0);
        expect(data?.[0]?.clientId).toBeTruthy();
      }));

    it('show-idp-clients: refuses a non-admin with 403', () =>
      given(
        pact,
        NOT_AN_ADMIN,
        IDP_SERVICE_CLIENTS.operationId,
        'show-idp-clients',
        IDP_ERROR_REFUSAL,
      ).executeTest(async (server) => {
        const { response } = await at(server.url, () => IDP_SERVICE_CLIENTS.fetch({}));
        expect(response?.status).toBe(403);
      }));

    it('show-idp-users: lists users for an admin', () =>
      given(pact, ADMIN, IDP_USERS.operationId, 'show-idp-users', IDP_USERS.consumes).executeTest(
        async (server) => {
          const { data, error } = await at(server.url, () => IDP_USERS.fetch({}));
          expect(error).toBeUndefined();
          expect(data?.length).toBeGreaterThan(0);
          expect(data?.[0]?.username).toBeTruthy();
        },
      ));

    it('show-idp-users: refuses a non-admin with 403', () =>
      given(
        pact,
        NOT_AN_ADMIN,
        IDP_USERS.operationId,
        'show-idp-users',
        IDP_ERROR_REFUSAL,
      ).executeTest(async (server) => {
        const { response } = await at(server.url, () => IDP_USERS.fetch({}));
        expect(response?.status).toBe(403);
      }));

    it('show-idp-invitations: lists register tokens for an admin', () =>
      given(
        pact,
        ADMIN_OPEN_INVITE,
        IDP_INVITATIONS.operationId,
        'show-idp-invitations',
        IDP_INVITATIONS.consumes,
      ).executeTest(async (server) => {
        const { data, error } = await at(server.url, () => IDP_INVITATIONS.fetch({}));
        expect(error).toBeUndefined();
        expect(data?.length).toBeGreaterThan(0);
        expect(data?.[0]?.state).toBe('OPEN');
      }));

    it('show-idp-invitations: refuses a non-admin with 403', () =>
      given(
        pact,
        NOT_AN_ADMIN,
        IDP_INVITATIONS.operationId,
        'show-idp-invitations',
        IDP_ERROR_REFUSAL,
      ).executeTest(async (server) => {
        const { response } = await at(server.url, () => IDP_INVITATIONS.fetch({}));
        expect(response?.status).toBe(403);
      }));

    it('invite-idp-user: mints a connecting invitation link for an admin', () =>
      given(
        pact,
        ADMIN_MINT_CONNECT,
        IDP_INVITE_USER.operationId,
        'invite-idp-user',
        IDP_INVITE_USER.consumes,
      ).executeTest(async (server) => {
        const { data, error } = await at(server.url, () =>
          IDP_INVITE_USER.fetch({ body: { connect: true } }),
        );
        expect(error).toBeUndefined();
        expect(data?.id).toBeTruthy();
        expect(data?.privateUrl).toBeTruthy();
      }));

    it('invite-idp-user: refuses a non-admin with 403', () =>
      given(
        pact,
        NOT_AN_ADMIN,
        IDP_INVITE_USER.operationId,
        'invite-idp-user',
        IDP_ERROR_REFUSAL,
      ).executeTest(async (server) => {
        const { response } = await at(server.url, () => IDP_INVITE_USER.fetch({}));
        expect(response?.status).toBe(403);
      }));

    it('revoke-idp-invitation: revokes an open invitation (204)', () =>
      given(
        pact,
        ADMIN_OPEN_INVITE,
        IDP_REVOKE_INVITATION.operationId,
        'revoke-idp-invitation',
        IDP_REVOKE_INVITATION.consumes,
      ).executeTest(async (server) => {
        const { id } = masters.operation(
          ADMIN_OPEN_INVITE,
          IDP_REVOKE_INVITATION.operationId,
        ).params;
        const { response } = await at(server.url, () =>
          IDP_REVOKE_INVITATION.fetch({ path: { id } }),
        );
        expect(response?.status).toBe(204);
      }));

    it('revoke-idp-invitation: refuses revoking a used invitation with 409', () =>
      given(
        pact,
        ADMIN_USED_INVITE,
        IDP_REVOKE_INVITATION.operationId,
        'revoke-idp-invitation',
        IDP_ERROR_REFUSAL,
      ).executeTest(async (server) => {
        const { id } = masters.operation(
          ADMIN_USED_INVITE,
          IDP_REVOKE_INVITATION.operationId,
        ).params;
        const { response } = await at(server.url, () =>
          IDP_REVOKE_INVITATION.fetch({ path: { id } }),
        );
        expect(response?.status).toBe(409);
      }));

    it('show-idp-devices: lists credential families with a person bearer', () =>
      given(
        pact,
        DEVICES_BEARER,
        IDP_DEVICES.operationId,
        'show-idp-devices',
        IDP_DEVICES.consumes,
      ).executeTest(async (server) => {
        const { data, error } = await at(server.url, () => IDP_DEVICES.fetch({}));
        expect(error).toBeUndefined();
        expect(data?.length).toBeGreaterThan(0);
        expect(data?.[0]?.kind).toBeTruthy();
      }));

    it('revoke-idp-device: revokes a credential family with a person bearer (204)', () =>
      given(
        pact,
        DEVICES_BEARER,
        IDP_REVOKE_DEVICE.operationId,
        'revoke-idp-device',
        IDP_REVOKE_DEVICE.consumes,
      ).executeTest(async (server) => {
        const { familyId } = masters.operation(
          DEVICES_BEARER,
          IDP_REVOKE_DEVICE.operationId,
        ).params;
        const { response } = await at(server.url, () =>
          IDP_REVOKE_DEVICE.fetch({ path: { familyId } }),
        );
        expect(response?.status).toBe(204);
      }));

    it('show-idp-remembered-devices: lists remembered browsers with a person bearer', () =>
      given(
        pact,
        REMEMBERED_BEARER,
        IDP_REMEMBERED_DEVICES.operationId,
        'show-idp-remembered-devices',
        IDP_REMEMBERED_DEVICES.consumes,
      ).executeTest(async (server) => {
        const { data, error } = await at(server.url, () => IDP_REMEMBERED_DEVICES.fetch({}));
        expect(error).toBeUndefined();
        expect(data?.length).toBeGreaterThan(0);
        expect(data?.[0]?.label).toBeTruthy();
      }));

    it('revoke-idp-remembered-device: revokes a remembered browser with a person bearer (204)', () =>
      given(
        pact,
        REMEMBERED_BEARER,
        IDP_REVOKE_REMEMBERED_DEVICE.operationId,
        'revoke-idp-remembered-device',
        IDP_REVOKE_REMEMBERED_DEVICE.consumes,
      ).executeTest(async (server) => {
        const { deviceId } = masters.operation(
          REMEMBERED_BEARER,
          IDP_REVOKE_REMEMBERED_DEVICE.operationId,
        ).params;
        const { response } = await at(server.url, () =>
          IDP_REVOKE_REMEMBERED_DEVICE.fetch({ path: { id: deviceId } }),
        );
        expect(response?.status).toBe(204);
      }));

    it('show-idp-passkeys: lists registered passkeys with a person bearer', () =>
      given(
        pact,
        PASSKEYS_BEARER,
        IDP_PASSKEYS.operationId,
        'show-idp-passkeys',
        IDP_PASSKEYS.consumes,
      ).executeTest(async (server) => {
        const { data, error } = await at(server.url, () => IDP_PASSKEYS.fetch({}));
        expect(error).toBeUndefined();
        expect(data?.length).toBeGreaterThan(0);
        expect(data?.[0]?.credentialId).toBeTruthy();
      }));

    it('delete-idp-passkey: removes a registered passkey with a person bearer (204)', () =>
      given(
        pact,
        PASSKEYS_BEARER,
        IDP_DELETE_PASSKEY.operationId,
        'delete-idp-passkey',
        IDP_DELETE_PASSKEY.consumes,
      ).executeTest(async (server) => {
        const { credentialId } = masters.operation(
          PASSKEYS_BEARER,
          IDP_DELETE_PASSKEY.operationId,
        ).params;
        const { response } = await at(server.url, () =>
          IDP_DELETE_PASSKEY.fetch({ path: { credentialId } }),
        );
        expect(response?.status).toBe(204);
      }));

    it('delete-idp-passkey: refuses removing the only passkey with 409', () =>
      given(
        pact,
        LAST_PASSKEY_BEARER,
        IDP_DELETE_PASSKEY.operationId,
        'delete-idp-passkey',
        IDP_ERROR_REFUSAL,
      ).executeTest(async (server) => {
        const { credentialId } = masters.operation(
          LAST_PASSKEY_BEARER,
          IDP_DELETE_PASSKEY.operationId,
        ).params;
        const { response } = await at(server.url, () =>
          IDP_DELETE_PASSKEY.fetch({ path: { credentialId } }),
        );
        expect(response?.status).toBe(409);
      }));
  });
});
