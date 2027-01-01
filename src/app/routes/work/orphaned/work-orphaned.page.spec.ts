import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, type Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, Subject } from 'rxjs';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import { goldenMaster } from '../../../../testing/golden-masters';
import { WorkOrphanedPage } from './work-orphaned.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const LIST = goldenMaster('a project exists', 'listProjects');
const PROJECT = LIST.entries[0].project;
const ORPHANED = `/projects/api/work/orphaned?project=${PROJECT.slug}`;
const RECORDED = goldenMaster('a project with orphaned work', 'listOrphanedWork');
const NONE = { entities: [] };
const NOT_KNOWN = 'qits-idp does not answer, so it is not known which work is orphaned. Try again.';

/** The Orphaned tab on the golden master "a project with orphaned work" (qits-5036). */
describe('WorkOrphanedPage', () => {
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;

  beforeEach(() => configure());

  function configure(...providers: Provider[]) {
    events = new Subject<DomainEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'work/orphaned', component: WorkOrphanedPage }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        {
          provide: DomainEvents,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name ?? ''))),
          },
        },
        ...providers,
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => http.verify());

  /** The page as it opens, before the project list is answered. */
  async function open() {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/work/orphaned?project=${PROJECT.slug}`);
    const element = harness.routeNativeElement as HTMLElement;
    const settled = async () => {
      TestBed.tick();
      await settle();
      TestBed.tick();
      await settle();
      harness.fixture.detectChanges();
    };
    await settled();
    const visible = (selector: string) =>
      [...element.querySelectorAll<HTMLElement>(selector)].filter((e) => !e.closest('.hidden'));
    return {
      settled,
      rows: () =>
        visible('li').map((li) =>
          [li.querySelector('a')!, ...li.querySelectorAll('dt, dd')].map((part) =>
            part.textContent?.replace(/\s+/g, ' ').trim(),
          ),
        ),
      links: () => visible('li a').map((a) => a.getAttribute('href')),
      alert: () => visible('ui-load-failure')[0]?.querySelector('span')?.textContent?.trim(),
      none: () => visible('p').some((p) => p.textContent?.includes('No orphaned work')),
      loading: () => visible('ui-spinner [aria-label=Loading]').length > 0,
      retry: () => visible('ui-load-failure button')[0].click(),
    };
  }

  /** The page with its read answered: a body, or the status and the body of a refusal. */
  async function shown(body: object | null, status = 200) {
    const page = await open();
    http.expectOne('/projects/api/projects').flush(LIST);
    await page.settled();
    await answer(page, body, status);
    return page;
  }

  async function answer(page: { settled: () => Promise<void> }, body: object | null, status = 200) {
    http.expectOne(ORPHANED).flush(body, { status, statusText: 'Answer' });
    await page.settled();
  }

  /** Sends `event` and lets its debounce pass. */
  async function hear(page: { settled: () => Promise<void> }, name: string, payload: object) {
    vi.useFakeTimers();
    events.next({ id: '1', name, payload: JSON.stringify(payload) });
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    await page.settled();
  }

  it('lists each item with its status, old holder, last change and since when the holder is gone', async () => {
    const page = await shown(RECORDED);
    const [seen, unseen] = RECORDED.entities;
    expect(seen.holderGoneSince).not.toBeNull();
    expect(unseen.holderGoneSince).toBeNull();
    const at = '1 Jan 2026, 00:00';
    const facts = (holder: string) => [
      'Status',
      'reported',
      'Old holder',
      holder,
      'Last change',
      at,
    ];
    expect(page.rows()).toEqual([
      [`${seen.qualifiedId} ${seen.title}`, ...facts('red-fox'), 'Gone since', at],
      [`${unseen.qualifiedId} ${unseen.title}`, ...facts('old-helper')],
    ]);
    expect(page.links()).toEqual([seen, unseen].map((item) => `/work/detail/${item.qualifiedId}`));
    expect(page.none()).toBe(false);
    expect(page.alert()).toBeUndefined();
  });

  it('renders <status> (blocked) when an orphaned item is blocked (qits-6175)', async () => {
    const blocked = {
      ...RECORDED,
      entities: RECORDED.entities.map((e: Record<string, unknown>, i: number) =>
        i === 0 ? { ...e, status: 'READY_FOR_DEV', blocked: true } : { ...e, blocked: false },
      ),
    };
    const page = await shown(blocked);
    expect(page.rows()[0]).toContain('ready for dev (blocked)');
    expect(page.rows()[1]).toContain('reported');
    expect(page.rows()[1]).not.toContain('reported (blocked)');
  });

  it('says that there is none only once an empty list was answered', async () => {
    const page = await open();
    expect([page.loading(), page.none()]).toEqual([true, false]);
    http.expectOne('/projects/api/projects').flush(LIST);
    await page.settled();
    expect([page.loading(), page.none()]).toEqual([true, false]);
    await answer(page, NONE);
    expect([page.loading(), page.none(), page.rows()]).toEqual([false, true, []]);
  });

  it('shows a 503’s message instead of an empty list, and Retry reads again', async () => {
    const page = await shown({ message: NOT_KNOWN }, 503);
    expect([page.alert(), page.none(), page.rows()]).toEqual([NOT_KNOWN, false, []]);
    page.retry();
    await page.settled();
    await answer(page, RECORDED);
    expect(page.alert()).toBeUndefined();
    expect(page.rows()).toHaveLength(2);
  });

  it('never says none after a later read that failed, and keeps the items it had', async () => {
    const page = await shown(NONE);
    await hear(page, 'UserDeleted', {});
    await answer(page, { message: NOT_KNOWN }, 503);
    expect([page.alert(), page.none()]).toEqual([NOT_KNOWN, false]);
    page.retry();
    await page.settled();
    await answer(page, RECORDED);
    await hear(page, 'UserDeleted', {});
    await answer(page, null, 500);
    expect(page.alert()).toBe('The orphaned work could not be read.');
    expect(page.rows()).toHaveLength(2);
  });

  it('says that the read failed when the project list does, and Retry reads that again', async () => {
    const page = await open();
    http
      .expectOne('/projects/api/projects')
      .flush(null, { status: 500, statusText: 'Server Error' });
    await page.settled();
    expect(page.alert()).toBe('The orphaned work could not be read.');
    page.retry();
    await page.settled();
    http.expectOne('/projects/api/projects').flush(LIST);
    await page.settled();
    await answer(page, NONE);
    expect(page.none()).toBe(true);
  });

  it('reads again after an event of the project, and once more after a read on its way', async () => {
    const page = await shown(RECORDED);
    await hear(page, 'EntityAssigned', { projectId: 'another-project' });
    http.expectNone(ORPHANED);
    await hear(page, 'EntityAssigned', { projectId: PROJECT.slug });
    // Another one while that read is open: it may have left too early to know.
    await hear(page, 'AgentRemoved', { agentId: 'a-1' });
    await answer(page, RECORDED);
    await answer(page, NONE);
    expect(page.none()).toBe(true);
  });

  it('reads nothing on the server', async () => {
    TestBed.resetTestingModule();
    configure({ provide: PLATFORM_ID, useValue: 'server' });
    const page = await open();
    expect([page.loading(), page.none(), page.alert()]).toEqual([true, false, undefined]);
  });
});
