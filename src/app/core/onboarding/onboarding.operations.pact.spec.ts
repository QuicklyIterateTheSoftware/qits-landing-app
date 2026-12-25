import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { QitsOperationIdentity } from '@qits/angular';
import { addGoldenInteraction, assertPactFile } from '@qits/angular/testing';
import { client as onboardingClient } from '../../api/onboarding/client.gen';
import { provideHeyApiClient } from '../../api/onboarding/client/client.gen';
import type { MintTokenRequest } from '../../api/onboarding';
import type { InteractionSlug } from '../../interactions';
import { onboardingGoldenMasters as masters } from '../../../testing/golden-masters';
import { downloadKeyOf } from '$core/network-access/android-app';
import { mintRefusal, revokeRefusal } from './onboarding';
import { AUDIT_LIST, TOKEN_LIST, TOKEN_MINT, TOKEN_REVOKE } from './onboarding.operations';

/**
 * qits-landing-app's pact with qits-onboarding-goservice (qits-4234, epic qits-2749), in
 * `pacts/qits-landing-app_qits-onboarding-goservice.json`: the Onboarding page's operations
 * (`onboarding.operations.ts`). They are the only users of the qits-onboarding client, so this
 * file is the whole pact.
 *
 * - Mint (`mint-onboarding-token`): a DEVICE token for 24h in "no onboarding tokens", a TARGET
 *   token in "a target registered in qits-system" (recorded without a TTL), each answered once with
 *   its token, page and line; refused (400 `bad-request`, its `error` and `detail`) in "a target
 *   qits-system does not know".
 * - The tokens (`show-onboarding-tokens`): every token, in "no onboarding tokens" (the recorded
 *   empty list); narrowed by state and kind (`filter-onboarding-tokens`) in "an active device
 *   token", which records the row's fields.
 * - Revoke (`revoke-onboarding-token`): 200 REVOKED in "an active device token"; 409 `not-active`
 *   in "a revoked device token"; 404 `not-found` in "no token with the given id".
 * - The audit (`show-onboarding-audit`): every entry, in "no onboarding tokens" (empty); one
 *   token's (`show-onboarding-token-audit`) in "an active device token", which records an entry.
 *
 * Each interaction comes from the operation itself (`OP.operationId`, `OP.consumes`; `OP.provider`
 * checked against the spec's literal provider), and each test runs the operation's own `fetch`
 * against the mock server.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-onboarding-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const NO_TOKENS = 'no onboarding tokens';
const ACTIVE = 'an active device token';
const REVOKED = 'a revoked device token';
const UNKNOWN_ID = 'no token with the given id';
const TARGET = 'a target registered in qits-system';
const UNKNOWN_TARGET = 'a target qits-system does not know';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-onboarding-operations-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` against the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(onboardingClient),
    ],
  });
  onboardingClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

/** The interaction for `op` in `state`, triggered by `interaction`; `op` must be `PROVIDER`'s. */
const given = (
  op: QitsOperationIdentity & { readonly consumes: readonly string[] },
  state: string,
  interaction: InteractionSlug,
  consumes: readonly string[] = op.consumes,
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction },
    consumes,
  });
};

/** `state`'s param `name` for `operationId`, as the golden masters froze it. */
const param = (state: string, operationId: string, name: string) =>
  masters.operation(state, operationId).params[name];

/**
 * The mint body `state` recorded; a `{targetId}` in it is the state's param already
 * (`onboardingGoldenMasters`, `paramsInBody`), so the pact and this call send the same id.
 */
const recordedMint = (state: string): MintTokenRequest =>
  masters.operation(state, TOKEN_MINT.operationId).body as unknown as MintTokenRequest;

describe('qits-landing-app → qits-onboarding-goservice pact: the Onboarding page’s operations', () => {
  afterAll(() => {
    onboardingClient.setConfig({ baseUrl: '' });
    try {
      assertPactFile(join(dir, `${CONSUMER}-${PROVIDER}.json`), COMMITTED, 'QITS_GOLDEN_UPDATE');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('declares the provider this spec binds', () => {
    for (const op of [TOKEN_MINT, TOKEN_LIST, TOKEN_REVOKE, AUDIT_LIST])
      expect(op.provider).toBe(PROVIDER);
  });

  it('mint-onboarding-token: a DEVICE token for 24h, its token, page and line shown once', () =>
    given(TOKEN_MINT, NO_TOKENS, 'mint-onboarding-token').executeTest(async (server) => {
      const body = recordedMint(NO_TOKENS);
      expect(body).toEqual({ kind: 'DEVICE', label: 'laptop', ttl: '24h' });
      const { data, error } = await at(server.url, () => TOKEN_MINT.fetch({ body }));
      expect(error).toBeUndefined();
      expect(data?.kind).toBe('DEVICE');
      expect(data?.token).toMatch(/^qits_onb_d_/);
      expect(data?.pageUrl).toContain(`#t=${data?.token}`);
      expect(data?.line).toContain('curl -fsSL');
      // Since qits-5197 the token carries a download key, which the page's address and the line send.
      const key = downloadKeyOf(data?.token);
      if (key) {
        expect(data?.pageUrl).toContain(`?k=${key}#t=${data?.token}`);
        expect(data?.line).toContain(`-H 'Qits-Key: ${key}'`);
      }
    }));

  it('mint-onboarding-token: a TARGET token for a target qits-system knows', () =>
    given(TOKEN_MINT, TARGET, 'mint-onboarding-token').executeTest(async (server) => {
      const body = recordedMint(TARGET);
      expect(body.targetId).toBe(param(TARGET, TOKEN_MINT.operationId, 'targetId'));
      const { data, error } = await at(server.url, () => TOKEN_MINT.fetch({ body }));
      expect(error).toBeUndefined();
      expect(data?.kind).toBe('TARGET');
      // Quoted since qits-5197: `QITS_ONBOARDING_TOKEN='<token>'`.
      expect(data?.line?.replaceAll("'", '')).toContain(`QITS_ONBOARDING_TOKEN=${data?.token}`);
    }));

  it('mint-onboarding-token: a target qits-system does not know is refused in its own words', () =>
    given(
      TOKEN_MINT,
      UNKNOWN_TARGET,
      'mint-onboarding-token',
      TOKEN_MINT.errorConsumes,
    ).executeTest(async (server) => {
      const body = recordedMint(UNKNOWN_TARGET);
      const { data, error, response } = await at(server.url, () => TOKEN_MINT.fetch({ body }));
      expect(data).toBeUndefined();
      expect(response?.status).toBe(400);
      expect(mintRefusal(error, 400)).toContain('qits-system knows no target');
    }));

  it('show-onboarding-tokens: every token, none minted yet', () =>
    given(TOKEN_LIST, NO_TOKENS, 'show-onboarding-tokens').executeTest(async (server) => {
      const { data, error } = await at(server.url, () => TOKEN_LIST.fetch({}));
      expect(error).toBeUndefined();
      expect(data?.tokens).toEqual([]);
    }));

  it('filter-onboarding-tokens: the ACTIVE DEVICE tokens, each row’s fields', () =>
    given(TOKEN_LIST, ACTIVE, 'filter-onboarding-tokens').executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        TOKEN_LIST.fetch({ query: { state: 'ACTIVE', kind: 'DEVICE' } }),
      );
      expect(error).toBeUndefined();
      const [token] = data?.tokens ?? [];
      expect(token?.id).toBe(param(ACTIVE, TOKEN_LIST.operationId, 'tokenId'));
      expect([token?.kind, token?.state]).toEqual(['DEVICE', 'ACTIVE']);
      expect(token?.mintedBy).toBeTruthy();
      expect(token?.redeemedAt).toBeNull();
    }));

  it('revoke-onboarding-token: an ACTIVE token comes back REVOKED', () =>
    given(TOKEN_REVOKE, ACTIVE, 'revoke-onboarding-token').executeTest(async (server) => {
      const id = param(ACTIVE, TOKEN_REVOKE.operationId, 'tokenId');
      const { data, error } = await at(server.url, () => TOKEN_REVOKE.fetch({ path: { id } }));
      expect(error).toBeUndefined();
      expect(data?.state).toBe('REVOKED');
    }));

  it('revoke-onboarding-token: a token no longer active is a 409', () =>
    given(TOKEN_REVOKE, REVOKED, 'revoke-onboarding-token', TOKEN_REVOKE.errorConsumes).executeTest(
      async (server) => {
        const id = param(REVOKED, TOKEN_REVOKE.operationId, 'tokenId');
        const { error, response } = await at(server.url, () =>
          TOKEN_REVOKE.fetch({ path: { id } }),
        );
        expect(response?.status).toBe(409);
        expect((error as { error?: string } | undefined)?.error).toBe('not-active');
        expect(revokeRefusal(error, 409)).toContain('no longer active');
      },
    ));

  it('revoke-onboarding-token: an unknown id is a 404', () =>
    given(
      TOKEN_REVOKE,
      UNKNOWN_ID,
      'revoke-onboarding-token',
      TOKEN_REVOKE.errorConsumes,
    ).executeTest(async (server) => {
      const id = param(UNKNOWN_ID, TOKEN_REVOKE.operationId, 'tokenId');
      const { error, response } = await at(server.url, () => TOKEN_REVOKE.fetch({ path: { id } }));
      expect(response?.status).toBe(404);
      expect((error as { error?: string } | undefined)?.error).toBe('not-found');
    }));

  it('show-onboarding-audit: every entry, none recorded yet', () =>
    given(AUDIT_LIST, NO_TOKENS, 'show-onboarding-audit').executeTest(async (server) => {
      const { data, error } = await at(server.url, () => AUDIT_LIST.fetch({}));
      expect(error).toBeUndefined();
      expect(data?.entries).toEqual([]);
    }));

  it('show-onboarding-token-audit: one token’s entries, its MINT among them', () =>
    given(AUDIT_LIST, ACTIVE, 'show-onboarding-token-audit').executeTest(async (server) => {
      const tokenId = param(ACTIVE, AUDIT_LIST.operationId, 'tokenId');
      const { data, error } = await at(server.url, () => AUDIT_LIST.fetch({ query: { tokenId } }));
      expect(error).toBeUndefined();
      const [entry] = data?.entries ?? [];
      expect(entry?.tokenId).toBe(tokenId);
      expect([entry?.operation, entry?.outcome]).toEqual(['MINT', 'OK']);
    }));
});
