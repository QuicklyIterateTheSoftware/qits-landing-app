import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { NOTHING, type QitsOperationIdentity } from '@qits/angular';
import { addGoldenInteraction } from '@qits/angular/testing';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { projectsGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import {
  BACKUP_SYNC,
  CREATE_REPOSITORY,
  DELETE_REPOSITORY,
  DOCS_READER_REPOSITORIES,
  RECONCILE_REPOSITORIES,
} from './repositories.operations';

/**
 * The repository writes' part of qits-landing-app's pact with qits-projects-service
 * (`repositories.operations.ts`, qits-2143, qits-2146), in
 * `pacts/qits-landing-app_qits-projects-service.json` beside `WorkStore`'s and the other
 * operations' parts (see `src/testing/pact-part.ts`). The writes stay on qits-projects until
 * qits-3388; the reads of a project's repositories are the githost's since qits-3387
 * (`repository-records.operations.pact.spec.ts`), but the docs reader's:
 *
 * - `show-docs-site` (`DOCS_READER_REPOSITORIES`, qits-2337): the docs reader hands a contracts or
 *   routes site off only to a repository of the project, in "two projects exist" (`qits-ci-service`,
 *   `@contracts/qits-ci`'s publisher) and "a project with 3 repositories" (`contract-frontend`,
 *   `@routes/contract-frontend`'s in "a docs catalog naming contract repositories").
 *
 * - `sync-backups-after-sign-in` (`BACKUP_SYNC`): the nudge after the backup sign-in, and a
 *   project qits-projects does not know (a 404, binding the status only);
 * - `create-repository` (`CREATE_REPOSITORY`, qits-3054): the new repository page adds a blank
 *   service with a component, in "a project to create a repository in", sending the recorded body.
 * - `reconcile-repositories` (`RECONCILE_REPOSITORIES`, qits-3054): Setup's Reconcile from the
 *   wrapper, in "a project with one repository" (its one entry KEPT).
 * - `delete-undeclared-repository` (`DELETE_REPOSITORY`, qits-3087): Setup's Delete, in "a
 *   repository exists", binding the status only.
 * - `sync-backups` (`BACKUP_SYNC`, qits-3087): Setup's Sync backups, in the state the sign-in's
 *   nudge uses.
 *
 * Each interaction comes from the operation itself (`OP.operationId`, `OP.consumes`; `OP.provider`
 * held to the spec's literal provider), and each test runs the operation's own `fetch` against the
 * mock server.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-projects-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS: readonly OwnedOperation[] = [
  'listProjectRepositories',
  'backupSyncProject',
  'createProjectRepository',
  'reconcileProjectRepositories',
  'deleteRepository',
];

const STATE = 'a project with repositories in components';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-repositories-operations-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` against the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(projectsClient),
    ],
  });
  projectsClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

/**
 * The interaction for `op` in `state`, triggered by `interaction`, binding `op.consumes` (or
 * `consumes`, for an error answer). `op` must be `PROVIDER`'s.
 */
const given = (
  op: QitsOperationIdentity & { readonly consumes: readonly string[] },
  state: string,
  interaction: InteractionSlug,
  consumes: readonly string[] = op.consumes,
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction },
    consumes,
  });
};

const projectOf = (state: string, operationId: string) =>
  masters.operation(state, operationId).params['projectId'];

describe('qits-landing-app → qits-projects-service pact: the repository operations', () => {
  afterAll(() => {
    projectsClient.setConfig({ baseUrl: '' });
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
    for (const op of [
      BACKUP_SYNC,
      CREATE_REPOSITORY,
      DELETE_REPOSITORY,
      DOCS_READER_REPOSITORIES,
      RECONCILE_REPOSITORIES,
    ]) {
      expect(op.provider).toBe(PROVIDER);
    }
  });

  it.each(['two projects exist', 'a project with 3 repositories'])(
    'show-docs-site: the docs reader hands off only to a repository of the project (%s)',
    (state) =>
      given(DOCS_READER_REPOSITORIES, state, 'show-docs-site').executeTest(async (server) => {
        const { data } = await at(server.url, () =>
          DOCS_READER_REPOSITORIES.fetch({
            path: { projectId: projectOf(state, 'listProjectRepositories') },
          }),
        );
        const entries = data?.entries ?? [];
        expect(entries.length).toBeGreaterThan(0);
        expect(entries[0].repository?.name).toBeTruthy();
      }),
  );

  it('sync-backups-after-sign-in: the store schedules every repository’s backup', () =>
    given(BACKUP_SYNC, STATE, 'sync-backups-after-sign-in').executeTest(async (server) => {
      const { data } = await at(server.url, () =>
        BACKUP_SYNC.fetch({ path: { projectId: projectOf(STATE, 'backupSyncProject') } }),
      );
      expect(data?.scheduled).toBe(masters.body(STATE, 'backupSyncProject').scheduled);
    }));

  it('sync-backups-after-sign-in: a project qits-projects does not know schedules nothing', () =>
    // On an error the page reads nothing from the body: the operation's default `errorConsumes`.
    given(
      BACKUP_SYNC,
      'no project with the given id',
      'sync-backups-after-sign-in',
      NOTHING,
    ).executeTest(async (server) => {
      const state = 'no project with the given id';
      const { data, response } = await at(server.url, () =>
        BACKUP_SYNC.fetch({ path: { projectId: projectOf(state, 'backupSyncProject') } }),
      );
      expect(data).toBeUndefined();
      expect(response?.status).toBe(404);
    }));

  it('create-repository: a blank service with a component is added to the project', () =>
    given(
      CREATE_REPOSITORY,
      'a project to create a repository in',
      'create-repository',
    ).executeTest(async (server) => {
      const state = 'a project to create a repository in';
      const operation = masters.operation(state, 'createProjectRepository');
      const { data } = await at(server.url, () =>
        CREATE_REPOSITORY.fetch({
          path: { projectId: operation.params['projectId'] },
          body: operation.body as { name: string; component: string; archetype: 'SERVICE' },
        }),
      );
      expect(data?.repository?.name).toBe('contract-service');
      expect(data?.wrapperPath).toBe('components/contract/contract-service');
    }));

  it('delete-undeclared-repository: a repository is deleted, on the git host too', () =>
    given(DELETE_REPOSITORY, 'a repository exists', 'delete-undeclared-repository').executeTest(
      async (server) => {
        const repoId = masters.operation('a repository exists', 'deleteRepository').params[
          'repositoryId'
        ];
        const { response } = await at(server.url, () =>
          DELETE_REPOSITORY.fetch({ path: { repoId } }),
        );
        expect(response?.status).toBe(200);
      },
    ));

  it('sync-backups: Setup schedules every repository’s backup', () =>
    given(BACKUP_SYNC, STATE, 'sync-backups').executeTest(async (server) => {
      const { data } = await at(server.url, () =>
        BACKUP_SYNC.fetch({ path: { projectId: projectOf(STATE, 'backupSyncProject') } }),
      );
      expect(data?.scheduled).toBe(masters.body(STATE, 'backupSyncProject').scheduled);
    }));

  it('reconcile-repositories: the wrapper’s entries are reconciled and reported', () =>
    given(
      RECONCILE_REPOSITORIES,
      'a project with one repository',
      'reconcile-repositories',
    ).executeTest(async (server) => {
      const state = 'a project with one repository';
      const { data } = await at(server.url, () =>
        RECONCILE_REPOSITORIES.fetch({
          path: { projectId: projectOf(state, 'reconcileProjectRepositories') },
        }),
      );
      expect(data?.entries?.[0]?.outcome).toBe('KEPT');
      expect(data?.entries?.[0]?.path).toBe('components/contract-service/contract-service');
    }));
});
