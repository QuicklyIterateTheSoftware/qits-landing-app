import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction } from '@qits/angular/testing';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import { heldBy, releaseGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import { REPOSITORY_RELEASE_REQUESTS } from './repository-release-requests.operations';

/**
 * The repository release requests' part of qits-landing-app's pact with qits-release-service
 * (qits-2506, qits-3381).
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
/** The Components page's read of the same operation is `repository-releases`' (qits-4011). */
const OPERATIONS: readonly OwnedOperation[] = [
  {
    operationId: 'listRepositoryReleaseRequests',
    interactions: ['show-repository-release-requests'],
  },
];

const FOLDED = 'a folded release request with two branches';
/** Requests that run, wait for memory and queue (qits-3953). */
const STEPS = 'a project with steps running, next and waiting';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-repository-release-requests-pact-'));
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

const given = (state: string) =>
  addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: REPOSITORY_RELEASE_REQUESTS.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-repository-release-requests' },
    consumes: heldBy(
      masters,
      state,
      REPOSITORY_RELEASE_REQUESTS.operationId,
      REPOSITORY_RELEASE_REQUESTS.consumes,
    ),
  });

const callOf = (state: string) => {
  const op = masters.operation(state, 'listRepositoryReleaseRequests');
  const repoId = op.params['repoId'] ?? op.params['repositoryId'];
  const query = (op as { query?: Record<string, string> }).query;
  return query?.['state']
    ? { path: { repoId }, query: { state: query['state'] } }
    : { path: { repoId } };
};

describe('qits-landing-app → qits-release-service pact: a repository’s release requests', () => {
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
    expect(REPOSITORY_RELEASE_REQUESTS.provider).toBe(PROVIDER);
  });

  it('show-repository-release-requests: a repository’s open release requests', () =>
    given(FOLDED).executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        REPOSITORY_RELEASE_REQUESTS.fetch(callOf(FOLDED)),
      );
      expect(error).toBeUndefined();
      const requests = data?.requests ?? [];
      expect(requests.length).toBeGreaterThan(0);
      expect(requests.every((request) => !!request.qualifiedId && !!request.state)).toBe(true);
    }));

  it('show-repository-release-requests: in the order work runs, each with its place in the queue', () =>
    given(STEPS).executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        REPOSITORY_RELEASE_REQUESTS.fetch(callOf(STEPS)),
      );
      expect(error).toBeUndefined();
      // qits-3953: each request says where it stands; the order is the plain specs' to keep.
      const next = (data?.requests ?? []).find((request) => request.queue?.group === 'NEXT');
      expect(next?.queue?.position).toBe(1);
      expect(next?.queue?.reason).toContain('MB free');
    }));
});
