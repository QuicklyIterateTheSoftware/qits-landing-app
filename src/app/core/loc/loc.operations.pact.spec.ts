import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as githostClient } from '../../api/githost/client.gen';
import { provideHeyApiClient } from '../../api/githost/client/client.gen';
import { addGoldenInteraction } from '@qits/angular/testing';
import { assertPactPart } from '../../../testing/pact-part';
import { githostGoldenMasters as masters, isRecorded } from '../../../testing/golden-masters';
import { repositoryRef, type RepositoryRef } from '$core/repositories/repository-ref';
import { linesByRepository, lineTotals, techStack } from './lines-of-code';
import type { LocEntry } from './loc.consumes';
import { LOC_LIST } from './loc.operations';

/**
 * qits-landing-app's pact with qits-githost-service (epic qits-112), in
 * `pacts/qits-landing-app_qits-githost-service.json`: the lines-of-code operation's part
 * (`LOC_LIST`, `loc.operations.ts`, qits-2146; moved here unchanged from `LocStore`'s pact spec).
 *
 * This spec owns the file's `listLoc` interactions; `raw-images.operations.pact.spec.ts` owns the raw
 * read's (qits-734). It has one interaction per kind of list the cards meet, each from its own provider state: a repository
 * counted, one counted at an older commit (STALE), one never counted, one without a commit, and a
 * list mixing counted and never counted. A row is found by its project's slug and its name, so the
 * named states answer (qits-4946), and one more in which two projects have a repository of one name. The Components page and a repository's page read the same
 * list for each repository's tech stack (`show-component-facts`, qits-3653), from the counted one.
 * Each binds only `LOC_LIST.consumes`, the list the read narrows its answer to. See
 * `src/testing/pact-part.ts` for how the file is written and compared.
 *
 * The mock server answers from the matchers' examples (a language list is its first recorded
 * language, repeated), not the recorded body itself, so these tests check what kind of total the
 * read makes (`lineTotals`); `lines-of-code.spec.ts` checks the exact sums against the recorded
 * bodies. Each test runs the operation's own `fetch` against the mock server.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-githost-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Its unreadable repository was never counted; recorded from a later qits-githost release on (qits-4766). */
const UNREADABLE = 'two named repositories, one counted and one unreadable';

/** `contract` and `contract-other` each have a `contract-service`. */
const TWINS = 'two projects with a repository of the same name';

const given = (
  state: string,
  interaction: 'show-project-loc' | 'show-component-facts' = 'show-project-loc',
) => {
  if (LOC_LIST.provider !== PROVIDER) throw new Error('LOC_LIST is not ours');
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: LOC_LIST.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction },
    consumes: LOC_LIST.consumes,
  });
};

/** The state's rows as repositories, in the recorded order. */
const refs = (state: string): readonly RepositoryRef[] =>
  (masters.body(state, 'listLoc') as { entries: LocEntry[] }).entries.map((entry) =>
    repositoryRef(entry.projectSlug, entry.repository)!,
  );

/** The repository of the state's row with `status`. */
const refWithStatus = (state: string, status: LocEntry['status']): RepositoryRef => {
  const entry = (masters.body(state, 'listLoc') as { entries: LocEntry[] }).entries.find(
    (e) => e.status === status,
  )!;
  return repositoryRef(entry.projectSlug, entry.repository)!;
};

/** The lines read against the mock server at `url`, as `lineTotals` sums them. */
async function readAt(url: string) {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(githostClient),
    ],
  });
  githostClient.setConfig({ baseUrl: url });
  const { data } = await TestBed.runInInjectionContext(() => LOC_LIST.fetch({}));
  const byRepository = linesByRepository(data?.entries ?? []);
  return {
    totals: (repositories: readonly RepositoryRef[]) => lineTotals(byRepository, repositories),
  };
}

describe('qits-landing-app → qits-githost-service pact', () => {
  afterAll(() => {
    githostClient.setConfig({ baseUrl: '' });
    try {
      assertPactPart(
        join(dir, `${CONSUMER}-${PROVIDER}.json`),
        COMMITTED,
        ['listLoc'],
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('show-project-loc: a counted repository adds its lines', () =>
    given('a repository with counted lines').executeTest(async (server) => {
      const store = await readAt(server.url);
      const totals = store.totals(refs('a repository with counted lines'));
      expect(totals?.uncounted).toBe(false);
      expect(totals?.main).toBeGreaterThan(0);
      expect(totals?.test).toBeGreaterThan(0);
      expect(totals?.languages.length).toBeGreaterThan(0);
      expect(totals?.languages.every((l) => l.language.length > 0)).toBe(true);
    }));

  it('show-project-loc: a repository counted at an older commit adds that count', () =>
    given('a named repository counted at an older commit').executeTest(async (server) => {
      const store = await readAt(server.url);
      const totals = store.totals(refs('a named repository counted at an older commit'));
      expect(totals?.uncounted).toBe(false);
      expect(totals?.main).toBeGreaterThan(0);
      expect(totals?.languages.length).toBeGreaterThan(0);
    }));

  it('show-project-loc: a repository never counted adds nothing', () =>
    given('a named repository not counted yet').executeTest(async (server) => {
      const store = await readAt(server.url);
      expect(store.totals(refs('a named repository not counted yet'))).toEqual({
        main: 0,
        test: 0,
        uncounted: true,
        unreadable: 0,
        languages: [],
      });
    }));

  it('show-project-loc: a repository without a commit adds nothing', () =>
    given('a named repository with no commit').executeTest(async (server) => {
      const store = await readAt(server.url);
      expect(store.totals(refs('a named repository with no commit'))).toEqual({
        main: 0,
        test: 0,
        uncounted: false,
        unreadable: 0,
        languages: [],
      });
    }));

  it('show-project-loc: a list mixing counted and never counted sums the counted one', () =>
    given('two named repositories, one counted').executeTest(async (server) => {
      const store = await readAt(server.url);
      const counted = refWithStatus('two named repositories, one counted', 'COUNTED');
      const pending = refWithStatus('two named repositories, one counted', 'PENDING');
      const both = store.totals([counted, pending]);
      expect(both?.uncounted).toBe(true);
      expect(both?.main).toBeGreaterThan(0);
      expect(store.totals([counted])).toEqual({ ...both, uncounted: false });
    }));

  it.skipIf(!isRecorded(UNREADABLE, 'listLoc', masters))(
    'show-project-loc: an unreadable repository adds nothing and is counted as unreadable',
    () =>
      given(UNREADABLE).executeTest(async (server) => {
        const store = await readAt(server.url);
        const counted = refWithStatus(UNREADABLE, 'COUNTED');
        const unreadable = refWithStatus(UNREADABLE, 'UNREADABLE');
        const both = store.totals([counted, unreadable]);
        expect(both.unreadable).toBe(1);
        expect(both.main).toBeGreaterThan(0);
        expect(store.totals([counted])).toEqual({ ...both, unreadable: 0 });
      }),
  );

  it('show-project-loc: two projects each have a repository of one name', () =>
    given(TWINS).executeTest(async (server) => {
      const { totals } = await readAt(server.url);
      const [one, other] = refs(TWINS);
      expect([one.name, one.project === other.project]).toEqual([other.name, false]);
      expect(totals([one])).toMatchObject({ main: 0, uncounted: false, unreadable: 0 });
    }));

  it('show-component-facts: a counted repository has a tech stack', () =>
    given('a repository with counted lines', 'show-component-facts').executeTest(async (server) => {
      const store = await readAt(server.url);
      const totals = store.totals(refs('a repository with counted lines'));
      expect(techStack(totals).length).toBeGreaterThan(0);
    }));
});
