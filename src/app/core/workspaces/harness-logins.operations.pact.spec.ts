import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction } from '@qits/angular/testing';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../api/workspaces/client/client.gen';
import { workspacesGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import {
  HARNESS_LOGINS,
  HARNESS_SIGN_IN_CANCEL,
  HARNESS_SIGN_IN_CODE,
  HARNESS_SIGN_IN_READ,
  HARNESS_SIGN_IN_START,
} from './harness-logins.operations';

/**
 * The platform-wide harness logins part of qits-landing-app's pact with qits-workspaces-goservice
 * (qits-5830), in `pacts/qits-landing-app_qits-workspaces-goservice.json`.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-workspaces-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS: readonly OwnedOperation[] = ['listLogins'];

const CONFIGURED = 'a configured workspace image';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-harness-logins-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(workspacesClient),
    ],
  });
  workspacesClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-workspaces-goservice pact: harness logins', () => {
  afterAll(() => {
    workspacesClient.setConfig({ baseUrl: '' });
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

  it('declares all harness login and sign-in operations on the same provider', () => {
    for (const op of [
      HARNESS_LOGINS,
      HARNESS_SIGN_IN_START,
      HARNESS_SIGN_IN_READ,
      HARNESS_SIGN_IN_CODE,
      HARNESS_SIGN_IN_CANCEL,
    ]) {
      expect(op.provider).toBe(PROVIDER);
    }
  });

  it('show-harness-logins: reads Claude and Antigravity status from qits-egress', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: CONFIGURED,
      operationId: HARNESS_LOGINS.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-harness-logins' },
      consumes: HARNESS_LOGINS.consumes,
    }).executeTest(async (server) => {
      const { data, error } = await at(server.url, () => HARNESS_LOGINS.fetch({}));
      expect(error).toBeUndefined();
      expect(data?.logins.length).toBeGreaterThan(0);
      expect(data?.logins[0].harness).toBeTruthy();
      expect(data?.logins[0].state).toBeTruthy();
    }));
});
