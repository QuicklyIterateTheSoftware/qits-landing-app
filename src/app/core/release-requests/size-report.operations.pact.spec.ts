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
import { heldBy, releaseGoldenMasters as masters } from '../../../testing/golden-masters';
import { SIZE_REPORT } from './size-report.operations';

/**
 * The Reports tab's build sizes part (qits-6145) of
 * `pacts/qits-landing-app_qits-release-service.json`, from qits-release's recordings across
 * AVAILABLE, OUTDATED, PRUNED, NO_SIZES, and NO_REPORT states.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const AVAILABLE = 'a release request with a test report';
const OUTDATED = 'a release request whose newer test report is outdated';
const PRUNED = 'a release request whose test report was pruned';
const NO_SIZES = 'a release request whose test report has no sizes';
const NO_REPORT = 'a release request without a test report';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-size-report-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(releaseClient),
    ],
  });
  releaseClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

const pathOf = (state: string) => {
  const { params } = masters.operation(state, SIZE_REPORT.operationId);
  return { repoId: params['repoId'], requestId: params['requestId'] };
};

describe('qits-landing-app → qits-release-service pact: size report', () => {
  afterAll(() => {
    releaseClient.setConfig({ baseUrl: '' });
    try {
      assertPactPart(
        join(dir, `${CONSUMER}-${PROVIDER}.json`),
        COMMITTED,
        [SIZE_REPORT.operationId],
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    [AVAILABLE, 'AVAILABLE', { outdated: false, hasEntries: true, hasBaseline: true }],
    [OUTDATED, 'AVAILABLE', { outdated: true, hasEntries: true, hasBaseline: true }],
    [PRUNED, 'PRUNED', { outdated: false, hasEntries: false, hasBaseline: true }],
    [NO_SIZES, 'NO_SIZES', { outdated: false, hasEntries: false, hasBaseline: true }],
    [NO_REPORT, 'NO_REPORT', { outdated: false, hasEntries: false, hasBaseline: false }],
  ])(
    'show-release-request-sizes: the Reports tab reads the size report of %s',
    (state, expectedState, expected) =>
      addGoldenInteraction(pact, masters, {
        provider: PROVIDER,
        state,
        operationId: SIZE_REPORT.operationId,
        trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-release-request-sizes' },
        consumes: heldBy(masters, state, SIZE_REPORT.operationId, SIZE_REPORT.consumes),
      }).executeTest(async (server) => {
        const { data } = await at(server.url, () => SIZE_REPORT.fetch({ path: pathOf(state) }));
        expect(data?.state).toBe(expectedState);
        expect(Boolean(data?.report?.outdated)).toBe(expected.outdated);
        expect((data?.entries ?? []).length > 0).toBe(expected.hasEntries);
        expect(Boolean(data?.released)).toBe(expected.hasBaseline);
      }),
  );
});
