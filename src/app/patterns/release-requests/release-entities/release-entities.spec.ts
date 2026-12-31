import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import type { ChangedFile, ReleaseChanges } from '$core/release-requests/changes.consumes';
import { client as githostClient } from '../../../api/githost/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import { DATABASE_CHANGES } from '../../../../testing/database-diagrams';
import { githostGoldenMasters } from '../../../../testing/golden-masters';
import { changedFile, releaseChanges } from '../../../../testing/release-changes';
import { releaseRequest } from '../../../../testing/release-request';
import { releaseUrl } from '../../../../testing/release-url';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import { ReleaseEntities } from './release-entities';

const FILES = 'a repository with files on main, asked for by its name';
const recordedFile = githostGoldenMasters.body<object>(FILES, 'getRepositoryFile');
const recordedTree = githostGoldenMasters.body<{ paths: string[] }>(FILES, 'getRepositoryTree');
const request = releaseRequest();
const listUrl = releaseUrl(request, '/changes');
const DOC = 'docs/database/projects.md';

/** The answers are the recorded ones, the list with these files and the file with real descriptions. */
describe('ReleaseEntities', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(githostClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
        { provide: ProjectReleaseRequests, useValue: { requests: () => [] } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const words = (node: Element | null | undefined) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  async function render(files: ChangedFile[], overrides: Partial<ReleaseChanges> = {}) {
    const fixture = TestBed.createComponent(ReleaseEntities);
    fixture.componentRef.setInput('request', request);
    fixture.componentRef.setInput('repository', { project: 'contract', name: 'contract-service' });
    fixture.componentRef.setInput('slug', 'contract');
    const settle = async () => {
      for (let round = 0; round < 4; round++) {
        TestBed.tick();
        await new Promise((resolve) => setTimeout(resolve));
      }
    };
    await settle();
    const list = releaseChanges(files, overrides);
    http.expectOne(listUrl).flush(list);
    await settle();
    /** The reads of files in flight, by `before path` or `after path`. */
    const asked = () =>
      new Map(
        http
          .match((call) => call.url.startsWith('/githost/') && call.url.includes('/file?'))
          .map((call) => {
            const query = new URL(call.request.url, 'http://githost').searchParams;
            expect(query.get('project')).toBe('contract');
            const side = query.get('rev') === list.base ? 'before' : 'after';
            return [`${side} ${query.get('path')}`, call] as const;
          }),
      );
    const tree = async (paths: string[]) => {
      http
        .expectOne((call) => call.url.includes(`/tree?project=contract&rev=${list.mergedSha}`))
        .flush({ ...recordedTree, paths });
      await settle();
    };
    return { element: fixture.nativeElement as HTMLElement, settle, asked, tree };
  }

  const holding = (content: string) => ({ ...recordedFile, binary: false, content });
  const said = (element: HTMLElement) => words(element.querySelector('[data-entities]'));

  it('lists the tables, what is gone first, each linked to its file, and the migrations', async () => {
    const { element, settle, asked } = await render([
      changedFile(DOC),
      changedFile('migrations/V0019__drop_the_leased_desks.sql', { changeType: 'ADDED' }),
    ]);
    const reads = asked();
    reads.get(`before ${DOC}`)!.flush(holding(DATABASE_CHANGES.projects.before));
    await settle();
    expect(element.querySelector('[data-entities]')).not.toBeNull();
    expect(element.querySelector('[data-table-change]')).toBeNull();
    reads.get(`after ${DOC}`)!.flush(holding(DATABASE_CHANGES.projects.after));
    await settle();

    expect(said(element)).toBe('1 table removed, 2 changed, 2 new; 14 columns removed.');
    const tables = [...element.querySelectorAll('[data-table-change]')];
    expect(tables.map((table) => words(table.querySelector('div')))).toEqual([
      `REMOVEDlegacy_placement${DOC}`,
      `CHANGEDfront_desk${DOC}`,
      `CHANGEDnamed_agent${DOC}`,
      `NEWimage${DOC}`,
      `NEWwork_need_outside${DOC}`,
    ]);
    expect(words(tables[2].querySelector('[data-column-change]'))).toBe(
      '− removed pending_prompt was text, may be empty',
    );
    expect(tables[0].querySelector('details')?.open).toBe(false);
    const links = [...element.querySelectorAll<HTMLAnchorElement>('[data-migrations] a')];
    const { searchParams } = new URL(links[0].href);
    expect(Object.fromEntries(searchParams)).toEqual({
      tab: 'changes',
      path: 'migrations/V0019__drop_the_leased_desks.sql',
    });
    const signs = [...element.querySelectorAll('[data-graph] [data-table]')].map((card) => [
      card.getAttribute('data-table'),
      words(card.querySelector('[data-sign]')),
    ]);
    expect(signs).toContainEqual(['legacy_placement', 'REMOVED']);
    expect(signs).toContainEqual(['project', '']);
  });

  it('reads a few files at a time, at most twelve, and names those left out', async () => {
    const { element, settle, asked } = await render(
      Array.from({ length: 14 }, (_, at) => changedFile(`docs/database/${at}.md`)),
    );
    let reads = 0;
    for (let calls = asked(); calls.size; calls = asked()) {
      expect(calls.size).toBeLessThanOrEqual(4);
      reads += calls.size;
      calls.forEach((call) => call.flush(holding(DATABASE_CHANGES.maintenance.before)));
      await settle();
    }
    expect(reads).toBe(24);
    expect(said(element)).toContain('not everything could be');
    expect(words(element.querySelector('[data-left-out]'))).toContain(
      'docs/database/13.md, too many descriptions changed to compare them all',
    );
  });

  it('says what could not be read and reads only that again', async () => {
    const { element, settle, asked } = await render([changedFile(DOC)]);
    const reads = asked();
    reads.get(`before ${DOC}`)!.flush(holding(DATABASE_CHANGES.projects.before));
    reads.get(`after ${DOC}`)!.flush(null, { status: 503, statusText: 'Unavailable' });
    await settle();
    expect(said(element)).toBe('The tables could not be compared.');
    expect(words(element.querySelector('[data-left-out]'))).toContain('now: it could not be read');
    const failures = [...element.querySelectorAll('ui-load-failure:not(.hidden)')];
    expect(failures).toHaveLength(1);
    failures[0].querySelector('button')!.click();
    await settle();
    const again = asked();
    expect([...again.keys()]).toEqual([`after ${DOC}`]);
    again.get(`after ${DOC}`)!.flush(holding(DATABASE_CHANGES.projects.after));
    await settle();
    expect(element.querySelectorAll('[data-table-change]')).toHaveLength(5);
    expect(element.querySelector('ui-load-failure:not(.hidden)')).toBeNull();
  });

  it('draws the text of a file as text, and says that a whole description is gone', async () => {
    const { element, settle, asked } = await render([
      changedFile(DOC, { changeType: 'DELETED', newSha: null }),
    ]);
    const text = ['```mermaid', 't {', '<b>x</b> <i>y</i>', '<img> <img>', '}', '}', '```'];
    asked()
      .get(`before ${DOC}`)!
      .flush(holding(text.join('\n')));
    await settle();
    expect(words(element.querySelector('[data-gone]'))).toContain('may still have them');
    expect(element.querySelector('ul li b, ul li img')).toBeNull();
    expect(element.textContent).toContain('<i>y</i>');
  });

  it.each([
    ['describes none', ['README.md'], [], 'describes no database'],
    ['has one that stayed', [DOC], [], 'No table changed'],
    ['changed only migrations', [DOC], ['migrations/V2__x.sql'], 'the description is behind them'],
  ])('tells that the repository %s', async (_, paths, changed, text) => {
    const { element, tree } = await render(['README.md', ...changed].map((p) => changedFile(p)));
    await tree(paths);
    expect(said(element)).toContain(text);
    expect(element.querySelector('ui-load-failure:not(.hidden)')).toBeNull();
  });

  it('reads nothing of a request that is not folded, and says so', async () => {
    const { element } = await render([], { mergedSha: null });
    expect(said(element)).toContain('before the request is folded');
  });
});
