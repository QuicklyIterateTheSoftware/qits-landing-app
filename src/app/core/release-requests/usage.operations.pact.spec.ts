import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { addGoldenInteraction } from '@qits/angular/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import { assertPactPart } from '../../../testing/pact-part';
import { releaseGoldenMasters as masters } from '../../../testing/golden-masters';
import { RELEASE_USAGE } from './usage.operations';

/** The Reports tab's use (qits-5539) of `pacts/qits-landing-app_qits-release-service.json`, from qits-release's recording. */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const STATE = 'a failed release request with its measured use';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-usage-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

describe('qits-landing-app → qits-release-service pact: usage', () => {
  afterAll(() => {
    releaseClient.setConfig({ baseUrl: '' });
    try {
      assertPactPart(
        join(dir, `${CONSUMER}-${PROVIDER}.json`),
        COMMITTED,
        [RELEASE_USAGE.operationId],
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('show-release-request-usage: the Reports tab reads what a failed request used', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: STATE,
      operationId: RELEASE_USAGE.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-release-request-usage' },
      consumes: RELEASE_USAGE.consumes,
    }).executeTest(async (server) => {
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideHttpClient(withFetch()),
          provideHeyApiClient(releaseClient),
        ],
      });
      releaseClient.setConfig({ baseUrl: server.url });
      const { params } = masters.operation(STATE, RELEASE_USAGE.operationId);
      const path = { repoId: params['repoId'], requestId: params['requestId'] };
      const { data } = await TestBed.runInInjectionContext(() => RELEASE_USAGE.fetch({ path }));
      expect(data?.containers?.[0].points).toHaveLength(2);
      expect(data?.steps?.[0].shortage).toContain('short of CPU');
    }));
});
