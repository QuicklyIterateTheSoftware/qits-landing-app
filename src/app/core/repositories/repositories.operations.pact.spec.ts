import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { QitsOperationIdentity } from '@qits/angular';
import { addGoldenInteraction } from '@qits/angular/testing';
import type {
  CreateProjectRepository,
  RemoveProjectBackupAddress,
  SetProjectBackupAddress,
} from '../../api/githost';
import { client as githostClient } from '../../api/githost/client.gen';
import { provideHeyApiClient } from '../../api/githost/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { githostGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import {
  BACKUP_ADDRESS,
  BACKUP_SYNC,
  CREATE_REPOSITORY,
  DELETE_REPOSITORY,
  RECONCILE_REPOSITORIES,
  REMOVE_BACKUP_ADDRESS,
  SET_BACKUP_ADDRESS,
} from './repositories.operations';
import { githostAddress } from '$core/repositories/repository-ref';

/**
 * The repository writes' part of qits-landing-app's pact with qits-githost-goservice
 * (`repositories.operations.ts`, qits-2143, qits-2146), in
 * `pacts/qits-landing-app_qits-githost-goservice.json` beside the repository rows' part
 * (`repository-records.operations.pact.spec.ts`) and the code, history, lines-of-code and raw image
 * parts (see `src/testing/pact-part.ts`). The writes were qits-projects' until qits-3388, and moved
 * here when qits-projects stopped serving them (qits-3841).
 *
 * - `sync-backups-after-sign-in` (`BACKUP_SYNC`): the nudge after the backup sign-in, in "a
 *   repository with a backup twin, asked for by its project's slug" (one scheduled). No githost recording refuses it, so a refusal
 *   is the plain specs' (the page reads its status only);
 * - `create-repository` (`CREATE_REPOSITORY`, qits-3054): the new repository page adds a blank
 *   service with a component, in "a project with a wrapper repository", sending the recorded body;
 * - `reconcile-repositories` (`RECONCILE_REPOSITORIES`, qits-3054): Setup's Reconcile from the
 *   wrapper, in that state "asked for by its slug" (`qits-ci-service` KEPT, `contract-old-service` UNDECLARED);
 * - `delete-undeclared-repository` (`DELETE_REPOSITORY`, qits-3087): Setup's Delete of the
 *   repository the wrapper does not name, by its name and the project's slug, in the same state,
 *   binding the status only;
 * - `sync-backups` (`BACKUP_SYNC`, qits-3087): Setup's Sync backups, in the state the sign-in's
 *   nudge uses;
 * - `show-backup-address` (`BACKUP_ADDRESS`), `preview-backup-address` and `set-backup-address`
 *   (`SET_BACKUP_ADDRESS`), `preview-backup-removal` and `remove-backup-address`
 *   (`REMOVE_BACKUP_ADDRESS`), all qits-5776: Setup's panel, in the four "a project whose wrapper …
 *   copy" states, each sending the recorded body.
 *
 * The backup sign-in's socket (`remoteLoginSocketUrl`) is outside the githost's OpenAPI document
 * and its recordings, so it has no interaction here.
 *
 * Each interaction comes from the operation itself (`OP.operationId`, `OP.consumes`; `OP.provider`
 * held to the spec's literal provider), and each test runs the operation's own `fetch` against the
 * mock server.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-githost-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS: readonly OwnedOperation[] = [
  'backupSyncProjectRepositories',
  'createProjectRepository',
  'reconcileProjectRepositories',
  'deleteProjectRepository',
  'getProjectBackupAddress',
  'setProjectBackupAddress',
  'removeProjectBackupAddress',
];

/** One repository with a backup twin: the project's sync schedules one. */
const TWIN = "a repository with a backup twin, asked for by its project's slug";
/** A wrapper declaring `qits-ci-service`, and `contract-old-service`, which it does not name. */
const WRAPPER = 'a project with a wrapper repository, asked for by its slug';
/** The same project; the githost records its create under this name alone, by the slug too. */
const CREATES = 'a project with a wrapper repository';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-repositories-operations-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` against the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(githostClient),
    ],
  });
  githostClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

/** The interaction for `op` in `state`, triggered by `interaction`. `op` must be `PROVIDER`'s. */
const given = (
  op: QitsOperationIdentity & { readonly consumes: readonly string[] },
  state: string,
  interaction: InteractionSlug,
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction },
    consumes: op.consumes,
  });
};

const param = (state: string, operationId: string, name: string) =>
  masters.operation(state, operationId).params[name];

describe('qits-landing-app → qits-githost-goservice pact: the repository operations', () => {
  afterAll(() => {
    githostClient.setConfig({ baseUrl: '' });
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
      BACKUP_ADDRESS,
      BACKUP_SYNC,
      CREATE_REPOSITORY,
      DELETE_REPOSITORY,
      RECONCILE_REPOSITORIES,
      REMOVE_BACKUP_ADDRESS,
      SET_BACKUP_ADDRESS,
    ]) {
      expect(op.provider).toBe(PROVIDER);
    }
  });

  const sync = () =>
    BACKUP_SYNC.fetch({
      path: { project: param(TWIN, 'backupSyncProjectRepositories', 'projectSlug') },
    });

  it('sync-backups-after-sign-in: the store schedules every repository’s backup', () =>
    given(BACKUP_SYNC, TWIN, 'sync-backups-after-sign-in').executeTest(async (server) => {
      const { data } = await at(server.url, sync);
      expect(data?.scheduled).toBe(masters.body(TWIN, 'backupSyncProjectRepositories').scheduled);
    }));

  it('create-repository: a blank service with a component is added to the project', () =>
    given(CREATE_REPOSITORY, CREATES, 'create-repository').executeTest(async (server) => {
      const operation = masters.operation(CREATES, 'createProjectRepository');
      const { data } = await at(server.url, () =>
        CREATE_REPOSITORY.fetch({
          path: { project: operation.params['projectSlug'] },
          body: operation.body as CreateProjectRepository,
        }),
      );
      expect(data?.repository?.name).toBe('contract-api');
      expect(data?.wrapperPath).toBe('components/contract/contract-api');
    }));

  it('delete-undeclared-repository: a repository the wrapper does not name is deleted', () =>
    given(DELETE_REPOSITORY, WRAPPER, 'delete-undeclared-repository').executeTest(
      async (server) => {
        const { params } = masters.operation(WRAPPER, 'deleteProjectRepository');
        const { response } = await at(server.url, () =>
          DELETE_REPOSITORY.fetch(
            githostAddress({ project: params['projectSlug'], name: params['undeclaredRepoName'] }),
          ),
        );
        expect(response?.status).toBe(200);
      },
    ));

  it('sync-backups: Setup schedules every repository’s backup', () =>
    given(BACKUP_SYNC, TWIN, 'sync-backups').executeTest(async (server) => {
      const { data } = await at(server.url, sync);
      expect(data?.scheduled).toBe(masters.body(TWIN, 'backupSyncProjectRepositories').scheduled);
    }));

  it('reconcile-repositories: the wrapper’s entries are reconciled and reported', () =>
    given(RECONCILE_REPOSITORIES, WRAPPER, 'reconcile-repositories').executeTest(async (server) => {
      const { data } = await at(server.url, () =>
        RECONCILE_REPOSITORIES.fetch({
          path: { project: param(WRAPPER, 'reconcileProjectRepositories', 'projectSlug') },
        }),
      );
      expect(data?.entries?.[0]?.outcome).toBe('KEPT');
      expect(data?.entries?.[0]?.path).toBe('components/qits-ci/qits-ci-service');
    }));

  it.each([
    ['nowhere yet', 'a project whose wrapper can get a copy'],
    ['set', 'a project whose wrapper has a copy'],
  ])('show-backup-address: where the wrapper is backed up (%s)', (_, state) =>
    given(BACKUP_ADDRESS, state, 'show-backup-address').executeTest(async (server) => {
      const { data } = await at(server.url, () =>
        BACKUP_ADDRESS.fetch({
          path: { project: param(state, 'getProjectBackupAddress', 'projectSlug') },
        }),
      );
      const recorded = masters.body(state, 'getProjectBackupAddress');
      expect(data?.backupUrl).toBe(recorded.backupUrl);
      expect(data?.changes).toHaveLength(recorded.changes.length);
    }),
  );

  it.each([
    ['preview-backup-address', 'a project whose wrapper can get a copy', true],
    ['set-backup-address', 'a project whose wrapper gets its copy', false],
  ] as const)('%s: what is copied, repository by repository', (interaction, state, preview) =>
    given(SET_BACKUP_ADDRESS, state, interaction).executeTest(async (server) => {
      const operation = masters.operation(state, 'setProjectBackupAddress');
      const { data } = await at(server.url, () =>
        SET_BACKUP_ADDRESS.fetch({
          path: { project: operation.params['projectSlug'] },
          body: operation.body as SetProjectBackupAddress,
        }),
      );
      expect(data?.preview).toBe(preview);
      // The mock server answers with one element of each shape.
      expect(new Set(data?.repositories.map((r) => r.outcome))).toEqual(
        new Set(['COPIED', 'NOT_COPIED']),
      );
    }),
  );

  it.each([
    ['preview-backup-removal', 'a project whose wrapper has a copy', true],
    ['remove-backup-address', 'a project whose wrapper loses its copy', false],
  ] as const)('%s: which copies end', (interaction, state, preview) =>
    given(REMOVE_BACKUP_ADDRESS, state, interaction).executeTest(async (server) => {
      const operation = masters.operation(state, 'removeProjectBackupAddress');
      const { data } = await at(server.url, () =>
        REMOVE_BACKUP_ADDRESS.fetch({
          path: { project: operation.params['projectSlug'] },
          body: operation.body as RemoveProjectBackupAddress,
        }),
      );
      expect(data?.preview).toBe(preview);
      expect(data?.repositories.map((r) => r.outcome)).toEqual(['STOPPED', 'STOPPED']);
    }),
  );
});
