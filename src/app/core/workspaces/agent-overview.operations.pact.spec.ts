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
 * The Overview tab's part of qits-landing-app's pacts (qits-5254): the work assigned to an agent,
 * with qits-projects-goservice, and the release requests it takes part in, with qits-release-service.
 *
 * qits-projects records "work a long-running agent holds" asked for by the agent's name; the app asks
 * by its id. So the request is composed ({@link byHolderId}): the same seed and entities, with the id
 * the provider's directory of holders always gives that agent (its `testkit.HolderID`). The answer
 * also holds the agent's closed item there, hence `lists`: one or more, each of the recorded shape.
 * The release requests are recorded without the `limit` the app sends, so that is added
 * ({@link withLimit}); it keeps both recorded ones.
 */
const CONSUMER = 'qits-landing-app';
const PROJECTS = 'qits-projects-goservice';
const RELEASE = 'qits-release-service';
const HELD = 'work a long-running agent holds';
const DEVELOPER_ID = '88fa0d75-9f84-4b47-8044-c2cd44e29082';
const TAKES_PART = 'a project with release requests an agent takes part in';

const WORK_OPERATIONS: readonly OwnedOperation[] = [
  { operationId: 'listProjectWork', interactions: ['show-agent-assigned-work'] },
];
const RELEASE_OPERATIONS: readonly OwnedOperation[] = [
  { operationId: 'listProjectReleaseRequests', interactions: ['show-agent-release-requests'] },
];

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-agent-overview-pact-'));
const workPact = new PactV4({ consumer: CONSUMER, provider: PROJECTS, dir, logLevel: 'warn' });
const releasePact = new PactV4({ consumer: CONSUMER, provider: RELEASE, dir, logLevel: 'warn' });
const generated = (provider: string) => join(dir, `${CONSUMER}-${provider}.json`);
const committed = (provider: string) =>
  resolve(process.cwd(), `pacts/${CONSUMER}_${provider}.json`);

/** `masters` with the read of {@link HELD} asking for the holder's id, in place of its name. */
const byHolderId = (masters: GoldenMasters): GoldenMasters => ({
  ...masters,
  operation: (state, operationId) => ({
    ...masters.operation(state, operationId),
    query: { assigneeId: DEVELOPER_ID },
  }),
});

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

  it('show-agent-assigned-work: the work assigned to an agent, by its id', () =>
    addGoldenInteraction(workPact, byHolderId(projectsGoldenMasters), {
      provider: 'qits-projects-goservice',
      state: HELD,
      operationId: AGENT_WORK.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-agent-assigned-work' },
      consumes: AGENT_WORK.consumes,
      lists: { '$.entities': 'atLeastOne' },
    }).executeTest(async (server) => {
      projectsClient.setConfig({ baseUrl: server.url });
      const project = projectsGoldenMasters.operation(HELD, 'listProjectWork').params['projectId'];
      const { data, error } = await injected(() =>
        AGENT_WORK.fetch({ path: { project }, query: { assigneeId: DEVELOPER_ID } }),
      );
      expect(error).toBeUndefined();
      expect(data?.entities?.map((item) => item.status)).toEqual(['IMPLEMENTING']);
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
      const { projectId, agentId } = releaseGoldenMasters.operation(
        TAKES_PART,
        'listProjectReleaseRequests',
      ).params;
      const { data, error } = await injected(() =>
        AGENT_RELEASE_REQUESTS.fetch({
          path: { projectId },
          query: { state: 'all', agent: agentId, limit: 21 },
        }),
      );
      expect(error).toBeUndefined();
      expect(data?.requests?.map((r) => r.state)).toEqual(['PENDING', 'FINALIZED']);
    }));
});
