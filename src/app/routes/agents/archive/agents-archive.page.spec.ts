import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import { workspacesGoldenMaster } from '../../../../testing/golden-masters';
import {
  ARCHIVE_PAGE_SIZE,
  ARCHIVE_SEARCH_DEBOUNCE_MS,
  AgentsArchivePage,
} from './agents-archive.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const PROJECTS_URL = '/projects/api/projects';
const ARCHIVED_URL = `/workspaces/api/agents?state=ARCHIVED&limit=${ARCHIVE_PAGE_SIZE}&offset=0`;

describe('AgentsArchivePage', () => {
  let http: HttpTestingController;

  function create() {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(workspacesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.createComponent(AgentsArchivePage);
  }

  async function run(fixture: ReturnType<typeof create>) {
    for (let round = 0; round < 3; round++) {
      fixture.detectChanges();
      await settle();
    }
  }

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  it('lists archived agents newest-first with state, harness, branch count, and links', async () => {
    const fixture = create();
    await run(fixture);
    http
      .expectOne(PROJECTS_URL)
      .flush({ entries: [{ project: { slug: 'contract-qits', name: 'Contract Qits' } }] });
    http
      .expectOne(ARCHIVED_URL)
      .flush(workspacesGoldenMaster('a project with archived agents', 'listAgents'));
    await run(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const links = [...el.querySelectorAll<HTMLAnchorElement>('ul a')];
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute('href')).toBe('/agents/00000000-0000-4000-8000-0000000000a3');
    expect(links[0].textContent).toContain('Invoice totals are off by one cent');
    expect(links[0].textContent).toContain('removed');
    expect(links[0].textContent).toContain('claude');
    expect(links[0].textContent).toContain('1 branch');
    expect(links[1].getAttribute('href')).toBe('/agents/00000000-0000-4000-8000-0000000000a2');
    expect(links[1].textContent).toContain('obsolete');
    expect(
      [...el.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'Show more')
        ?.classList.contains('hidden'),
    ).toBe(true);
  });

  it('filters by project, kind, harness, and debounced search query, resetting offset', async () => {
    const fixture = create();
    await run(fixture);
    http.expectOne(PROJECTS_URL).flush({
      entries: [
        { project: { slug: 'qits', name: 'Qits' } },
        { project: { slug: 'nodes', name: 'Nodes' } },
      ],
    });
    http.expectOne(ARCHIVED_URL).flush({ agents: [], hasMore: false });
    await run(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const projectSelect = el.querySelector<HTMLSelectElement>('select[aria-label="Project"]')!;
    projectSelect.value = 'qits';
    projectSelect.dispatchEvent(new Event('change'));
    await run(fixture);
    http
      .expectOne(
        `/workspaces/api/agents?state=ARCHIVED&limit=${ARCHIVE_PAGE_SIZE}&offset=0&projectId=qits`,
      )
      .flush({ agents: [], hasMore: false });

    const kindSelect = el.querySelector<HTMLSelectElement>('select[aria-label="Kind"]')!;
    kindSelect.value = 'WORKER';
    kindSelect.dispatchEvent(new Event('change'));
    await run(fixture);
    http
      .expectOne(
        `/workspaces/api/agents?state=ARCHIVED&limit=${ARCHIVE_PAGE_SIZE}&offset=0&projectId=qits&kind=WORKER`,
      )
      .flush({ agents: [], hasMore: false });

    const harnessSelect = el.querySelector<HTMLSelectElement>('select[aria-label="Harness"]')!;
    harnessSelect.value = 'AGY';
    harnessSelect.dispatchEvent(new Event('change'));
    await run(fixture);
    http
      .expectOne(
        `/workspaces/api/agents?state=ARCHIVED&limit=${ARCHIVE_PAGE_SIZE}&offset=0&projectId=qits&kind=WORKER&harness=AGY`,
      )
      .flush({ agents: [], hasMore: false });

    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'invoice';
    search.dispatchEvent(new Event('input'));
    await new Promise((resolve) => setTimeout(resolve, ARCHIVE_SEARCH_DEBOUNCE_MS + 50));
    await run(fixture);
    http
      .expectOne(
        `/workspaces/api/agents?state=ARCHIVED&limit=${ARCHIVE_PAGE_SIZE}&offset=0&projectId=qits&kind=WORKER&harness=AGY&q=invoice`,
      )
      .flush({ agents: [], hasMore: false });
    await run(fixture);
    expect(el.textContent).toContain('No archived agents match these filters.');
  });

  it('paginates with Show more when hasMore is true and appends rows', async () => {
    const fixture = create();
    await run(fixture);
    http.expectOne(PROJECTS_URL).flush({ entries: [] });
    http.expectOne(ARCHIVED_URL).flush({
      agents: [
        {
          agentId: '00000000-0000-4000-8000-0000000000b1',
          entityId: 'qits-1',
          entityTitle: 'First archived',
          state: 'REMOVED',
          harness: 'CLAUDE',
          branches: [],
          createdAt: '2026-01-02T00:00:00Z',
          removedAt: '2026-01-02T01:00:00Z',
        },
      ],
      hasMore: true,
    });
    await run(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const more = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Show more'),
    );
    expect(more).toBeDefined();
    more!.click();
    await run(fixture);

    http
      .expectOne(`/workspaces/api/agents?state=ARCHIVED&limit=${ARCHIVE_PAGE_SIZE}&offset=1`)
      .flush({
        agents: [
          {
            agentId: '00000000-0000-4000-8000-0000000000b2',
            entityId: 'qits-2',
            entityTitle: 'Second archived',
            state: 'OBSOLETE',
            harness: 'AGY',
            branches: [],
            createdAt: '2026-01-01T00:00:00Z',
            obsoleteAt: '2026-01-01T01:00:00Z',
          },
        ],
        hasMore: false,
      });
    await run(fixture);

    const links = [...el.querySelectorAll<HTMLAnchorElement>('ul a')];
    expect(links).toHaveLength(2);
    expect(links[0].textContent).toContain('First archived');
    expect(links[1].textContent).toContain('Second archived');
    expect(
      [...el.querySelectorAll('button')]
        .find((b) => b.textContent?.includes('Show more'))
        ?.classList.contains('hidden'),
    ).toBe(true);
  });
});
