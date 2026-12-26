import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { NOTHING, type QitsOperationIdentity } from '@qits/angular';
import { addGoldenInteraction, type GoldenMasters } from '@qits/angular/testing';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient as provideProjectsClient } from '../../api/projects/client/client.gen';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient as provideReleaseClient } from '../../api/release/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import {
  heldBy,
  projectsGoldenMasters as masters,
  releaseGoldenMasters,
} from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import { openEndedReleaseRequests } from '../../../testing/release-requests-pact';
import { PROJECT_DETAIL, PROJECT_LIST, PROJECT_RELEASE_REQUESTS } from './projects.operations';

/**
 * The project operations' part of qits-landing-app's pact with qits-projects-goservice
 * (`listProjects`, `getProject`) and with qits-release-service (`listProjectReleaseRequests`,
 * qits-3381).
 */
const CONSUMER = 'qits-landing-app';
const PROJECTS_PROVIDER = 'qits-projects-goservice';
const PROJECTS_COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROJECTS_PROVIDER}.json`);
const PROJECTS_OPERATIONS: readonly OwnedOperation[] = ['listProjects', 'getProject'];

const RELEASE_PROVIDER = 'qits-release-service';
const RELEASE_COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${RELEASE_PROVIDER}.json`);
const RELEASE_OPERATIONS: readonly OwnedOperation[] = [
  {
    operationId: 'listProjectReleaseRequests',
    interactions: ['open-release-requests', 'show-project-release-requests'],
  },
];

const projectsDir = mkdtempSync(join(tmpdir(), 'qits-landing-projects-operations-pact-'));
const projectsPact = new PactV4({
  consumer: CONSUMER,
  provider: PROJECTS_PROVIDER,
  dir: projectsDir,
  logLevel: 'warn',
});

const releaseDir = mkdtempSync(join(tmpdir(), 'qits-landing-project-releases-pact-'));
const releasePact = new PactV4({
  consumer: CONSUMER,
  provider: RELEASE_PROVIDER,
  dir: releaseDir,
  logLevel: 'warn',
});

function atProjects<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideProjectsClient(projectsClient),
    ],
  });
  projectsClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

function atRelease<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideReleaseClient(releaseClient),
    ],
  });
  releaseClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

const givenProjects = (
  op: QitsOperationIdentity & { readonly consumes: readonly string[] },
  state: string,
  interaction: InteractionSlug,
  consumes: readonly string[] = op.consumes,
) => {
  if (op.provider !== PROJECTS_PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  return addGoldenInteraction(projectsPact, masters, {
    provider: PROJECTS_PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction },
    consumes: heldBy(masters, state, op.operationId, consumes),
  });
};

const givenRelease = (
  op: QitsOperationIdentity & { readonly consumes: readonly string[] },
  state: string,
  interaction: InteractionSlug,
  consumes: readonly string[] = op.consumes,
) => {
  if (op.provider !== RELEASE_PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  return addGoldenInteraction(releasePact, releaseGoldenMasters, {
    provider: RELEASE_PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction },
    consumes: heldBy(releaseGoldenMasters, state, op.operationId, consumes),
  });
};

/** qits-release's state whose requests run, wait for memory and queue (qits-3953). */
const STEPS = 'a project with steps running, next and waiting';
/** qits-release's request whose running step counted its tests, two failed (qits-5228). */
const COUNTED = 'a release request whose running build step counted failed tests';

const param = (golden: GoldenMasters, state: string, operationId: string, name: string) =>
  golden.operation(state, operationId).params[name];

describe('qits-landing-app → qits-projects-goservice pact: the project operations', () => {
  afterAll(() => {
    projectsClient.setConfig({ baseUrl: '' });
    try {
      const generated = join(projectsDir, `${CONSUMER}-${PROJECTS_PROVIDER}.json`);
      assertPactPart(generated, PROJECTS_COMMITTED, PROJECTS_OPERATIONS, 'QITS_GOLDEN_UPDATE');
    } finally {
      rmSync(projectsDir, { recursive: true, force: true });
    }
  });

  it('list-projects: the list', () =>
    givenProjects(PROJECT_LIST, 'a project exists', 'list-projects').executeTest(async (server) => {
      const { data } = await atProjects(server.url, () => PROJECT_LIST.fetch({}));
      const recorded = masters.body('a project exists', 'listProjects').entries[0].project;
      expect(data?.entries?.map((entry) => entry.project?.slug)).toContain(recorded.slug);
    }));

  it('list-projects: a list of two projects', () =>
    givenProjects(PROJECT_LIST, 'two projects exist', 'list-projects').executeTest(
      async (server) => {
        const { data } = await atProjects(server.url, () => PROJECT_LIST.fetch({}));
        const recorded = masters.body('two projects exist', 'listProjects').entries[0].project;
        expect(data?.entries?.map((entry) => entry.project?.slug)).toContain(recorded.slug);
      },
    ));

  it('list-projects: an empty list', () =>
    givenProjects(PROJECT_LIST, 'no projects exist', 'list-projects').executeTest(
      async (server) => {
        const { data } = await atProjects(server.url, () => PROJECT_LIST.fetch({}));
        expect(data?.entries).toEqual([]);
      },
    ));

  it('open-project: a project by its UUID, as an old Observability link names it', () =>
    givenProjects(PROJECT_DETAIL, 'a project exists', 'open-project').executeTest(
      async (server) => {
        const id = param(masters, 'a project exists', 'getProject', 'projectId');
        const { data } = await atProjects(server.url, () => PROJECT_DETAIL.fetch({ path: { id } }));
        const recorded = masters.body('a project exists', 'getProject').project;
        expect(data?.project?.slug).toBe(recorded.slug);
        expect(data?.project?.name).toBe(recorded.name);
      },
    ));

  it('open-project: a project by its slug (qits-4958)', () =>
    givenProjects(PROJECT_DETAIL, 'a project named by its slug', 'open-project').executeTest(
      async (server) => {
        const slug = param(masters, 'a project named by its slug', 'getProject', 'slug');
        const { data } = await atProjects(server.url, () =>
          PROJECT_DETAIL.fetch({ path: { id: slug } }),
        );
        const recorded = masters.body('a project named by its slug', 'getProject').project;
        expect(data?.project?.slug).toBe(slug);
        expect(data?.project?.name).toBe(recorded.name);
      },
    ));

  it('open-project: a project qits-projects does not know', () =>
    givenProjects(
      PROJECT_DETAIL,
      'no project with the given id',
      'open-project',
      NOTHING,
    ).executeTest(async (server) => {
      const id = param(masters, 'no project with the given id', 'getProject', 'projectId');
      const { data, response } = await atProjects(server.url, () =>
        PROJECT_DETAIL.fetch({ path: { id } }),
      );
      expect(data).toBeUndefined();
      expect(response?.status).toBe(404);
    }));
});

describe('qits-landing-app → qits-release-service pact: project release requests', () => {
  const STATE = 'a project with a finalized release request';

  afterAll(() => {
    releaseClient.setConfig({ baseUrl: '' });
    try {
      const generated = join(releaseDir, `${CONSUMER}-${RELEASE_PROVIDER}.json`);
      openEndedReleaseRequests(generated);
      assertPactPart(generated, RELEASE_COMMITTED, RELEASE_OPERATIONS, 'QITS_GOLDEN_UPDATE');
    } finally {
      rmSync(releaseDir, { recursive: true, force: true });
    }
  });

  it('open-release-requests: a project’s release requests', () =>
    givenRelease(PROJECT_RELEASE_REQUESTS, STATE, 'open-release-requests').executeTest(
      async (server) => {
        const projectId = param(
          releaseGoldenMasters,
          STATE,
          'listProjectReleaseRequests',
          'projectId',
        );
        const { data, error } = await atRelease(server.url, () =>
          PROJECT_RELEASE_REQUESTS.fetch({ path: { projectId }, query: { state: 'all' } }),
        );
        expect(error).toBeUndefined();
        expect((data?.requests ?? []).length).toBeGreaterThan(0);
      },
    ));

  it('show-project-release-requests: the page reads every request, with its details', () =>
    givenRelease(PROJECT_RELEASE_REQUESTS, STATE, 'show-project-release-requests').executeTest(
      async (server) => {
        const projectId = param(
          releaseGoldenMasters,
          STATE,
          'listProjectReleaseRequests',
          'projectId',
        );
        const { data, error } = await atRelease(server.url, () =>
          PROJECT_RELEASE_REQUESTS.fetch({ path: { projectId }, query: { state: 'all' } }),
        );
        expect(error).toBeUndefined();
        const requests = data?.requests ?? [];
        expect(requests.length).toBeGreaterThan(0);
        expect(requests.every((r) => typeof r.updatedAt === 'string')).toBe(true);
      },
    ));

  it('show-project-release-requests: in the order work runs, each with its place in the queue', () =>
    givenRelease(PROJECT_RELEASE_REQUESTS, STEPS, 'show-project-release-requests').executeTest(
      async (server) => {
        const projectId = param(
          releaseGoldenMasters,
          STEPS,
          'listProjectReleaseRequests',
          'projectId',
        );
        const { data, error } = await atRelease(server.url, () =>
          PROJECT_RELEASE_REQUESTS.fetch({ path: { projectId } }),
        );
        expect(error).toBeUndefined();
        // qits-3953: each request says where it stands; the order is the plain specs' to keep.
        const groups = (data?.requests ?? []).map((request) => request.queue?.group);
        expect(groups).toContain('RUNNING');
        expect(groups).toContain('NEXT');
      },
    ));

  it('show-project-release-requests: a request with the tests its running step ran (qits-5228)', () =>
    givenRelease(PROJECT_RELEASE_REQUESTS, COUNTED, 'show-project-release-requests').executeTest(
      async (server) => {
        const projectId = param(
          releaseGoldenMasters,
          COUNTED,
          'listProjectReleaseRequests',
          'projectId',
        );
        const { data, error } = await atRelease(server.url, () =>
          PROJECT_RELEASE_REQUESTS.fetch({ path: { projectId } }),
        );
        expect(error).toBeUndefined();
        expect(data?.requests?.[0].placement?.tests?.failed).toBeGreaterThan(0);
      },
    ));
});
