import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { Component, DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, Subject } from 'rxjs';
import { client as projectsClient } from '../../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../../api/projects/client/client.gen';
import { client as workspacesClient } from '../../../../api/workspaces/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { IN_PROGRESS_VIEW_KEY, InProgressViewStore } from '$core/work/in-progress-view';
import { SelectedWork, WORK_REFRESH_DEBOUNCE_MS } from '$core/work/selected-work';
import type { WorkEntry } from '$core/work/work.consumes';
import { goldenMaster, workspacesGoldenMaster } from '../../../../../testing/golden-masters';
import { WorkLayout } from './work.layout';
import { expectNoProjectWorkRead, flushProjectWork } from '../../../../../testing/project-work';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

@Component({ selector: 'app-test-page', template: `<p>Page content</p>` })
class TestPage {}

/** An `EntityTransitioned` payload moving one entity of `projectId`, as qits-projects sends it. */
const transitioned = (projectId: string) =>
  JSON.stringify({
    entities: [{ entityId: 'e-1', projectId, status: 'REFINED', statusBefore: 'REPORTED' }],
  });

/** The open workspaces' read (`WorkspacesStore.load()`), and the state it is answered from. */
const OPEN_WORKSPACES = '/workspaces/api/work/workspaces';
const BOUND = 'a project with workspaces bound to work items';

/**
 * The work section's tabs on qits-projects' golden masters: the project list, and "a project with
 * work in every status" (one epic and one ticket per status) or "a project with no work". The open
 * workspaces come from qits-workspaces' "a project with workspaces bound to work items".
 */
describe('WorkLayout', () => {
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;
  const list = goldenMaster('a project exists', 'listProjects');
  const project = list.entries[0].project;

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'projects/:slug/work',
            component: WorkLayout,
            children: [
              'refinement',
              'schedule',
              'in-progress',
              'acceptance',
              'archive',
              'orphaned',
              'workers',
            ].map((path) => ({
              path,
              component: TestPage,
            })),
          },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(workspacesClient),
        {
          provide: DomainEvents,
          // By name, as the service subscribes: each store hears only the names it asks for.
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name ?? ''))),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  /** The section at `tab`, with the project list answered and the work requested. */
  async function shown(
    tab: string,
    orphans: Parameters<TestRequest['flush']> = [{ entities: [] }],
  ) {
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(`/projects/${project.slug}/work/${tab}`);
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await navigated;
    http.expectOne(OPEN_WORKSPACES).flush(workspacesGoldenMaster(BOUND, 'listOpenWorkspaces'));
    TestBed.tick();
    await settle();
    TestBed.tick();
    await settle();
    http.expectOne(`/projects/api/projects/${project.slug}/work/orphaned`).flush(...orphans);
    const element = harness.routeNativeElement as HTMLElement;
    const links = () => [...element.querySelectorAll<HTMLAnchorElement>('nav[aria-label=Work] a')];
    const counts = () =>
      links().map((a) => {
        const count = a.querySelector('span')!;
        return count.classList.contains('hidden') ? undefined : Number(count.textContent);
      });
    const answered = async (state: string) => {
      // A resource starts its read (again) from an effect: let it run.
      TestBed.tick();
      await settle();
      flushProjectWork(http, project.slug, goldenMaster(state, 'listProjectWork'));
      await settle();
      await harness.fixture.whenStable();
    };
    return { harness, links, counts, answered };
  }

  it('links the five phases in workflow order, then Orphaned and Workers, no Campaigns or Milestones, and marks the current one', async () => {
    const { links, answered } = await shown('acceptance');
    await answered('a project with no work');
    expect(links().map((a) => [a.firstChild?.textContent?.trim(), a.getAttribute('href')])).toEqual(
      [
        ['Refinement', `/projects/${project.slug}/work/refinement`],
        ['Schedule', `/projects/${project.slug}/work/schedule`],
        ['In Progress', `/projects/${project.slug}/work/in-progress`],
        ['Acceptance', `/projects/${project.slug}/work/acceptance`],
        ['Archive', `/projects/${project.slug}/work/archive`],
        ['Orphaned', `/projects/${project.slug}/work/orphaned`],
        ['Workers', `/projects/${project.slug}/work/workers`],
      ],
    );
    expect(links().map((a) => a.getAttribute('aria-current'))).toEqual([
      null,
      null,
      null,
      'page',
      null,
      null,
      null,
    ]);
  });

  it('draws no holder filter on Workers, which is the same for every project (qits-5552)', async () => {
    const { harness, answered } = await shown('in-progress');
    await answered('a project with work in every status');
    const filter = harness.routeNativeElement!.querySelector('[data-assigned-to]')!;
    expect(filter.classList.contains('hidden')).toBe(false);
    await harness.navigateByUrl(`/projects/${project.slug}/work/workers`);
    expect(filter.classList.contains('hidden')).toBe(true);
  });

  it('counts the epics and tickets on each page once the work is loaded', async () => {
    const { counts, answered } = await shown('in-progress');
    expect(counts()).toEqual(Array(7).fill(undefined));
    await answered('a project with work in every status');
    // Schedule: the REFINED and the READY_FOR_DEV epic and ticket, and the three started tickets,
    // which nobody holds (qits-5519). In Progress: an epic per board status (READY_FOR_DEV first),
    // and the started epic; not its feature. No
    // Archive count: the open reads hold no closed epic or ticket (qits-5108).
    expect(counts()).toEqual([2, 7, 5, 2, undefined, undefined, undefined]);
  });

  it('counts the Archive once a page reads the closed items too (qits-5108)', async () => {
    const { counts, answered } = await shown('in-progress');
    await answered('a project with work in every status');
    TestBed.inject(SelectedWork).wantClosed(TestBed.inject(DestroyRef));
    TestBed.tick();
    await settle();
    flushProjectWork(
      http,
      project.slug,
      goldenMaster('a project with work in every status', 'listProjectWork'),
    );
    await settle();
    TestBed.tick();
    await settle();
    expect(counts()).toEqual([2, 7, 5, 2, 4, undefined, undefined]);
  });

  describe('Assigned to (qits-5498)', () => {
    const STATE = 'a project with work in every status';
    const entities: WorkEntry[] = goldenMaster(STATE, 'listProjectWork').entities;
    const [epic, ticket] = ['EPIC', 'TICKET'].map(
      (archetype) =>
        entities.find((e) => e.archetype === archetype && e.status === 'REPORTED')!.qualifiedId!,
    );
    /** The recorded work, its REPORTED epic held by a user and its REPORTED ticket by an agent. */
    const held = {
      entities: entities.map((e): WorkEntry => {
        if (e.qualifiedId === epic)
          return { ...e, assignee: 'dana.weber', assigneeType: 'USER', assigneeId: 'u-1' };
        if (e.qualifiedId === ticket)
          return { ...e, assignee: 'red-fox', assigneeType: 'AGENT', assigneeId: 'a-1' };
        return e;
      }),
    };
    const answer = async (harness: RouterTestingHarness, body: typeof held) => {
      TestBed.tick();
      await settle();
      flushProjectWork(http, project.slug, body);
      await settle();
      await harness.fixture.whenStable();
    };
    const parts = (harness: RouterTestingHarness) => {
      const bar = harness.routeNativeElement!.querySelector<HTMLElement>('[data-assigned-to]')!;
      const buttons = () => [...bar.querySelectorAll<HTMLButtonElement>('button')];
      const labels = () => buttons().map((one) => one.textContent?.trim());
      const pressed = () =>
        buttons().flatMap((one) =>
          one.getAttribute('aria-pressed') === 'true' ? [one.textContent?.trim()] : [],
        );
      const click = async (label: string) => {
        buttons()
          .find((one) => one.textContent?.trim() === label)!
          .click();
        await harness.fixture.whenStable();
      };
      const allShows = () => !buttons()[0].classList.contains('invisible');
      const hidden = () => bar.classList.contains('hidden');
      return { bar, labels, pressed, click, allShows, hidden };
    };

    it('offers every holder, marks the gone one, and counts what the choice keeps', async () => {
      const { harness, counts } = await shown('refinement', [
        { entities: [{ qualifiedId: ticket }] },
      ]);
      await answer(harness, held);
      const { labels, pressed, click, allShows, hidden } = parts(harness);
      // Nobody else holds what the tab shows, and none of it is unassigned.
      expect(labels()).toEqual(['All', 'dana.weber', 'red-fox (Orphan)']);
      expect(pressed()).toEqual([]);
      expect(counts()).toEqual([2, 7, 5, 2, undefined, undefined, undefined]);
      await click('red-fox (Orphan)');
      expect(counts()).toEqual([1, 0, 0, 0, undefined, undefined, undefined]);
      expect(allShows()).toBe(false);
      await click('dana.weber');
      expect(pressed()).toEqual(['dana.weber', 'red-fox (Orphan)']);
      expect(counts()).toEqual([2, 0, 0, 0, undefined, undefined, undefined]);
      expect(allShows()).toBe(true);
      await click('dana.weber');
      // The choice stays on another tab, behind those who hold what that one shows.
      await harness.navigateByUrl(`/projects/${project.slug}/work/acceptance`);
      expect(labels()).toEqual(['All', 'Unassigned', 'red-fox (Orphan)']);
      expect(pressed()).toEqual(['red-fox (Orphan)']);
      await click('red-fox (Orphan)');
      await click('Unassigned');
      expect(counts()).toEqual([0, 7, 5, 2, undefined, undefined, undefined]);
      expect(hidden()).toBe(false);
      // Orphaned has none, and shows the others' counts unfiltered.
      await harness.navigateByUrl(`/projects/${project.slug}/work/orphaned`);
      expect(hidden()).toBe(true);
      expect(counts()).toEqual([2, 7, 5, 2, undefined, undefined, undefined]);
    });

    it('keeps each count of the row as wide as it is unfiltered', async () => {
      const { harness, counts } = await shown('refinement');
      const reported = held.entities.find((e) => e.qualifiedId === ticket)!;
      await answer(harness, {
        entities: [
          ...held.entities,
          ...Array.from({ length: 10 }, (_, i): WorkEntry => ({
            ...reported,
            qualifiedId: `more-${i}`,
          })),
        ],
      });
      const width = () =>
        harness.routeNativeElement!.querySelector<HTMLElement>('nav[aria-label=Work] li a span')!
          .style.minWidth;
      expect(counts()[0]).toBe(12);
      const unfiltered = width();
      expect(unfiltered).toContain('2ch');
      await parts(harness).click('dana.weber');
      expect(counts()[0]).toBe(1);
      expect(width()).toBe(unfiltered);
    });

    it('turns every button off with All', async () => {
      const { harness, counts } = await shown('refinement');
      await answer(harness, held);
      const { pressed, click, allShows } = parts(harness);
      await click('red-fox');
      await click('dana.weber');
      await click('All');
      expect(pressed()).toEqual([]);
      expect(allShows()).toBe(false);
      expect(document.activeElement?.textContent?.trim()).toBe('dana.weber');
      expect(counts()).toEqual([2, 7, 5, 2, undefined, undefined, undefined]);
    });

    /** The same two holders, of the closed epic and ticket. */
    const closed = {
      entities: entities.map((e): WorkEntry => {
        if (e.status !== 'DONE') return e;
        if (e.archetype === 'EPIC')
          return { ...e, assignee: 'dana.weber', assigneeType: 'USER', assigneeId: 'u-1' };
        return e.archetype === 'TICKET'
          ? { ...e, assignee: 'red-fox', assigneeType: 'AGENT', assigneeId: 'a-1' }
          : e;
      }),
    };
    /** The Archive tab, the closed work read as its page wants it. */
    const archive = async (body = closed) => {
      const { harness } = await shown('archive');
      TestBed.inject(SelectedWork).wantClosed(TestBed.inject(DestroyRef));
      await answer(harness, body);
      return harness;
    };

    it('finds the holders of the Archive in a list, with a button for those chosen', async () => {
      const harness = await archive();
      const { bar, labels, pressed } = parts(harness);
      expect(labels()).toEqual(['All']);
      const field = bar.querySelector('input')!;
      const type = async (text: string) => {
        field.value = text;
        field.dispatchEvent(new Event('input'));
        await harness.fixture.whenStable();
      };
      const key = async (name: string) => {
        field.dispatchEvent(new KeyboardEvent('keydown', { key: name, cancelable: true }));
        await harness.fixture.whenStable();
      };
      const options = () =>
        [...bar.querySelectorAll('[role=option]')].map((one) => [
          one.querySelector('.truncate')!.textContent?.trim(),
          one.getAttribute('aria-selected'),
        ]);
      await type('FOX');
      expect(field.getAttribute('aria-expanded')).toBe('true');
      expect(options()).toEqual([['red-fox', 'false']]);
      await key('Enter');
      await type('');
      await key('ArrowDown');
      await key('ArrowDown');
      expect(field.getAttribute('aria-activedescendant')).toBe('assignee-toggles-1');
      await key('Enter');
      expect(options()).toEqual([
        ['Unassigned', 'false'],
        ['dana.weber', 'true'],
        ['red-fox', 'true'],
      ]);
      // In the order chosen.
      expect(pressed()).toEqual(['red-fox', 'dana.weber']);
      await type('nobody of that name');
      expect(bar.textContent).toContain('No assignee matches.');
      await key('Escape');
      expect(field.getAttribute('aria-expanded')).toBe('false');
    });

    it('keeps the button of a holder turned off until the tab changes', async () => {
      const harness = await archive();
      const { bar, labels, click, pressed } = parts(harness);
      const options = [...bar.querySelectorAll<HTMLElement>('[role=option]')];
      for (const option of options.slice(1)) option.click();
      await harness.fixture.whenStable();
      expect(pressed()).toEqual(['dana.weber', 'red-fox']);
      await click('dana.weber');
      expect(labels()).toEqual(['All', 'dana.weber', 'red-fox']);
      expect(pressed()).toEqual(['red-fox']);
      await click('dana.weber');
      expect(pressed()).toEqual(['dana.weber', 'red-fox']);
      await click('dana.weber');
      await harness.navigateByUrl(`/projects/${project.slug}/work/acceptance`);
      await harness.navigateByUrl(`/projects/${project.slug}/work/archive`);
      expect(labels()).toEqual(['All', 'red-fox']);
    });

    it('lists at most 50 holders, and says how many more there are', async () => {
      const harness = await archive({
        entities: [
          ...closed.entities,
          ...Array.from({ length: 60 }, (_, i): WorkEntry => ({
            ...closed.entities.find((e) => e.assignee === 'red-fox')!,
            qualifiedId: `many-${i}`,
            assignee: `agent-${i}`,
            assigneeId: `b-${i}`,
          })),
        ],
      });
      const { bar } = parts(harness);
      expect(bar.querySelectorAll('[role=option]')).toHaveLength(50);
      expect(bar.textContent).toContain('13 more. Type to find them.');
    });

    it('marks nobody and says so when it is not known who is gone', async () => {
      const { harness } = await shown('refinement', [
        { message: 'qits-idp does not answer' },
        { status: 503, statusText: 'Service Unavailable' },
      ]);
      await answer(harness, held);
      const { labels } = parts(harness);
      expect(labels()).toEqual(['All', 'dana.weber', 'red-fox']);
      const note = [...harness.routeNativeElement!.querySelectorAll('p')].find((span) =>
        span.textContent?.includes('not known now which holders are gone'),
      )!;
      expect(note.classList.contains('hidden')).toBe(false);
    });

    it('reads the work and who is gone again when a holder changes', async () => {
      const { harness } = await shown('refinement', [{ entities: [{ qualifiedId: ticket }] }]);
      await answer(harness, held);
      const { labels, click, pressed } = parts(harness);
      await click('red-fox (Orphan)');
      events.next({
        name: 'EntityAssigned',
        payload: JSON.stringify({ projectId: project.slug, projectSlug: project.slug }),
      } as DomainEvent);
      await new Promise((resolve) => setTimeout(resolve, WORK_REFRESH_DEBOUNCE_MS + 50));
      http
        .expectOne(`/projects/api/projects/${project.slug}/work/orphaned`)
        .flush({ entities: [] });
      await answer(harness, {
        entities: held.entities.map((e): WorkEntry =>
          e.qualifiedId === ticket
            ? { ...e, assignee: 'dana.weber', assigneeType: 'USER', assigneeId: 'u-1' }
            : e,
        ),
      });
      // The chosen one stays offered, though it holds nothing now, and is not called gone.
      expect(labels()).toEqual(['All', 'dana.weber', 'red-fox']);
      expect(pressed()).toEqual(['red-fox']);
    });
  });

  // qits-2051: the In Progress page's view setting, beside (not inside) its tab's link.
  it('shows the view settings’ gear on the In Progress tab only while it is open', async () => {
    const { harness, answered } = await shown('in-progress');
    await answered('a project with no work');
    const element = harness.routeNativeElement as HTMLElement;
    const gear = () =>
      element.querySelector<HTMLButtonElement>(
        'nav[aria-label=Work] button[aria-label="In Progress view settings"]',
      );
    /** Whether the gear shows: hidden by class (on its wrapper), so a server render hydrates. */
    const shownGear = (button = gear()!) =>
      !button.closest('ui-dropdown')!.parentElement!.classList.contains('hidden');
    const tab = gear()!.closest('li')!;
    expect(tab.querySelector('a')!.firstChild?.textContent?.trim()).toBe('In Progress');
    expect(gear()!.closest('a')).toBeNull();
    expect(shownGear()).toBe(true);
    // One gear in the row, one in the phone bar beside the page's name (each shown at its width).
    const gears = [
      ...element.querySelectorAll<HTMLButtonElement>(
        'button[aria-label="In Progress view settings"]',
      ),
    ];
    expect(gears).toHaveLength(2);
    const barGear = gears.find((button) => !button.closest('nav'))!;
    expect(
      barGear
        .closest('ui-dropdown')!
        .parentElement!.previousElementSibling?.firstChild?.textContent?.trim(),
    ).toBe('In Progress');
    expect(shownGear(barGear)).toBe(true);
    // Each its own radio group, or choosing in one would clear the other.
    expect(new Set(radioNames(element))).toHaveProperty('size', 2);
    // Choosing a view applies it at once and keeps it.
    gear()!.click();
    harness.fixture.detectChanges();
    const radios = [...tab.querySelectorAll<HTMLInputElement>('input[type=radio]')];
    expect(
      radios.map((radio) => [radio.parentElement?.textContent?.trim(), radio.checked]),
    ).toEqual([
      ['Epic boards', true],
      ['Inline', false],
    ]);
    radios[1].click();
    harness.fixture.detectChanges();
    expect(TestBed.inject(InProgressViewStore).view()).toBe('inline');
    expect(localStorage.getItem(IN_PROGRESS_VIEW_KEY)).toBe('inline');
    // Another tab open: no gear.
    await harness.navigateByUrl(`/projects/${project.slug}/work/acceptance`);
    await settle();
    harness.fixture.detectChanges();
    expect(shownGear()).toBe(false);
    expect(shownGear(barGear)).toBe(false);
  });

  /** The names of the gears' radios, one per radio. */
  function radioNames(element: HTMLElement) {
    return [...element.querySelectorAll<HTMLInputElement>('input[type=radio]')].map(
      (radio) => radio.name,
    );
  }

  /** The phone bar's burger, its panel's links and the page's name beside it. */
  function phoneBar(element: HTMLElement) {
    const burger = element.querySelector<HTMLButtonElement>('button[aria-label="Work views"]')!;
    const panel = () =>
      element.querySelector<HTMLElement>(`#${burger.getAttribute('aria-controls')}`)!;
    const links = () => [...panel().querySelectorAll<HTMLAnchorElement>('a')];
    const name = () => burger.closest('ui-dropdown')!.nextElementSibling!;
    return { burger, panel, links, name };
  }

  // qits-2077: below md the tabs are a burger's list and the open page's name.
  it('lists the same pages in the phone bar’s menu, each with its count, and marks the current one', async () => {
    const { harness, answered } = await shown('schedule');
    const { burger, links, name } = phoneBar(harness.routeNativeElement as HTMLElement);
    expect(burger.closest('nav')).toBeNull();
    expect(name().firstChild?.textContent?.trim()).toBe('Schedule');
    expect(name().querySelector('span')!.classList.contains('hidden')).toBe(true);
    await answered('a project with work in every status');
    expect(
      links().map((a) => [
        a.firstChild?.textContent?.trim(),
        a.getAttribute('href'),
        a.querySelector('span')!.textContent,
        a.getAttribute('aria-current'),
      ]),
    ).toEqual([
      ['Refinement', `/projects/${project.slug}/work/refinement`, '2', null],
      ['Schedule', `/projects/${project.slug}/work/schedule`, '7', 'page'],
      ['In Progress', `/projects/${project.slug}/work/in-progress`, '5', null],
      ['Acceptance', `/projects/${project.slug}/work/acceptance`, '2', null],
      ['Archive', `/projects/${project.slug}/work/archive`, '', null],
      ['Orphaned', `/projects/${project.slug}/work/orphaned`, '', null],
      ['Workers', `/projects/${project.slug}/work/workers`, '', null],
    ]);
    expect(links().every((a) => a.hasAttribute('data-qits-outcome'))).toBe(true);
    expect(name().textContent?.replace(/\s+/g, ' ').trim()).toBe('Schedule 7');
    expect(name().querySelector('span')!.classList.contains('hidden')).toBe(false);
    // The phone bar's gear shows on In Progress only.
    const barGear = name().nextElementSibling!;
    expect(barGear.querySelector('button')!.getAttribute('aria-label')).toBe(
      'In Progress view settings',
    );
    expect(barGear.classList.contains('hidden')).toBe(true);
  });

  it('closes the phone bar’s menu as one of its links opens its page', async () => {
    const { harness, answered } = await shown('refinement');
    await answered('a project with no work');
    const { burger, panel, links, name } = phoneBar(harness.routeNativeElement as HTMLElement);
    burger.click();
    harness.fixture.detectChanges();
    expect(burger.getAttribute('aria-expanded')).toBe('true');
    expect(panel().classList.contains('hidden')).toBe(false);
    links()[3].click();
    await settle();
    await harness.fixture.whenStable();
    expect(burger.getAttribute('aria-expanded')).toBe('false');
    expect(panel().classList.contains('hidden')).toBe(true);
    expect(TestBed.inject(Router).url).toBe(`/projects/${project.slug}/work/acceptance`);
    expect(name().textContent?.replace(/\s+/g, ' ').trim()).toBe('Acceptance 0');
    expect(links()[3].getAttribute('aria-current')).toBe('page');
  });

  it('asks for the work once while moving between the pages', async () => {
    const { harness, links, answered } = await shown('refinement');
    await answered('a project with work in every status');
    await harness.navigateByUrl(`/projects/${project.slug}/work/archive`);
    await settle();
    expectNoProjectWorkRead(http, project.slug);
    http.expectNone(OPEN_WORKSPACES);
    expect(links()[4].getAttribute('aria-current')).toBe('page');
  });

  it('fetches nothing after a transition in another project', async () => {
    const { answered, counts } = await shown('in-progress');
    await answered('a project with work in every status');
    vi.useFakeTimers();
    events.next({ id: '1', name: 'EntityTransitioned', payload: transitioned('another-project') });
    events.next({ id: '2', name: 'EntityTransitioned', payload: '{}' });
    vi.advanceTimersByTime(WORK_REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    await settle();
    expectNoProjectWorkRead(http, project.slug);
    expect(counts()).toEqual([2, 7, 5, 2, undefined, undefined, undefined]);
    // The open workspaces are `WorkspacesStore.follow`'s, narrowed (or not) on their own.
    for (const read of http.match(OPEN_WORKSPACES)) {
      read.flush(workspacesGoldenMaster(BOUND, 'listOpenWorkspaces'));
    }
  });

  it('fetches the work again after a transition, and the counts follow', async () => {
    const { counts, answered } = await shown('in-progress');
    await answered('a project with work in every status');
    vi.useFakeTimers();
    events.next({ id: '1', name: 'EntityTransitioned', payload: transitioned(project.slug) });
    vi.advanceTimersByTime(WORK_REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    await settle();
    // Who is gone may have changed too (`AssigneeFilter`, qits-5498).
    TestBed.tick();
    await settle();
    http.expectOne(`/projects/api/projects/${project.slug}/work/orphaned`).flush({ entities: [] });
    await answered('a project with no work');
    expect(counts()).toEqual([0, 0, 0, 0, undefined, undefined, undefined]);
    // The open workspaces follow qits-workspaces' agent events, not a work item's move (qits-1270).
    http.expectNone(OPEN_WORKSPACES);
  });
});
