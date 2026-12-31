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
import {
  isRecorded,
  projectsGoldenMasters,
  releaseGoldenMasters,
} from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import { openEndedReleaseRequests } from '../../../testing/release-requests-pact';
import { PERSON_RELEASE_REQUESTS, PERSON_WORK } from './person.operations';

/**
 * A person's page's part of qits-landing-app's pacts: the work assigned to a person in every
 * project (with qits-projects-goservice) and the release requests they take part in across every
 * project (with qits-release-service).
 */
const CONSUMER = 'qits-landing-app';
const PROJECTS = 'qits-projects-goservice';
const RELEASE = 'qits-release-service';
const HELD = 'work of two projects that one agent holds';
const TAKES_PART = 'release requests of two projects a person takes part in';

const WORK_OPERATIONS: readonly OwnedOperation[] = [
  { operationId: 'listWork', interactions: ['show-person-assigned-work'] },
];
const RELEASE_OPERATIONS: readonly OwnedOperation[] = [
  { operationId: 'listReleaseRequests', interactions: ['show-person-release-requests'] },
];

const RELEASE_RECORDED = isRecorded(
  TAKES_PART,
  PERSON_RELEASE_REQUESTS.operationId,
  releaseGoldenMasters,
);

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-person-pact-'));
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

describe('qits-landing-app’s pacts: a person’s page', () => {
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
      if (RELEASE_RECORDED) {
        openEndedReleaseRequests(generated(RELEASE), PERSON_RELEASE_REQUESTS.consumes);
        assertPactPart(
          generated(RELEASE),
          committed(RELEASE),
          RELEASE_OPERATIONS,
          'QITS_GOLDEN_UPDATE',
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('declares the providers this spec binds', () => {
    expect(PERSON_WORK.provider).toBe(PROJECTS);
    expect(PERSON_RELEASE_REQUESTS.provider).toBe(RELEASE);
  });

  it('show-person-assigned-work: the work assigned to a person in every project', () =>
    addGoldenInteraction(workPact, projectsGoldenMasters, {
      provider: PROJECTS,
      state: HELD,
      operationId: PERSON_WORK.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-person-assigned-work' },
      consumes: PERSON_WORK.consumes,
    }).executeTest(async (server) => {
      projectsClient.setConfig({ baseUrl: server.url });
      const { agentId } = projectsGoldenMasters.operation(HELD, 'listWork').params;
      const { data, error } = await injected(() =>
        PERSON_WORK.fetch({ query: { assigneeId: agentId } }),
      );
      expect(error).toBeUndefined();
      expect(data?.entities).toHaveLength(3);
    }));

  it.skipIf(!RELEASE_RECORDED)(
    'show-person-release-requests: every release request a person takes part in',
    () =>
      addGoldenInteraction(releasePact, withLimit(releaseGoldenMasters), {
        provider: RELEASE,
        state: TAKES_PART,
        operationId: PERSON_RELEASE_REQUESTS.operationId,
        trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-person-release-requests' },
        consumes: PERSON_RELEASE_REQUESTS.consumes,
      }).executeTest(async (server) => {
        releaseClient.setConfig({ baseUrl: server.url });
        const { participant } = releaseGoldenMasters.operation(
          TAKES_PART,
          'listReleaseRequests',
        ).params;
        const { data, error } = await injected(() =>
          PERSON_RELEASE_REQUESTS.fetch({
            query: { state: 'all', participant, limit: 21 },
          }),
        );
        expect(error).toBeUndefined();
        expect(data?.requests?.map((r) => r.state)).toEqual(['PENDING', 'PENDING']);
        expect(data?.requests?.every((r) => !!r.projectSlug)).toBe(true);
      }),
  );
});
