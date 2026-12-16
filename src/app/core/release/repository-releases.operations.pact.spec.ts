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
import { releaseGoldenMasters as masters } from '../../../testing/golden-masters';
import type { InteractionSlug } from '../../interactions';
import { lastRelease } from './last-release';
import { REPOSITORY_RELEASES } from './repository-releases.operations';

/**
 * The Components page's read of `listRepositoryReleaseRequests` in
 * `pacts/qits-landing-app_qits-release-service.json` (qits-3653, qits-4011: one repository's open
 * and last finalized requests, no `state`), plus stripping its former read of the project's whole
 * history (`listProjectReleaseRequests?state=all`) and the retired shadow operations (qits-3382).
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS: readonly OwnedOperation[] = [
  'listShadowPairs',
  'getShadowSummary',
  { operationId: 'getReleaseRequest', interactions: ['show-shadow-release'] },
  { operationId: 'listProjectReleaseRequests', interactions: ['show-component-facts'] },
  { operationId: 'listRepositoryReleaseRequests', interactions: ['show-component-facts'] },
];

/** The recording of a repository's default listing that holds a finalized request (qits-3953). */
const STEPS = 'a project with steps running, next and waiting';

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

describe('qits-landing-app → qits-release-service pact: a repository’s last release', () => {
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
    expect(REPOSITORY_RELEASES.provider).toBe(PROVIDER);
  });

  it('show-component-facts: a repository’s open and last finalized requests give its last release', () =>
    given(
      STEPS,
      REPOSITORY_RELEASES.operationId,
      'show-component-facts',
      REPOSITORY_RELEASES.consumes,
    ).executeTest(async (server) => {
      const repoId = masters.operation(STEPS, REPOSITORY_RELEASES.operationId).params['repoId'];
      const { data, error } = await at(server.url, () =>
        REPOSITORY_RELEASES.fetch({ path: { repoId } }),
      );
      expect(error).toBeUndefined();
      // No `state`: the open requests plus the last ten finalized ones, not the whole history.
      const requests = data?.requests ?? [];
      expect(requests.length).toBeGreaterThan(0);
      expect(lastRelease(requests, 'no-such-repository')).toBeUndefined();
    }));
});
