import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction, type GoldenMasters } from '@qits/angular/testing';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { client as releaseClient } from '../../api/release/client.gen';
import { projectsGoldenMasters, releaseGoldenMasters } from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import { openEndedReleaseRequests } from '../../../testing/release-requests-pact';
import { AGENT_RELEASE_REQUESTS, AGENT_WORK } from './agent-overview.operations';

/**
 * The Overview tab's part of qits-landing-app's pacts (qits-5254): the work assigned to an agent in
 * every project (qits-5428), with qits-projects-goservice, and the release requests it takes part
 * in, in every project too (qits-5418), with qits-release-service. Those are recorded without the `limit` the app sends, so that is
 * added ({@link withLimit}); it keeps both recorded ones.
 */
const CONSUMER = 'qits-landing-app';
const PROJECTS = 'qits-projects-goservice';
const RELEASE = 'qits-release-service';
const HELD = 'work of two projects that one agent holds';
const TAKES_PART = 'release requests of two projects an agent takes part in';

const WORK_OPERATIONS: readonly OwnedOperation[] = [
  { operationId: 'listWork', interactions: ['show-agent-assigned-work'] },
];
const RELEASE_OPERATIONS: readonly OwnedOperation[] = [
  { operationId: 'listReleaseRequests', interactions: ['show-agent-release-requests'] },
];

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-agent-overview-pact-'));
const workPact = new PactV4({ consumer: CONSUMER, provider: PROJECTS, dir, logLevel: 'warn' });
const releasePact = new PactV4({ consumer: CONSUMER, provider: RELEASE, dir, logLevel: 'warn' });
const generated = (provider: string) => join(dir, `${CONSUMER}-${provider}.json`);
const committed = (provider: string) =>
  resolve(process.cwd(), `pacts/${CONSUMER}_${provider}.json`);

/** `masters` with the read of {@link TAKES_PART} asking for the page's first chunk. */
const withLimit = (masters: GoldenMasters): GoldenMasters => ({
  ...masters,
  operation: (state, operationId) => {
    const operation = masters.operation(state, operationId);
    return { ...operation, query: { ...operation.query, limit: '21' } };
  },
});

/** Runs `call` in an injection context. */
function injected<T>(call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(projectsClient),
      provideHeyApiClient(releaseClient),
    ],
  });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app’s pacts: an agent’s Overview', () => {
  afterAll(() => {
    projectsClient.setConfig({ baseUrl: '' });
    releaseClient.setConfig({ baseUrl: '' });
    try {
      assertPactPart(
        generated(PROJECTS),
        committed(PROJECTS),
        WORK_OPERATIONS,
        'QITS_GOLDEN_UPDATE',
      );
      openEndedReleaseRequests(generated(RELEASE), AGENT_RELEASE_REQUESTS.consumes);
      assertPactPart(
        generated(RELEASE),
        committed(RELEASE),
        RELEASE_OPERATIONS,
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('declares the providers this spec binds', () => {
    expect(AGENT_WORK.provider).toBe(PROJECTS);
    expect(AGENT_RELEASE_REQUESTS.provider).toBe(RELEASE);
  });

  it('show-agent-assigned-work: the work assigned to an agent in every project', () =>
    addGoldenInteraction(workPact, projectsGoldenMasters, {
      provider: 'qits-projects-goservice',
      state: HELD,
      operationId: AGENT_WORK.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-agent-assigned-work' },
      consumes: AGENT_WORK.consumes,
    }).executeTest(async (server) => {
      projectsClient.setConfig({ baseUrl: server.url });
      const { agentId } = projectsGoldenMasters.operation(HELD, 'listWork').params;
      const { data, error } = await injected(() =>
        AGENT_WORK.fetch({ query: { assigneeId: agentId } }),
      );
      expect(error).toBeUndefined();
      // Bound by type: the mock answers three times the first recorded item.
      expect(data?.entities).toHaveLength(3);
    }));

  it('show-agent-release-requests: every release request an agent takes part in', () =>
    addGoldenInteraction(releasePact, withLimit(releaseGoldenMasters), {
      provider: 'qits-release-service',
      state: TAKES_PART,
      operationId: AGENT_RELEASE_REQUESTS.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-agent-release-requests' },
      consumes: AGENT_RELEASE_REQUESTS.consumes,
    }).executeTest(async (server) => {
      releaseClient.setConfig({ baseUrl: server.url });
      const { agentId } = releaseGoldenMasters.operation(TAKES_PART, 'listReleaseRequests').params;
      const { data, error } = await injected(() =>
        AGENT_RELEASE_REQUESTS.fetch({
          query: { state: 'all', agent: agentId, limit: 21 },
        }),
      );
      expect(error).toBeUndefined();
      expect(data?.requests?.map((r) => r.state)).toEqual(['PENDING', 'PENDING']);
      expect(data?.requests?.every((r) => !!r.projectSlug)).toBe(true);
    }));
});
