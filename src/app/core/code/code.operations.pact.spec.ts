import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as githostClient } from '../../api/githost/client.gen';
import { provideHeyApiClient } from '../../api/githost/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { addGoldenInteraction, exampleQuery } from '@qits/angular/testing';
import { assertPactPart } from '../../../testing/pact-part';
import {
  githostGoldenMasters as masters,
  isRecorded,
  singleQueryValue,
} from '../../../testing/golden-masters';
import { asBranches, asFile, asTags, asTree } from './code';
import { LIST_READABLE_REPOSITORIES } from './code.consumes';
import {
  REPOSITORY_BRANCHES,
  REPOSITORY_FILE,
  REPOSITORY_TAGS,
  REPOSITORY_TREE,
  STORED_REPOSITORIES,
} from './code.operations';

/**
 * The code operations' part of qits-landing-app's pact with qits-githost-service
 * (`code.operations.ts`, qits-3051), in `pacts/qits-landing-app_qits-githost-service.json` beside
 * the lines-of-code and raw image parts. Each test runs the operation's own `fetch` against a pact
 * mock server answering with qits-githost's golden master, from the provider state that records
 * it: a repository's branches (`a repository with a side branch`), its tags (`a repository with
 * the release tag`), its tree and one file at `main` (`a repository with files on main`), and
 * every stored repository (`two repositories`; one of them unreadable, once the pin records it).
 * A repository is asked for by its name and its project's slug (qits-4946).
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-githost-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const STATES = {
  branches: 'a repository with a side branch, asked for by its name',
  tags: 'a repository with the release tag, asked for by its name',
  files: 'a repository with files on main, asked for by its name',
  stored: 'two repositories',
  /** Recorded from a later qits-githost release on (qits-4766). */
  unreadable: 'two repositories, one unreadable',
} as const;

const OPERATIONS = [
  'getRepository',
  'listTags',
  'getRepositoryTree',
  'getRepositoryFile',
  'listRepositories',
];

let dir = '';
let pact: PactV4;

/** What an interaction takes of an operation: its provider, operationId and `consumes`. */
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
    consumes: op.consumes,
  });
};

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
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

describe('qits-landing-app → qits-githost-service pact: code', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'qits-landing-pact-'));
    pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });
  });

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

  it('show-repository-branches: the Code and Commits pages read the branches', () =>
    given('show-repository-branches', STATES.branches, REPOSITORY_BRANCHES).executeTest(
      async (server) => {
        const { params } = masters.operation(STATES.branches, 'getRepository');
        const { error, data } = await at(server.url, () =>
          REPOSITORY_BRANCHES.fetch({
            path: { repoId: params['repoName'] },
            query: { project: params['projectSlug'] },
          }),
        );
        expect(error).toBeUndefined();
        const branches = asBranches(data);
        expect(branches.defaultBranch).toBe('main');
        expect(branches.branches).toHaveLength(2);
      },
    ));

  it('show-repository-tags: the Code page offers the tags as revs', () =>
    given('show-repository-tags', STATES.tags, REPOSITORY_TAGS).executeTest(async (server) => {
      const { params } = masters.operation(STATES.tags, 'listTags');
      const { error, data } = await at(server.url, () =>
        REPOSITORY_TAGS.fetch({
          path: { repoId: params['repoName'] },
          query: { project: params['projectSlug'] },
        }),
      );
      expect(error).toBeUndefined();
      expect(asTags(data).tags?.length).toBeGreaterThan(0);
    }));

  it('show-repository-tree: the Code page draws the tree at a rev', () =>
    given('show-repository-tree', STATES.files, REPOSITORY_TREE).executeTest(async (server) => {
      const op = masters.operation(STATES.files, 'getRepositoryTree');
      const rev = singleQueryValue(exampleQuery(op)['rev']);
      const { error, data } = await at(server.url, () =>
        REPOSITORY_TREE.fetch({
          path: { repoId: op.params['repoName'] },
          query: { project: op.params['projectSlug'], rev },
        }),
      );
      expect(error).toBeUndefined();
      expect(asTree(data).paths).toHaveLength(5);
    }));

  it('show-repository-file: the Code page shows the chosen file', () =>
    given('show-repository-file', STATES.files, REPOSITORY_FILE).executeTest(async (server) => {
      const op = masters.operation(STATES.files, 'getRepositoryFile');
      const query = exampleQuery(op);
      const rev = singleQueryValue(query['rev']);
      const path = singleQueryValue(query['path']);
      const { error, data } = await at(server.url, () =>
        REPOSITORY_FILE.fetch({
          path: { repoId: op.params['repoName'] },
          query: { project: op.params['projectSlug'], rev, path },
        }),
      );
      expect(error).toBeUndefined();
      const file = asFile(data);
      expect(file.path).toBe(path);
      expect(file.binary).toBe(false);
    }));

  it.each([
    ['show-failed-test-code', 'an open failed test finds its file in the tree'],
    ['show-release-request-entities', 'the Reports tab looks for descriptions of a database'],
  ] as const)('%s: %s', (slug, _) =>
    given(slug, STATES.files, REPOSITORY_TREE).executeTest(async (server) => {
      const op = masters.operation(STATES.files, 'getRepositoryTree');
      const { data } = await at(server.url, () =>
        REPOSITORY_TREE.fetch({
          path: { repoId: op.params['repoName'] },
          query: {
            project: op.params['projectSlug'],
            rev: singleQueryValue(exampleQuery(op)['rev']),
          },
        }),
      );
      expect(asTree(data).paths).toHaveLength(5);
    }),
  );

  it.each([
    ['show-failed-test-code', 'an open failed test reads its file'],
    ['show-release-request-entities', 'the Reports tab reads a description of a database'],
  ] as const)('%s: %s', (slug, _) =>
    given(slug, STATES.files, REPOSITORY_FILE).executeTest(async (server) => {
      const op = masters.operation(STATES.files, 'getRepositoryFile');
      const query = exampleQuery(op);
      const rev = singleQueryValue(query['rev']);
      const path = singleQueryValue(query['path']);
      const { data } = await at(server.url, () =>
        REPOSITORY_FILE.fetch({
          path: { repoId: op.params['repoName'] },
          query: { project: op.params['projectSlug'], rev, path },
        }),
      );
      expect(asFile(data).content).toBeTruthy();
    }),
  );

  it('show-stored-repositories: the orphaned repositories page lists what the host stores', () =>
    given('show-stored-repositories', STATES.stored, {
      ...STORED_REPOSITORIES,
      consumes: LIST_READABLE_REPOSITORIES,
    }).executeTest(async (server) => {
      const { error, data } = await at(server.url, () => STORED_REPOSITORIES.fetch({}));
      expect(error).toBeUndefined();
      expect(data?.repositories?.length).toBeGreaterThan(0);
    }));

  it.skipIf(!isRecorded(STATES.unreadable, 'listRepositories', masters))(
    'show-stored-repositories: the orphaned repositories page marks an unreadable one',
    () =>
      given('show-stored-repositories', STATES.unreadable, STORED_REPOSITORIES).executeTest(
        async (server) => {
          const { error, data } = await at(server.url, () => STORED_REPOSITORIES.fetch({}));
          expect(error).toBeUndefined();
          expect(data?.repositories?.some((repository) => repository.unreadable)).toBe(true);
        },
      ),
  );
});
