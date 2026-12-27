import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as idpClient } from '../../api/idp/client.gen';
import { provideHeyApiClient } from '../../api/idp/client/client.gen';
import { addGoldenInteraction, assertPactPart } from '@qits/angular/testing';
import { idpGoldenMasters as masters } from '../../../testing/golden-masters';
import { signInAs, stateBearer } from '../../../testing/state-bearer';
import { deviceLinkOf } from './device-links';
import { DEVICE_LINK } from './device-links.operations';

/**
 * qits-landing-app's pact with qits-idp-service for Add device's link (qits-5480,
 * `device-links.operations.ts`), a part of `pacts/qits-landing-app_qits-idp-service.json` beside
 * `user-subjects.operations.pact.spec.ts`: a person makes a token for a device of their own. The
 * recording sends no body; the page sends a `ttl`, which the idp's document has.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-idp-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const STATE = 'a token for a device, read by its user signed in to the CLI';

describe('qits-landing-app → qits-idp-service pact: the link that connects a device', () => {
  it('declares the provider this spec binds', () => {
    expect(DEVICE_LINK.provider).toBe(PROVIDER);
  });

  const dir = mkdtempSync(join(tmpdir(), 'qits-landing-idp-links-pact-'));
  const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

  afterAll(() => {
    idpClient.setConfig({ baseUrl: '' });
    try {
      assertPactPart(
        join(dir, `${CONSUMER}-${PROVIDER}.json`),
        COMMITTED,
        [DEVICE_LINK.operationId],
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('show-device-link: the link and when it ends', () => {
    signInAs(masters, STATE, DEVICE_LINK.operationId);
    return addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: DEVICE_LINK.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-device-link' },
      consumes: DEVICE_LINK.consumes,
    }).executeTest(async (server) => {
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideHttpClient(withFetch(), withInterceptors([stateBearer])),
          provideHeyApiClient(idpClient),
        ],
      });
      idpClient.setConfig({ baseUrl: server.url });
      const { data, error } = await TestBed.runInInjectionContext(() => DEVICE_LINK.fetch({}));
      expect(error).toBeUndefined();
      expect(deviceLinkOf(data)?.url).toBeTruthy();
      expect(data?.expiresAt).toBeTruthy();
    });
  });
});
