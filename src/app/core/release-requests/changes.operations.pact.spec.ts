import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { addGoldenInteraction } from '@qits/angular/testing';
import { assertPactPart } from '../../../testing/pact-part';
import {
  heldBy,
  releaseGoldenMasters as masters,
  singleQueryValue,
} from '../../../testing/golden-masters';
import {
  CONTRACT_CHANGES,
  RELEASE_CHANGES,
  RELEASE_DEPENDENCY_CHANGES,
  RELEASE_FILE_DIFF,
  SUBMODULE_CHANGES,
  SUBMODULE_FILE_DIFF,
} from './changes.operations';

/**
 * The change operations' part of qits-landing-app's pact with qits-release-service
 * (`changes.operations.ts`, qits-3381), in `pacts/qits-landing-app_qits-release-service.json`.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const STATES = {
  fold: 'a folded release request with two branches',
  wrapper: 'a folded release request with two branches',
  released: 'a folded release request on a released version',
  furtherPage: 'a folded release request whose changes are read past the first page',
  bump: 'a release request carrying a dependency bump',
} as const;

const OPERATIONS = [
  'listReleaseRequestChanges',
  'listReleaseRequestDependencyChanges',
  'getReleaseRequestChangeDiff',
  'getReleaseRequestSubmoduleChanges',
  'getReleaseRequestSubmoduleChangeDiff',
  'getReleaseRequestContractChanges',
];

let dir = '';
let pact: PactV4;

interface Bound {
  readonly provider: string;
  readonly operationId: string;
  readonly consumes: readonly string[];
}

const given = (slug: InteractionSlug, state: string, op: Bound) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is not ${PROVIDER}'s`);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes: heldBy(masters, state, op.operationId, op.consumes),
  });
};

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

describe('qits-landing-app → qits-release-service pact: changes', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'qits-landing-pact-'));
    pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });
  });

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

  it('show-release-request-changes: the Changes tab lists the fold’s files', () =>
    given('show-release-request-changes', STATES.fold, RELEASE_CHANGES).executeTest(
      async (server) => {
        const { params } = masters.operation(STATES.fold, 'listReleaseRequestChanges');
        const { error, data } = await at(server.url, () =>
          RELEASE_CHANGES.fetch({
            path: { repoId: params['repoId'], requestId: params['requestId'] },
          }),
        );
        expect(error).toBeUndefined();
        expect(Array.isArray(data?.files)).toBe(true);
      },
    ));

  it('show-release-request-entities: the Reports tab reads the changed files', () =>
    given('show-release-request-entities', STATES.released, RELEASE_CHANGES).executeTest(
      async (server) => {
        const { params } = masters.operation(STATES.released, 'listReleaseRequestChanges');
        const { data } = await at(server.url, () =>
          RELEASE_CHANGES.fetch({
            path: { repoId: params['repoId'], requestId: params['requestId'] },
          }),
        );
        expect(data?.base).toBeTruthy();
      },
    ));

  it('show-release-request-changes: the version the fold is compared with', () =>
    given('show-release-request-changes', STATES.released, RELEASE_CHANGES).executeTest(
      async (server) => {
        const { params } = masters.operation(STATES.released, 'listReleaseRequestChanges');
        const { error, data } = await at(server.url, () =>
          RELEASE_CHANGES.fetch({
            path: { repoId: params['repoId'], requestId: params['requestId'] },
          }),
        );
        expect(error).toBeUndefined();
        expect(data?.baseTag).toBeTruthy();
      },
    ));

  it.each([
    ['a release request that changes the contracts of its repository', 'CHANGED'],
    ['a release request whose contract changes are compared in part', 'INCOMPLETE'],
    ['a release request that changes no contract of its repository', 'NOTHING_CHANGED'],
    [STATES.released, 'NO_CONTRACTS'],
  ])('show-release-request-contracts: the Reports tab reads %s', (state, is) =>
    given('show-release-request-contracts', state, CONTRACT_CHANGES).executeTest(async (server) => {
      const { params } = masters.operation(state, 'getReleaseRequestContractChanges');
      const { data } = await at(server.url, () =>
        CONTRACT_CHANGES.fetch({
          path: { repoId: params['repoId'], requestId: params['requestId'] },
        }),
      );
      expect(data?.state).toBe(is);
    }),
  );

  it('show-release-request-changes: the files after the first page', () =>
    given('show-release-request-changes', STATES.furtherPage, RELEASE_CHANGES).executeTest(
      async (server) => {
        const { params, query } = masters.operation(
          STATES.furtherPage,
          'listReleaseRequestChanges',
        );
        const { error, data } = await at(server.url, () =>
          RELEASE_CHANGES.fetch({
            path: { repoId: params['repoId'], requestId: params['requestId'] },
            query: { offset: Number(query['offset']) },
          }),
        );
        expect(error).toBeUndefined();
        expect(data?.total).toBeGreaterThan(data?.files.length ?? 0);
      },
    ));

  it('show-release-request-dependencies: what the fold’s dependency bumps moved', () =>
    given('show-release-request-dependencies', STATES.bump, RELEASE_DEPENDENCY_CHANGES).executeTest(
      async (server) => {
        const { params } = masters.operation(STATES.bump, 'listReleaseRequestDependencyChanges');
        const { error, data } = await at(server.url, () =>
          RELEASE_DEPENDENCY_CHANGES.fetch({
            path: { repoId: params['repoId'], requestId: params['requestId'] },
          }),
        );
        expect(error).toBeUndefined();
        expect((data?.dependencies ?? []).length).toBeGreaterThan(0);
      },
    ));

  it('show-release-request-changes: one file’s patch', () =>
    given('show-release-request-changes', STATES.fold, RELEASE_FILE_DIFF).executeTest(
      async (server) => {
        const { params, query } = masters.operation(STATES.fold, 'getReleaseRequestChangeDiff');
        const { error, data } = await at(server.url, () =>
          RELEASE_FILE_DIFF.fetch({
            path: { repoId: params['repoId'], requestId: params['requestId'] },
            query: { path: singleQueryValue(query['path']) },
          }),
        );
        expect(error).toBeUndefined();
        expect(data).toBeTruthy();
      },
    ));

  it('show-release-request-changes: the files of a dependency bump', () =>
    given('show-release-request-changes', STATES.bump, RELEASE_CHANGES).executeTest(
      async (server) => {
        const { params } = masters.operation(STATES.bump, 'listReleaseRequestChanges');
        const { error, data } = await at(server.url, () =>
          RELEASE_CHANGES.fetch({
            path: { repoId: params['repoId'], requestId: params['requestId'] },
          }),
        );
        expect(error).toBeUndefined();
        expect((data?.files ?? []).length).toBeGreaterThan(0);
      },
    ));

  it('show-release-request-changes: the patch of a bumped manifest', () =>
    given('show-release-request-changes', STATES.bump, RELEASE_FILE_DIFF).executeTest(
      async (server) => {
        const { params, query } = masters.operation(STATES.bump, 'getReleaseRequestChangeDiff');
        const { error, data } = await at(server.url, () =>
          RELEASE_FILE_DIFF.fetch({
            path: { repoId: params['repoId'], requestId: params['requestId'] },
            query: { path: singleQueryValue(query['path']) },
          }),
        );
        expect(error).toBeUndefined();
        expect(data).toBeTruthy();
      },
    ));

  it('show-release-request-changes: a submodule pin, expanded', () =>
    given('show-release-request-changes', STATES.wrapper, SUBMODULE_CHANGES).executeTest(
      async (server) => {
        const { params, query } = masters.operation(
          STATES.wrapper,
          'getReleaseRequestSubmoduleChanges',
        );
        const { error, data } = await at(server.url, () =>
          SUBMODULE_CHANGES.fetch({
            path: { repoId: params['repoId'], requestId: params['requestId'] },
            query: { path: singleQueryValue(query['path']) },
          }),
        );
        expect(error).toBeUndefined();
        expect(data).toBeTruthy();
      },
    ));

  it('show-release-request-changes: a file inside a submodule', () =>
    given('show-release-request-changes', STATES.wrapper, SUBMODULE_FILE_DIFF).executeTest(
      async (server) => {
        const { params, query } = masters.operation(
          STATES.wrapper,
          'getReleaseRequestSubmoduleChangeDiff',
        );
        const { error, data } = await at(server.url, () =>
          SUBMODULE_FILE_DIFF.fetch({
            path: { repoId: params['repoId'], requestId: params['requestId'] },
            query: {
              path: singleQueryValue(query['path']),
              file: singleQueryValue(query['file']),
            },
          }),
        );
        expect(error).toBeUndefined();
        expect(data).toBeTruthy();
      },
    ));
});
