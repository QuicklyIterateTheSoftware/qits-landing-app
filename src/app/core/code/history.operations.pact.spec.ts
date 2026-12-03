import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { addGoldenInteraction } from '@qits/angular/testing';
import { assertPactPart } from '../../../testing/pact-part';
import { projectsGoldenMasters as masters } from '../../../testing/golden-masters';
import { BRANCH_COMMITS, PLATFORM_REPOSITORIES } from './history.operations';

/**
 * The code pages' part of qits-landing-app's pact with qits-projects-service
 * (`history.operations.ts`, qits-3051), in `pacts/qits-landing-app_qits-projects-service.json`
 * beside the other parts: a branch's commits (state `a release request awaiting approval`, whose
 * recording reads its side branch) and every repository of every project (`a project with 3
 * repositories`). Each test runs the operation's own `fetch` against the pact mock server.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-projects-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const STATES = {
  commits: 'a release request awaiting approval',
  catalogue: 'a project with 3 repositories',
} as const;

const OPERATIONS = ['listBranchCommits', 'listRepositories'];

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
      provideHeyApiClient(projectsClient),
    ],
  });
  projectsClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

describe('qits-landing-app → qits-projects-service pact: code history', () => {
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'qits-landing-pact-'));
    pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });
  });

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

  it('show-branch-commits: the Commits page lists a branch’s commits', () =>
    given('show-branch-commits', STATES.commits, BRANCH_COMMITS).executeTest(async (server) => {
      const op = masters.operation(STATES.commits, 'listBranchCommits');
      const branch = op.query?.['branch'] ?? '';
      const { error, data } = await at(server.url, () =>
        BRANCH_COMMITS.fetch({ path: { repoId: op.params['repositoryId'] }, query: { branch } }),
      );
      expect(error).toBeUndefined();
      expect(data?.branch).toBe(branch);
      expect(data?.commits?.length).toBeGreaterThan(0);
    }));

  it('show-platform-repositories: the orphaned repositories page reads the catalogue', () =>
    given('show-platform-repositories', STATES.catalogue, PLATFORM_REPOSITORIES).executeTest(
      async (server) => {
        const { error, data } = await at(server.url, () => PLATFORM_REPOSITORIES.fetch({}));
        expect(error).toBeUndefined();
        expect(data?.repositories?.length).toBeGreaterThan(0);
      },
    ));
});
