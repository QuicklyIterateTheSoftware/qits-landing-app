import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { goldenMaster } from '../../../../testing/golden-masters';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { WorkSchedulePage } from './work-schedule.page';
import { flushProjectWork } from '../../../../testing/project-work';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const WORK = 'a project with work in every status';

/**
 * The Schedule tab on qits-projects' golden masters: the project list, and "a project with work in
 * every status" (one epic and one ticket per status) for its work. Each listed item's criteria
 * read is answered with a recorded item that has criteria: an epic's with "an epic in detail", a
 * ticket's with "an improvement ticket in detail" (no state records the listed items' own reads).
 */
describe('WorkSchedulePage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'work/schedule', component: WorkSchedulePage }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideTestPlatformOrigins(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The page with `state`'s work (optionally transformed) and every criteria read answered. */
  async function shown(
    state = WORK,
    transform: (entities: Record<string, unknown>[]) => Record<string, unknown>[] = (e) => e,
    criteriaFor: (entry: Record<string, unknown>) => Record<string, unknown> = (entry) =>
      goldenMaster(
        entry['archetype'] === 'EPIC' ? 'an epic in detail' : 'an improvement ticket in detail',
        'getWork',
      ),
  ) {
    const list = goldenMaster('a project exists', 'listProjects');
    const project = list.entries[0].project;
    const raw = goldenMaster(state, 'listProjectWork');
    const work = { ...raw, entities: transform(raw.entities) };
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/work/schedule?project=${project.slug}`);
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await navigated;
    TestBed.tick();
    await settle();
    TestBed.tick();
    await settle();
    flushProjectWork(http, project.slug, work);
    await settle();
    TestBed.tick();
    await settle();
    for (const read of http.match((r) => /^\/projects\/api\/work\/[^/]+$/.test(r.url))) {
      const ref = read.request.url.split('/').pop();
      const entry = work.entities.find((e: { qualifiedId: string }) => e.qualifiedId === ref);
      read.flush(criteriaFor(entry));
    }
    await settle();
    await harness.fixture.whenStable();
    const element = harness.routeNativeElement as HTMLElement;
    const section = (id: string) =>
      element.querySelector<HTMLElement>(`section[aria-labelledby=${id}]`)!;
    /** Each listed item of a section, as its title. */
    const titles = (id: string) =>
      [...section(id).querySelectorAll('li > a[data-qits-field=title]')].map((a) =>
        a.textContent?.trim(),
      );
    const byTitle = (title: string) =>
      [...element.querySelectorAll<HTMLElement>('section li')].find((li) =>
        li.textContent?.includes(title),
      )!;
    const scheduleButton = () =>
      [...section('schedule-to-schedule').querySelectorAll('button')].find((b) =>
        b.textContent?.trim().startsWith('Schedule'),
      )!;
    const settled = async () => {
      await settle();
      await harness.fixture.whenStable();
    };
    return { work, element, section, titles, byTitle, scheduleButton, settled };
  }

  /** The qualified id the `/work` doors address the item titled `title` by. */
  const refOf = (work: { entities: { title: string; qualifiedId: string }[] }, title: string) =>
    work.entities.find((e) => e.title === title)!.qualifiedId;

  it('lists REFINED work to schedule and READY_FOR_DEV work as scheduled, each with its criteria', async () => {
    const { titles, byTitle, scheduleButton } = await shown();
    expect(titles('schedule-to-schedule')).toEqual(['Refined epic', 'Refined ticket']);
    expect(titles('schedule-scheduled')).toEqual(['Ready for dev epic', 'Ready for dev ticket']);
    expect(byTitle('Refined epic').textContent).toContain('It does what it says.');
    expect(byTitle('Ready for dev ticket').textContent).toContain('It does what it says.');
    // Started epics and tickets nobody holds wait here too, each with its status (qits-5519, qits-6079).
    expect(titles('schedule-unheld')).toEqual([
      'Implementing epic',
      'Implementing ticket',
      'Implemented epic',
      'Implemented ticket',
      'Verifying epic',
      'Verifying ticket',
      'Started epic',
    ]);
    expect(
      byTitle('Verifying ticket').querySelector('[data-schedule-status]')?.textContent,
    ).toContain('verifying');
    expect(
      byTitle('Implementing epic').querySelector('[data-schedule-status]')?.textContent,
    ).toContain('implementing');
    // Nothing ticked yet: nothing to send.
    expect(scheduleButton().disabled).toBe(true);
    // A feature or a task is never listed on its own: the started epic's pieces are not here.
    expect(byTitle('Started feature')).toBeUndefined();
  });

  it('excludes assigned REFINED, READY_FOR_DEV, and started epics and tickets from all Schedule lists (qits-6079)', async () => {
    const heldTitles = new Set([
      'Refined epic',
      'Ready for dev ticket',
      'Implementing epic',
      'Implementing ticket',
    ]);
    const { titles } = await shown(WORK, (entities) =>
      entities.map((e) => (heldTitles.has(String(e['title'])) ? { ...e, assignee: 'dana' } : e)),
    );
    expect(titles('schedule-to-schedule')).toEqual(['Refined ticket']);
    expect(titles('schedule-scheduled')).toEqual(['Ready for dev epic']);
    expect(titles('schedule-unheld')).toEqual([
      'Implemented epic',
      'Implemented ticket',
      'Verifying epic',
      'Verifying ticket',
      'Started epic',
    ]);
  });

  it('schedules the ticked items, each on its own, and shows a refusal verbatim', async () => {
    const { work, element, titles, byTitle, scheduleButton, settled } = await shown();
    for (const title of ['Refined epic', 'Refined ticket']) {
      byTitle(title).querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    }
    await settled();
    expect(scheduleButton().disabled).toBe(false);
    expect(scheduleButton().textContent?.trim()).toBe('Schedule 2');
    scheduleButton().click();
    await settle();
    const epic = http.expectOne(`/projects/api/work/${refOf(work, 'Refined epic')}/status`);
    const ticket = http.expectOne(`/projects/api/work/${refOf(work, 'Refined ticket')}/status`);
    expect([epic.request.body, ticket.request.body]).toEqual([
      { target: 'READY_FOR_DEV' },
      { target: 'READY_FOR_DEV' },
    ]);
    // A quality gate's refusal, in the service's words (an error answer is a status only to the
    // pact, so its body is written out).
    const refusal =
      'Epic e cannot move to READY_FOR_DEV: PERSON_APPROVAL: scheduling (REFINED → READY_FOR_DEV) ' +
      'needs a person; agent x is a machine credential';
    epic.flush({ message: refusal }, { status: 409, statusText: 'Conflict' });
    ticket.flush(goldenMaster('a refined ticket', 'setWorkStatus'));
    await settled();
    expect(titles('schedule-to-schedule')).toEqual(['Refined epic']);
    // In the board's order, by number: the ticket was made before the scheduled epic.
    expect(titles('schedule-scheduled')).toEqual([
      'Refined ticket',
      'Ready for dev epic',
      'Ready for dev ticket',
    ]);
    const alert = byTitle('Refined epic').querySelector('[role=alert]')!;
    expect(alert.classList.contains('hidden')).toBe(false);
    expect(alert.textContent?.trim()).toBe(refusal);
    // The refused item stays ticked, so a second press sends it again.
    expect(byTitle('Refined epic').querySelector<HTMLInputElement>('input')!.checked).toBe(true);
    expect(scheduleButton().textContent?.trim()).toBe('Schedule 1');
    expect(element.querySelectorAll('[role=alert]:not(.hidden)').length).toBe(1);
  });

  it('unschedules a scheduled item back to REFINED', async () => {
    const { work, titles, byTitle, settled } = await shown();
    const button = byTitle('Ready for dev ticket').querySelector('button')!;
    expect(button.getAttribute('aria-label')).toMatch(/^Unschedule contract-/);
    button.click();
    await settle();
    const request = http.expectOne(
      `/projects/api/work/${refOf(work, 'Ready for dev ticket')}/status`,
    );
    expect(request.request.body).toEqual({ target: 'REFINED' });
    // The recorded move of "a ready for dev ticket" (to IMPLEMENTING), with the status this move
    // answers instead: no state records the move back yet.
    const answer = goldenMaster('a ready for dev ticket', 'setWorkStatus');
    request.flush({ ...answer, status: 'REFINED' });
    await settled();
    expect(titles('schedule-scheduled')).toEqual(['Ready for dev epic']);
    expect(titles('schedule-to-schedule')).toEqual([
      'Refined epic',
      'Refined ticket',
      'Ready for dev ticket',
    ]);
  });

  it('shows <status> (blocked) for blocked items in Refined, Scheduled, and Started sections (qits-6175)', async () => {
    const blockedTitles = new Set([
      'Refined ticket',
      'Ready for dev ticket',
      'Implementing ticket',
    ]);
    const { byTitle } = await shown(WORK, (entities) =>
      entities.map((e) => (blockedTitles.has(String(e['title'])) ? { ...e, blocked: true } : e)),
    );
    expect(
      byTitle('Refined ticket').querySelector('[data-schedule-status]')?.textContent?.trim(),
    ).toBe('refined (blocked)');
    expect(byTitle('Refined epic').querySelector('[data-schedule-status]')).toBeNull();
    expect(
      byTitle('Ready for dev ticket').querySelector('[data-schedule-status]')?.textContent?.trim(),
    ).toBe('ready_for_dev (blocked)');
    expect(byTitle('Ready for dev epic').querySelector('[data-schedule-status]')).toBeNull();
    expect(
      byTitle('Implementing ticket').querySelector('[data-schedule-status]')?.textContent?.trim(),
    ).toBe('implementing (blocked)');
    expect(
      byTitle('Implementing epic').querySelector('[data-schedule-status]')?.textContent?.trim(),
    ).toBe('implementing');
  });

  it('says so when nothing waits', async () => {
    const { element, section } = await shown('a project with no work');
    expect(section('schedule-to-schedule').querySelector('ul')!.classList).toContain('hidden');
    expect(element.textContent).toContain('Nothing to schedule.');
    expect(element.textContent).toContain('Nothing scheduled.');
  });

  it('shows optional acceptance-criteria copy for BUG and MAINTENANCE tickets, and refusal copy for epics and IMPROVEMENT tickets (qits-6152)', async () => {
    const { byTitle } = await shown(
      WORK,
      (entities) => entities,
      (entry) => {
        if (entry['title'] === 'Refined ticket') {
          return {
            ...goldenMaster('a bug ticket in detail', 'getWork'),
            acceptanceCriteria: [],
          };
        }
        if (entry['title'] === 'Ready for dev ticket') {
          return {
            ...goldenMaster('a maintenance ticket in detail', 'getWork'),
            acceptanceCriteria: [],
          };
        }
        if (entry['title'] === 'Implementing ticket') {
          return {
            ...goldenMaster('an improvement ticket in detail', 'getWork'),
            acceptanceCriteria: [],
          };
        }
        if (entry['title'] === 'Refined epic') {
          return {
            ...goldenMaster('an epic in detail', 'getWork'),
            acceptanceCriteria: [],
          };
        }
        return goldenMaster(
          entry['archetype'] === 'EPIC' ? 'an epic in detail' : 'an improvement ticket in detail',
          'getWork',
        );
      },
    );
    expect(byTitle('Refined ticket').textContent).toContain(
      'None (optional for bug and maintenance tickets).',
    );
    expect(byTitle('Ready for dev ticket').textContent).toContain(
      'None (optional for bug and maintenance tickets).',
    );
    expect(byTitle('Implementing ticket').textContent).toContain(
      'None yet: scheduling is refused until it has some.',
    );
    expect(byTitle('Refined epic').textContent).toContain(
      'None yet: scheduling is refused until it has some.',
    );
  });

  it('keeps refiner-assigned REFINED items off Schedule (qits-6152)', async () => {
    const { titles } = await shown(WORK, (entities) =>
      entities.map((e) =>
        e['title'] === 'Refined epic' || e['title'] === 'Refined ticket'
          ? { ...e, assignee: 'refiner', assigneeType: null, assigneeId: null }
          : e,
      ),
    );
    expect(titles('schedule-to-schedule')).toEqual([]);
  });
});
