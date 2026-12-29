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
  heldBy,
  singleQueryValue,
} from '../../../testing/golden-masters';
import {
  BRANCH_COMMITS,
  COMMIT_CHANGES,
  COMMIT_FILE_DIFF,
  NAMED_REPOSITORIES,
  PLATFORM_REPOSITORIES,
} from './history.operations';

/**
 * The code pages' history part of qits-landing-app's pact with qits-githost-goservice
 * (`history.operations.ts`; qits-3051, the githost's since qits-3387), in
 * `pacts/qits-landing-app_qits-githost-goservice.json` beside the other parts: a branch's commits,
 * one commit's files and one file's patch (state `a repository with a branch off main, asked for
 * by its name`, which records `feature/contract` two commits ahead of `main`), and every repository row of every
 * project (`a project with a wrapper repository` and `a project with repository rows`). Each test
 * runs the operation's own `fetch` against the pact mock server. A field a state records as null
 * (every file's `submodule` here) is bound by the state that records it (`heldBy`); no state
 * records a refusal, so the refusal (`HISTORY_REFUSAL`) is covered by plain specs only.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-githost-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const STATES = {
  commits: 'a repository with a branch off main, asked for by its name',
  catalogue: ['a project with a wrapper repository', 'a project with repository rows'],
} as const;

const OPERATIONS = [
  'listBranchCommits',
  'listCommitChanges',
  'getCommitFileDiff',
  'listRepositoryRecords',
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
    consumes: heldBy(masters, state, op.operationId, op.consumes),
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

describe('qits-landing-app → qits-githost-goservice pact: code history', () => {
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

  it('show-branch-commits: the Commits page lists a branch’s commits', () =>
    given('show-branch-commits', STATES.commits, BRANCH_COMMITS).executeTest(async (server) => {
      const op = masters.operation(STATES.commits, 'listBranchCommits');
      const branch = singleQueryValue(exampleQuery(op)['branch']);
      const { error, data } = await at(server.url, () =>
        BRANCH_COMMITS.fetch({
          path: { repoId: op.params['repoName'] },
          query: { project: op.params['projectSlug'], branch },
        }),
      );
      expect(error).toBeUndefined();
      expect(data?.branch).toBe(branch);
      expect(data?.commits?.length).toBeGreaterThan(0);
      expect(data?.truncated).toBe(false);
    }));

  it('show-commit-changes: a commit’s files', () =>
    given('show-commit-changes', STATES.commits, COMMIT_CHANGES).executeTest(async (server) => {
      const { params } = masters.operation(STATES.commits, 'listCommitChanges');
      const { error, data } = await at(server.url, () =>
        COMMIT_CHANGES.fetch({
          path: { repoId: params['repoName'], commitHash: params['commit'] },
          query: { project: params['projectSlug'] },
        }),
      );
      expect(error).toBeUndefined();
      expect(data?.files?.length).toBe(data?.total);
      expect(data?.truncated).toBe(false);
    }));

  it('show-commit-changes: one file’s patch in a commit', () =>
    given('show-commit-changes', STATES.commits, COMMIT_FILE_DIFF).executeTest(async (server) => {
      const op = masters.operation(STATES.commits, 'getCommitFileDiff');
      const path = singleQueryValue(exampleQuery(op)['path']);
      const { error, data } = await at(server.url, () =>
        COMMIT_FILE_DIFF.fetch({
          path: { repoId: op.params['repoName'], commitHash: op.params['commit'] },
          query: { project: op.params['projectSlug'], path },
        }),
      );
      expect(error).toBeUndefined();
      expect(data?.path).toBe(path);
      expect(data?.diff).toContain('@@');
    }));

  it.each(STATES.catalogue)(
    'find-text-references: a text’s release request or repository is looked up in it (%s)',
    (state) =>
      given('find-text-references', state, NAMED_REPOSITORIES).executeTest(async (server) => {
        const { error, data } = await at(server.url, () => NAMED_REPOSITORIES.fetch({}));
        expect(error).toBeUndefined();
        expect(data?.repositories?.every((repository) => !!repository.projectSlug)).toBe(true);
      }),
  );

  it.each(STATES.catalogue)(
    'show-platform-repositories: the orphaned repositories page reads the catalogue (%s)',
    (state) =>
      given('show-platform-repositories', state, PLATFORM_REPOSITORIES).executeTest(
        async (server) => {
          const { error, data } = await at(server.url, () => PLATFORM_REPOSITORIES.fetch({}));
          expect(error).toBeUndefined();
          expect(data?.repositories?.length).toBeGreaterThan(0);
        },
      ),
  );
});
