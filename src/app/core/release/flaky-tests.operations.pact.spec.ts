import { mergedDoors } from '../../../testing/merged-doors';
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
import { heldBy, releaseGoldenMasters } from '../../../testing/golden-masters';
import { assertPactPart } from '../../../testing/pact-part';
import { PROJECT_FLAKY_TESTS } from './flaky-tests.operations';

const masters = mergedDoors(releaseGoldenMasters);

/**
 * The Flaky tests page's part of `pacts/qits-landing-app_qits-release-service.json` (qits-4741,
 * `assertPactPart`): "a project with a flaky test", one test that failed twice, its ticket filed.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const FLAKY = 'a project with a flaky test';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-flaky-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

describe('qits-landing-app → qits-release-service pact: flaky tests', () => {
  afterAll(() => {
    releaseClient.setConfig({ baseUrl: '' });
    try {
      assertPactPart(
        join(dir, `${CONSUMER}-${PROVIDER}.json`),
        resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`),
        [PROJECT_FLAKY_TESTS.operationId],
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('show-flaky-tests: the project’s flaky tests with their last failure and ticket', () =>
    addGoldenInteraction(pact, masters, {
      provider: PROVIDER,
      state: FLAKY,
      operationId: PROJECT_FLAKY_TESTS.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-flaky-tests' },
      // `projectSlug` only once the recording of two projects is pinned (qits-5892).
      consumes: heldBy(
        masters,
        FLAKY,
        PROJECT_FLAKY_TESTS.operationId,
        PROJECT_FLAKY_TESTS.consumes,
      ),
    }).executeTest(async (server) => {
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideHttpClient(withFetch()),
          provideHeyApiClient(releaseClient),
        ],
      });
      releaseClient.setConfig({ baseUrl: server.url });
      const { projectId } = masters.operation(FLAKY, PROJECT_FLAKY_TESTS.operationId).params;
      const { data, error } = await TestBed.runInInjectionContext(() =>
        PROJECT_FLAKY_TESTS.fetch({ query: { project: [projectId] } }),
      );
      expect(error).toBeUndefined();
      expect(data?.tests?.[0]?.failures).toBe(2);
      expect(data?.tests?.[0]?.lines).toEqual(['lease_test.go:27: got RUNNING, want QUEUED']);
      expect(data?.tests?.[0]?.ticket).toBe('qits-900');
    }));
});
