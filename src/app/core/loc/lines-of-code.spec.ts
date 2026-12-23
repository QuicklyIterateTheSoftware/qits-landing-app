import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideHeyApiClient } from '../../api/githost/client/client.gen';
import { client as githostClient } from '../../api/githost/client.gen';
import { githostGoldenMaster, githostGoldenMasters } from '../../../testing/golden-masters';
import {
  languageRows,
  LinesOfCode,
  projectLineRows,
  techStack,
  unreadableRepositories,
  unreadableRepository,
  type LineTotals,
} from './lines-of-code';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const COUNTED = 'a repository with counted lines';
const PENDING = 'a repository not counted yet';
const EMPTY = 'a repository with no commit';
const MIXED = 'two repositories, one counted';
const STALE = 'a repository counted at an older commit';

/**
 * The counted recording's CODE languages, summed: Java 3/2 and TypeScript 4/1 tie on 5, by name.
 * Its JSON (DATA) and Markdown (DOCS) rows are left out.
 */
const COUNTED_LANGUAGES = [
  { language: 'Java', main: 3, test: 2 },
  { language: 'TypeScript', main: 4, test: 1 },
];

/** An id qits-githost's golden masters do not hold. */
const OTHER_ID = '00000000-0000-4000-8000-0000000000ff';

/** The state's frozen repository id, by param name. */
const param = (state: string, name = 'repositoryId') =>
  githostGoldenMasters.operation(state, 'listLoc').params[name];

describe('LinesOfCode', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(githostClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  /** A store whose one load is answered with qits-githost's golden master for `state`. */
  async function loadedWith(state: string) {
    const store = TestBed.inject(LinesOfCode);
    store.load();
    TestBed.tick();
    await settle();
    http.expectOne('/githost/api/loc').flush(githostGoldenMaster(state, 'listLoc'));
    await settle();
    return store;
  }

  it('sums the code of a counted repository: Java 3/2, TypeScript 4/1, not JSON or Markdown', async () => {
    const store = await loadedWith(COUNTED);
    expect(store.status()).toBe('loaded');
    expect(store.totals([param(COUNTED)])).toEqual({
      main: 7,
      test: 3,
      uncounted: false,
      unreadable: 0,
      languages: COUNTED_LANGUAGES,
    });
  });

  it('leaves out a repository never counted, and does not ask again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const store = TestBed.inject(LinesOfCode);
    store.load();
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
    http.expectOne('/githost/api/loc').flush(githostGoldenMaster(PENDING, 'listLoc'));
    await vi.advanceTimersByTimeAsync(0);
    expect(store.totals([param(PENDING)])).toEqual({
      main: 0,
      test: 0,
      uncounted: true,
      unreadable: 0,
      languages: [],
    });
    await vi.advanceTimersByTimeAsync(60_000);
    http.expectNone('/githost/api/loc');
  });

  it('uses the older count of a repository whose tip is not counted yet', async () => {
    const store = await loadedWith(STALE);
    expect(store.totals([param(STALE)])).toEqual({
      main: 7,
      test: 3,
      uncounted: false,
      unreadable: 0,
      languages: COUNTED_LANGUAGES,
    });
  });

  it('adds nothing for a repository without a commit', async () => {
    const store = await loadedWith(EMPTY);
    expect(store.totals([param(EMPTY)])).toEqual({
      main: 0,
      test: 0,
      uncounted: false,
      unreadable: 0,
      languages: [],
    });
  });

  it('sums a mixed list from its counted repository alone', async () => {
    const store = await loadedWith(MIXED);
    const counted = param(MIXED, 'countedRepositoryId');
    const pending = param(MIXED, 'pendingRepositoryId');
    expect(store.totals([counted, pending])).toEqual({
      main: 7,
      test: 3,
      uncounted: true,
      unreadable: 0,
      languages: COUNTED_LANGUAGES,
    });
    expect(store.totals([counted])).toEqual({
      main: 7,
      test: 3,
      uncounted: false,
      unreadable: 0,
      languages: COUNTED_LANGUAGES,
    });
  });

  it('adds nothing for a repository qits-githost does not hold', async () => {
    const store = await loadedWith(COUNTED);
    expect(store.totals([OTHER_ID])).toEqual({
      main: 0,
      test: 0,
      uncounted: false,
      unreadable: 0,
      languages: [],
    });
  });

  // The next two are derived from recordings: qits-githost records no repository it cannot read.
  it('counts an unreadable repository that was never counted', async () => {
    const store = TestBed.inject(LinesOfCode);
    store.load();
    TestBed.tick();
    await settle();
    const body = githostGoldenMaster(MIXED, 'listLoc');
    const pending = param(MIXED, 'pendingRepositoryId');
    http.expectOne('/githost/api/loc').flush({
      ...body,
      entries: body.entries.map((entry: { repositoryId: string }) =>
        entry.repositoryId === pending
          ? { ...entry, commitSha: null, status: 'UNREADABLE', languages: [] }
          : entry,
      ),
    });
    await settle();
    expect(store.totals([param(MIXED, 'countedRepositoryId'), pending])).toEqual({
      main: 7,
      test: 3,
      uncounted: false,
      unreadable: 1,
      languages: COUNTED_LANGUAGES,
    });
    expect(store.totals([pending])).toEqual({
      main: 0,
      test: 0,
      uncounted: false,
      unreadable: 1,
      languages: [],
    });
  });

  it('keeps the last count of an unreadable repository, and counts it as unreadable', async () => {
    const store = TestBed.inject(LinesOfCode);
    store.load();
    TestBed.tick();
    await settle();
    const body = githostGoldenMaster(COUNTED, 'listLoc');
    http.expectOne('/githost/api/loc').flush({
      ...body,
      entries: body.entries.map((entry: object) => ({ ...entry, status: 'UNREADABLE' })),
    });
    await settle();
    expect(store.totals([param(COUNTED)])).toEqual({
      main: 7,
      test: 3,
      uncounted: false,
      unreadable: 1,
      languages: COUNTED_LANGUAGES,
    });
  });

  it('sums each language over several repositories, largest first', async () => {
    // Derived from the counted recording: the same entry once more under a second id, so every
    // language counts twice. qits-githost records no state with two counted repositories.
    const store = TestBed.inject(LinesOfCode);
    store.load();
    TestBed.tick();
    await settle();
    const body = githostGoldenMaster(COUNTED, 'listLoc');
    const second = { ...structuredClone(body.entries[0]), repositoryId: OTHER_ID };
    http.expectOne('/githost/api/loc').flush({ ...body, entries: [...body.entries, second] });
    await settle();
    expect(store.totals([param(COUNTED), OTHER_ID])).toEqual({
      main: 14,
      test: 6,
      uncounted: false,
      unreadable: 0,
      languages: COUNTED_LANGUAGES.map((l) => ({ ...l, main: l.main * 2, test: l.test * 2 })),
    });
  });

  it('requests nothing until asked to load', async () => {
    TestBed.inject(LinesOfCode);
    TestBed.tick();
    await settle();
    http.expectNone('/githost/api/loc');
  });

  it('reports a failed list', async () => {
    const store = TestBed.inject(LinesOfCode);
    store.load();
    TestBed.tick();
    await settle();
    http.expectOne('/githost/api/loc').flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(store.status()).toBe('error');
    expect(store.totals([param(COUNTED)])).toBeUndefined();
  });
});

/** Totals over `languages`, each `[name, main, test]`, as `lineTotals` sorts them. */
function totals(...languages: [string, number, number][]): LineTotals {
  const rows = languages.map(([language, main, test]) => ({ language, main, test }));
  return {
    main: rows.reduce((sum, row) => sum + row.main, 0),
    test: rows.reduce((sum, row) => sum + row.test, 0),
    uncounted: false,
    unreadable: 0,
    languages: rows,
  };
}

describe('what the lines say of an unreadable repository', () => {
  const never = { ...totals(), unreadable: 1 };
  const old = { ...totals(['Go', 9, 4]), unreadable: 1 };

  it('says nothing of readable ones', () => {
    expect(unreadableRepository(totals())).toBeUndefined();
    expect(unreadableRepositories(totals(['Go', 1, 0]), totals())).toBeUndefined();
  });

  it('says of one repository whether its lines are an old count', () => {
    expect(unreadableRepository(never)).toBe('The git host cannot read this repository.');
    expect(unreadableRepository(old)).toBe(
      'The git host cannot read this repository: these are its lines as last counted.',
    );
  });

  it('says that a sum with an unreadable repository is not complete', () => {
    expect(unreadableRepositories(totals(['Go', 9, 4]), never)).toBe(
      'Not complete: the git host cannot read 1 repository, so its lines are old or missing.',
    );
    expect(unreadableRepositories(old, never)).toBe(
      'Not complete: the git host cannot read 2 repositories, so their lines are old or missing.',
    );
    expect(unreadableRepositories(never, totals())).toBe('The git host cannot read 1 repository.');
  });
});

describe('techStack', () => {
  it('names the largest languages, at most three', () => {
    const lines = totals(['Java', 40, 10], ['TypeScript', 20, 5], ['Go', 15, 0], ['Kotlin', 10, 0]);
    expect(techStack(lines)).toEqual(['Java', 'TypeScript', 'Go']);
  });

  it('leaves out a language under a tenth of the code lines, main and test together', () => {
    const lines = totals(['Java', 80, 11], ['Shell', 5, 4]);
    expect(techStack(lines)).toEqual(['Java']);
  });

  it('keeps a language at exactly a tenth', () => {
    expect(techStack(totals(['Go', 9, 0], ['Shell', 1, 0]))).toEqual(['Go', 'Shell']);
  });

  it('names nothing without lines', () => {
    expect(techStack(totals())).toEqual([]);
    expect(techStack(totals(['Java', 0, 0]))).toEqual([]);
  });
});

describe('languageRows', () => {
  it('shows up to four languages as they are', () => {
    const lines = totals(['Java', 4, 1], ['Go', 3, 0], ['Shell', 2, 0], ['SQL', 1, 0]);
    expect(languageRows(lines.languages)).toEqual(lines.languages);
  });

  it('sums the languages after the fourth as Other', () => {
    const lines = totals(
      ['A', 9, 1],
      ['B', 8, 0],
      ['C', 7, 0],
      ['D', 6, 0],
      ['E', 2, 1],
      ['F', 1, 2],
    );
    expect(languageRows(lines.languages).map((row) => [row.language, row.main, row.test])).toEqual([
      ['A', 9, 1],
      ['B', 8, 0],
      ['C', 7, 0],
      ['D', 6, 0],
      ['Other', 3, 3],
    ]);
  });
});

describe('projectLineRows', () => {
  it('shows the live languages, then the archived repositories as one row', () => {
    const live = totals(['Go', 9, 4], ['Java', 2, 1]);
    const archived = totals(['Java', 50, 60], ['TypeScript', 5, 0]);
    expect(projectLineRows(live, archived)).toEqual([
      { language: 'Go', main: 9, test: 4 },
      { language: 'Java', main: 2, test: 1 },
      { language: 'Archived', main: 55, test: 60 },
    ]);
  });

  it('keeps the archived row after Other', () => {
    const live = totals(['A', 5, 0], ['B', 4, 0], ['C', 3, 0], ['D', 2, 0], ['E', 1, 0]);
    expect(projectLineRows(live, totals(['Java', 7, 0])).map((row) => row.language)).toEqual([
      'A',
      'B',
      'C',
      'D',
      'Other',
      'Archived',
    ]);
  });

  it('leaves the archived row out when archived repositories hold no lines', () => {
    const live = totals(['Go', 1, 0]);
    expect(projectLineRows(live, totals())).toEqual(live.languages);
  });
});
