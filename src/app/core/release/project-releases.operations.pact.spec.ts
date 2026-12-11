import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import { addGoldenInteraction } from '@qits/angular/testing';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import { PROJECT_ID, releaseGoldenMasters as masters } from '../../../testing/golden-masters';
import type { InteractionSlug } from '../../interactions';
import { lastRelease } from './last-release';
import { PROJECT_RELEASES } from './project-releases.operations';

/**
 * The Components page's read of `listProjectReleaseRequests` in
 * `pacts/qits-landing-app_qits-release-service.json` (qits-3653), plus stripping the retired
 * shadow operations (qits-3382).
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS: readonly OwnedOperation[] = [
  'listShadowPairs',
  'getShadowSummary',
  'getReleaseRequestStepLog',
  { operationId: 'getReleaseRequest', interactions: ['show-shadow-release'] },
  { operationId: 'listProjectReleaseRequests', interactions: ['show-component-facts'] },
];

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** The interaction `slug` in `state`, binding `consumes` of `operationId`'s answer. */
const given = (
  state: string,
  operationId: string,
  slug: InteractionSlug,
  consumes: readonly string[],
) =>
  addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes,
  });

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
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

describe('qits-landing-app → qits-release-service pact: project releases', () => {
  afterAll(() => {
    releaseClient.setConfig({ baseUrl: '' });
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

  it('declares the provider this spec binds', () => {
    expect(PROJECT_RELEASES.provider).toBe(PROVIDER);
  });

  it('show-component-facts: the project’s requests give a repository’s last release', () =>
    given(
      'a project with a finalized release request',
      'listProjectReleaseRequests',
      'show-component-facts',
      PROJECT_RELEASES.consumes,
    ).executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        PROJECT_RELEASES.fetch({ path: { projectId: PROJECT_ID }, query: { state: 'all' } }),
      );
      expect(error).toBeUndefined();
      // The mock answers each row with the recorded first one's types; the FINALIZED row's values
      // are checked against the recording in `last-release.spec.ts`.
      expect(data?.requests?.length).toBe(2);
      expect(lastRelease(data?.requests ?? [], 'no-such-repository')).toBeUndefined();
    }));
});
