import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { QitsOperationIdentity } from '@qits/angular';
import { addGoldenInteraction } from '@qits/angular/testing';
import { client as githostClient } from '../../api/githost/client.gen';
import { provideHeyApiClient } from '../../api/githost/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { githostGoldenMasters as masters, heldBy } from '../../../testing/golden-masters';
import { assertPactPart } from '../../../testing/pact-part';
import { repositoryNamed } from './repository-named';
import {
  LIST_PROJECT_WRAPPER,
  PROJECT_CARD_REPOSITORIES,
  PROJECT_REPOSITORIES,
  PROJECT_REPOSITORY_NAMES,
  PROJECT_REPOSITORY_PAGE,
  SETUP_REPOSITORIES,
} from './repository-records.operations';

/**
 * The repository rows' part of qits-landing-app's pact with qits-githost-goservice
 * (`repository-records.operations.ts`, qits-3387), in
 * `pacts/qits-landing-app_qits-githost-goservice.json` beside the code, history, lines-of-code and
 * raw image parts. These reads were qits-projects' `listProjectRepositories`; the githost's
 * `listProjectRepositoryRecords` answers the same shape. Four states record it:
 *
 * - "a project with a wrapper repository": three rows (`contract-old-service`, which the wrapper
 *   does not declare, the wrapper `contract-qits` and `qits-ci-service`), the wrapper's catalog
 *   naming `qits-ci-service`, and no backup yet;
 * - "a project with repository rows": two rows without a wrapper (`contract-service`, backed up,
 *   and a row with no name yet);
 * - "a project whose components back up to twins": two components with backup twins, one backed
 *   up, one 3 commits behind (qits-3653);
 * - "a project with a frontend repository": two rows, the frontend `contract-frontend` (component
 *   `contract`) and the wrapper `contract-qits`, whose catalog names `contract-frontend`
 *   (qits-3753).
 *
 * The interactions, by the UI interaction that makes them:
 *
 * - `show-project-workspaces` (`LIST_PROJECT_WRAPPER`): the Agents page's read of the wrapper and
 *   its main branch;
 * - `show-project-repositories` (`PROJECT_CARD_REPOSITORIES`): a project card's count and which
 *   repositories are archived, in both states;
 * - `show-project-repositories-tree` (`PROJECT_REPOSITORIES`): the Repositories page's tree and
 *   cards (the UI builder, the CI pages and the release request page read the same), in both;
 * - `show-repository-docs` and `search-components` (`PROJECT_REPOSITORY_NAMES`): a repository's
 *   Docs page and the Components search find a repository by name, in the wrapper's state (its
 *   `qits-ci-service` publishes qits-artifacts' `@contracts/qits-ci`);
 * - `link-metric-application` (`PROJECT_REPOSITORY_NAMES`, qits-4269): the Metrics page finds the
 *   repository that builds a pie slice's application, in the wrapper's state;
 * - `show-repository` (`PROJECT_REPOSITORY_PAGE`): a repository's page finds the address's
 *   repository by name and reads its archetype, in both;
 * - `show-undeclared-repositories` (`SETUP_REPOSITORIES`): Setup's read of which repositories the
 *   wrapper names, in the wrapper's state (`contract-old-service` is not declared);
 * - `show-docs-site` (`PROJECT_REPOSITORY_NAMES`, qits-2337, qits-3753): the docs reader hands a
 *   contracts or routes site off only to a repository of the project, in the wrapper's state
 *   (`qits-ci-service`, `@contracts/qits-ci`'s publisher) and the frontend's
 *   (`contract-frontend`, `@routes/contract-frontend`'s in qits-artifacts' "a docs catalog naming
 *   contract repositories").
 *
 * A field a state records as null (the wrapper in the rows' state, the backups in the wrapper's)
 * is bound in the state that records it (`heldBy`). Each test runs the operation's own `fetch`
 * against the mock server.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-githost-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS = ['listProjectRepositoryRecords'];
const OPERATION = 'listProjectRepositoryRecords';

const WRAPPER = 'a project with a wrapper repository, asked for by its slug';
const ROWS = 'a project with repository rows, asked for by its slug';
/** Two components with backup twins: one backed up, one 3 commits behind (qits-3653). */
const TWINS = 'a project whose components back up to twins, asked for by its slug';
/** A frontend, `contract-frontend`, and the wrapper that declares it (qits-3753). */
const FRONTEND = 'a project with a frontend repository, asked for by its slug';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-repository-records-pact-'));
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
    consumes: heldBy(masters, state, op.operationId, op.consumes),
  });
};

const projectOf = (state: string) => masters.operation(state, OPERATION).params['projectSlug'];

/** The number of rows `state` records. */
const recordedRows = (state: string) =>
  (masters.body(state, OPERATION) as { entries: unknown[] }).entries.length;

describe('qits-landing-app → qits-githost-goservice pact: the repository rows', () => {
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
      LIST_PROJECT_WRAPPER,
      PROJECT_CARD_REPOSITORIES,
      PROJECT_REPOSITORIES,
      PROJECT_REPOSITORY_NAMES,
      PROJECT_REPOSITORY_PAGE,
      SETUP_REPOSITORIES,
    ]) {
      expect(op.provider).toBe(PROVIDER);
      expect(op.operationId).toBe(OPERATION);
    }
  });

  it('show-project-workspaces: the project’s repositories, for its wrapper and its main branch', () =>
    given(LIST_PROJECT_WRAPPER, WRAPPER, 'show-project-workspaces').executeTest(async (server) => {
      const { data } = await at(server.url, () =>
        LIST_PROJECT_WRAPPER.fetch({ path: { project: projectOf(WRAPPER) } }),
      );
      expect(data?.wrapper?.repositoryName).toBeTruthy();
      const entries = data?.entries ?? [];
      expect(entries.length).toBeGreaterThan(0);
      expect(
        entries.every((entry) => !!entry.repository?.id && !!entry.repository.mainBranch),
      ).toBe(true);
    }));

  it.each([WRAPPER, ROWS])(
    'show-project-repositories: a project card counts the repositories in %s',
    (state) =>
      given(PROJECT_CARD_REPOSITORIES, state, 'show-project-repositories').executeTest(
        async (server) => {
          const { data } = await at(server.url, () =>
            PROJECT_CARD_REPOSITORIES.fetch({ path: { project: projectOf(state) } }),
          );
          expect(data?.entries?.length).toBe(recordedRows(state));
          expect(data?.entries?.every((entry) => entry.repository?.archived === false)).toBe(true);
        },
      ),
  );

  it('show-project-repositories-tree: the repositories and the wrapper’s catalog', () =>
    given(PROJECT_REPOSITORIES, WRAPPER, 'show-project-repositories-tree').executeTest(
      async (server) => {
        const { data } = await at(server.url, () =>
          PROJECT_REPOSITORIES.fetch({ path: { project: projectOf(WRAPPER) } }),
        );
        expect(data?.entries?.length).toBeGreaterThan(0);
        expect(data?.wrapper?.entries?.length).toBeGreaterThan(0);
      },
    ));

  it('show-project-repositories-tree: rows without a wrapper, one backed up', () =>
    given(PROJECT_REPOSITORIES, ROWS, 'show-project-repositories-tree').executeTest(
      async (server) => {
        const { data } = await at(server.url, () =>
          PROJECT_REPOSITORIES.fetch({ path: { project: projectOf(ROWS) } }),
        );
        expect(data?.wrapper ?? null).toBeNull();
        expect(data?.entries?.[0]?.repository?.lastBackup?.outcome).toBe('SUCCEEDED');
      },
    ));

  it('show-project-repositories-tree: components backed up to twins, one behind', () =>
    given(PROJECT_REPOSITORIES, TWINS, 'show-project-repositories-tree').executeTest(
      async (server) => {
        const { data } = await at(server.url, () =>
          PROJECT_REPOSITORIES.fetch({ path: { project: projectOf(TWINS) } }),
        );
        // The mock answers each row with the recorded first one's types: the wrapper, which has
        // no twin. The page spec reads the backed-up rows from the recording itself.
        expect(data?.entries?.length).toBeGreaterThan(0);
        expect(data?.wrapper?.entries?.length).toBeGreaterThan(0);
      },
    ));

  it.each(['show-repository-docs', 'search-components', 'link-metric-application'] as const)(
    '%s: the project’s repositories, found by name',
    (interaction) =>
      given(PROJECT_REPOSITORY_NAMES, WRAPPER, interaction).executeTest(async (server) => {
        const { data } = await at(server.url, () =>
          PROJECT_REPOSITORY_NAMES.fetch({ path: { project: projectOf(WRAPPER) } }),
        );
        const entries = data?.entries ?? [];
        expect(entries.length).toBeGreaterThan(0);
        const name = entries[0].repository?.name ?? '';
        expect(name).toBeTruthy();
        expect(repositoryNamed(entries, name)?.name).toBe(name);
        expect(repositoryNamed(entries, 'no-such-repository')).toBeUndefined();
      }),
  );

  it.each([WRAPPER, ROWS])(
    'show-repository: the project’s repositories, the address’s found by name (%s)',
    (state) =>
      given(PROJECT_REPOSITORY_PAGE, state, 'show-repository').executeTest(async (server) => {
        const { data } = await at(server.url, () =>
          PROJECT_REPOSITORY_PAGE.fetch({ path: { project: projectOf(state) } }),
        );
        const entries = data?.entries ?? [];
        expect(entries.length).toBeGreaterThan(0);
        const name = entries[0].repository?.name ?? '';
        expect(repositoryNamed(entries, name)?.archetype).toBeTruthy();
      }),
  );

  it('show-undeclared-repositories: Setup reads which repositories the wrapper names', () =>
    given(SETUP_REPOSITORIES, WRAPPER, 'show-undeclared-repositories').executeTest(
      async (server) => {
        const { data } = await at(server.url, () =>
          SETUP_REPOSITORIES.fetch({ path: { project: projectOf(WRAPPER) } }),
        );
        const entries = data?.entries ?? [];
        expect(entries.some((entry) => entry.declared === false)).toBe(true);
        expect(entries[0]?.repository?.name).toBeTruthy();
      },
    ));

  it.each([
    [WRAPPER, 'qits-ci-service'],
    [FRONTEND, 'contract-frontend'],
  ])(
    'show-docs-site: the docs reader hands off only to a repository of the project (%s)',
    (state, publisher) =>
      given(PROJECT_REPOSITORY_NAMES, state, 'show-docs-site').executeTest(async (server) => {
        const { data } = await at(server.url, () =>
          PROJECT_REPOSITORY_NAMES.fetch({ path: { project: projectOf(state) } }),
        );
        const entries = data?.entries ?? [];
        expect(entries.length).toBeGreaterThan(0);
        expect(entries[0].repository?.name).toBeTruthy();
        // The recording the docs reader's spec answers with holds the site's publisher.
        const recorded = masters.body(state, OPERATION) as {
          entries: { repository: { name: string } }[];
        };
        expect(recorded.entries.map((entry) => entry.repository.name)).toContain(publisher);
      }),
  );
});
