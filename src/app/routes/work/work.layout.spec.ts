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
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { filter, NEVER, Subject } from 'rxjs';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { AssigneeFilter } from '$core/work/assignee-filter';
import { IN_PROGRESS_VIEW_KEY, InProgressViewStore } from '$core/work/in-progress-view';
import { SelectedWork, WORK_REFRESH_DEBOUNCE_MS } from '$core/work/selected-work';
import type { WorkEntry } from '$core/work/work.consumes';
import { ActiveAgents } from '$core/workspaces/active-agents';
import { goldenMaster, workspacesGoldenMaster } from '../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../testing/live-release';
import { WorkLayout } from './work.layout';
import { expectNoProjectWorkRead, flushProjectWork } from '../../../testing/project-work';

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
    const live = new FakeLiveStreams();
    live.exist = false;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'work',
            component: WorkLayout,
            children: [
              'ideas',
              'refinement',
              'schedule',
              'in-progress',
              'acceptance',
              'archive',
              'orphaned',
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
        live.provider,
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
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
    const navigated = harness.navigateByUrl(`/work/${tab}?project=${project.slug}`);
    await settle();
    http.expectOne('/projects/api/projects').flush(list);
    await navigated;
    http.expectOne(OPEN_WORKSPACES).flush(workspacesGoldenMaster(BOUND, 'listOpenWorkspaces'));
    TestBed.tick();
    await settle();
    TestBed.tick();
    await settle();
    http.expectOne(`/projects/api/work/orphaned?project=${project.slug}`).flush(...orphans);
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
      flushProjectWork(http, null, goldenMaster(state, 'listProjectWork'));
      await settle();
      await harness.fixture.whenStable();
    };
    return { harness, links, counts, answered };
  }

  /** The section at `address`, its own reads answered; the work's are left to the spec. */
  async function at(address: string, projects = list) {
    const harness = await RouterTestingHarness.create();
    const navigated = harness.navigateByUrl(address);
    await settle();
    http.expectOne('/projects/api/projects').flush(projects);
    await navigated;
    http.expectOne(OPEN_WORKSPACES).flush(workspacesGoldenMaster(BOUND, 'listOpenWorkspaces'));
    const turn = async () => {
      TestBed.tick();
      await settle();
      TestBed.tick();
      await settle();
      harness.fixture.detectChanges();
    };
    await turn();
    return { harness, element: harness.routeNativeElement as HTMLElement, turn };
  }
  /** Every open request but the ones above, as sent. */
  const sent = () => http.match(() => true).map((read) => read.request.urlWithParams);

  describe('of which projects (qits-5892)', () => {
    const two = goldenMaster('two projects exist', 'listProjects');
    const [a, b]: string[] = two.entries
      .map((entry: { project: { slug: string } }) => entry.project.slug)
      .sort();
    /** The queries of the four reads, `project` as sent. */
    const queries = (urls: readonly string[]) =>
      urls
        .filter((url) => url.startsWith('/projects/api/work?'))
        .map((url) => new URL(url, 'http://app').searchParams)
        .map((query) => [query.get('order'), query.getAll('project')]);

    it('reads all projects at once with none chosen, one request per list', async () => {
      await at('/work/acceptance', two);
      const urls = sent();
      expect(queries(urls)).toEqual(Array(4).fill(['tree', []]));
      expect(urls.filter((url) => url.startsWith('/projects/api/work/orphaned'))).toEqual([
        '/projects/api/work/orphaned',
      ]);
      expect(urls).toHaveLength(5);
    });

    it('reads all projects for work even with two chosen projects, while orphaned scopes to them', async () => {
      await at(`/work/acceptance?project=${b}&project=${a}`, two);
      const urls = sent();
      expect(queries(urls)).toEqual(Array(4).fill(['tree', []]));
      expect(urls.filter((url) => url.startsWith('/projects/api/work/orphaned'))).toEqual([
        `/projects/api/work/orphaned?project=${a}&project=${b}`,
      ]);
      expect(urls).toHaveLength(5);
    });

    it('keeps the choice from tab to tab, and reads nothing again', async () => {
      const { element, turn } = await at(`/work/acceptance?project=${a}&project=${b}`, two);
      flushProjectWork(http, null, goldenMaster('a project with no work', 'listProjectWork'));
      sent();
      await turn();
      const schedule = [...element.querySelectorAll<HTMLAnchorElement>('nav a')].find((link) =>
        link.textContent?.includes('Schedule'),
      )!;
      schedule.click();
      await turn();
      expect(TestBed.inject(Router).url).toBe(`/work/schedule?project=${a}&project=${b}`);
      expect(sent()).toEqual([]);
    });

    it('keeps tab counts unfiltered across desktop, mobile, and Archive when switching Project filter with zero extra work reads (qits-6172)', async () => {
      const { harness, element, turn } = await at('/work/in-progress', two);
      const entry = (
        qualifiedId: string,
        projectSlug: string,
        status: string,
        more: Partial<WorkEntry> = {},
      ): WorkEntry => ({
        qualifiedId,
        projectSlug,
        archetype: 'TICKET',
        title: qualifiedId,
        status,
        assignee: null,
        assigneeType: null,
        assigneeId: null,
        parentQualifiedId: null,
        priority: 0,
        ...more,
      });
      const allEntities: WorkEntry[] = [
        entry(`${a}-1`, a, 'REPORTED'),
        entry(`${a}-2`, a, 'IMPLEMENTING', {
          assignee: 'dana.weber',
          assigneeType: 'USER',
          assigneeId: 'u-1',
        }),
        entry(`${a}-3`, a, 'DONE'),
        entry(`${b}-1`, b, 'REPORTED'),
        entry(`${b}-2`, b, 'VERIFIED'),
        entry(`${b}-3`, b, 'DONE'),
      ];
      http.expectOne('/projects/api/work/orphaned').flush({ entities: [] });
      flushProjectWork(http, null, { entities: allEntities });
      TestBed.inject(SelectedWork).wantClosed(TestBed.inject(DestroyRef));
      await turn();
      flushProjectWork(http, null, { entities: allEntities });
      await turn();

      const desktopCounts = () =>
        [...element.querySelectorAll<HTMLAnchorElement>('nav[aria-label=Work] a')].map((link) => {
          const badge = link.querySelector('span')!;
          return badge.classList.contains('hidden') ? undefined : Number(badge.textContent);
        });
      const mobile = phoneBar(element);
      const mobileMenuCounts = () =>
        mobile.links().map((link) => {
          const badge = link.querySelector('span')!;
          return badge.classList.contains('hidden') ? undefined : Number(badge.textContent);
        });
      const expected = [undefined, 2, 0, 1, 1, 2, undefined];
      expect(desktopCounts()).toEqual(expected);
      expect(mobileMenuCounts()).toEqual(expected);
      expect(mobile.name().textContent?.replace(/\s+/g, ' ').trim()).toBe('In Progress 1');

      // Filter to project b only: zero extra /projects/api/work reads, graph filters to b, counts stay unfiltered.
      await harness.navigateByUrl(`/work/in-progress?project=${b}`);
      await turn();
      http.expectOne(`/projects/api/work/orphaned?project=${b}`).flush({ entities: [] });
      expectNoProjectWorkRead(http, null);
      expectNoProjectWorkRead(http, b);
      expect(TestBed.inject(SelectedWork).graph().count('backlog')).toBe(1);
      expect(TestBed.inject(SelectedWork).graph().count('board')).toBe(0);
      expect(TestBed.inject(SelectedWork).graph().count('acceptance')).toBe(1);
      expect(TestBed.inject(SelectedWork).graph().count('archive')).toBe(1);
      expect(desktopCounts()).toEqual(expected);
      expect(mobileMenuCounts()).toEqual(expected);
      expect(mobile.name().textContent?.replace(/\s+/g, ' ').trim()).toBe('In Progress 1');

      // Switch back to All projects: zero extra /projects/api/work reads, counts still identical.
      await harness.navigateByUrl('/work/in-progress');
      await turn();
      http.expectOne('/projects/api/work/orphaned').flush({ entities: [] });
      expectNoProjectWorkRead(http, null);
      expect(TestBed.inject(SelectedWork).graph().count('backlog')).toBe(2);
      expect(desktopCounts()).toEqual(expected);
      expect(mobileMenuCounts()).toEqual(expected);
    });

    it('says that an unknown project is none, and reads no work at all', async () => {
      const { element } = await at('/work/acceptance?project=nowhere', two);
      expect(element.textContent).toContain('There is no project “nowhere”.');
      expect(sent()).toEqual([]);
    });
  });

  it('links Ideas and the five phases in workflow order, then Orphaned, no Campaigns or Milestones, and marks the current one', async () => {
    const { links, answered } = await shown('acceptance');
    await answered('a project with no work');
    expect(links().map((a) => [a.firstChild?.textContent?.trim(), a.getAttribute('href')])).toEqual(
      [
        ['Ideas', `/work/ideas?project=${project.slug}`],
        ['Refinement', `/work/refinement?project=${project.slug}`],
        ['Schedule', `/work/schedule?project=${project.slug}`],
        ['In Progress', `/work/in-progress?project=${project.slug}`],
        ['Acceptance', `/work/acceptance?project=${project.slug}`],
        ['Archive', `/work/archive?project=${project.slug}`],
        ['Orphaned', `/work/orphaned?project=${project.slug}`],
      ],
    );
    expect(links().map((a) => a.getAttribute('aria-current'))).toEqual([
      null,
      null,
      null,
      null,
      'page',
      null,
      null,
    ]);
  });

  it('counts the epics and tickets on each page once the work is loaded', async () => {
    const { counts, answered } = await shown('in-progress');
    expect(counts()).toEqual(Array(7).fill(undefined));
    await answered('a project with work in every status');
    // All recorded entities are unassigned: Refinement has the 2 REPORTED items, Schedule has all
    // 11 REFINED / READY_FOR_DEV / started unassigned epics and tickets (no double counting),
    // In Progress has 0, Acceptance has 2 VERIFIED items. No Archive count until closed items load.
    expect(counts()).toEqual([undefined, 2, 11, 0, 2, undefined, undefined]);
  });

  it('counts the Archive once a page reads the closed items too (qits-5108)', async () => {
    const { counts, answered } = await shown('in-progress');
    await answered('a project with work in every status');
    TestBed.inject(SelectedWork).wantClosed(TestBed.inject(DestroyRef));
    TestBed.tick();
    await settle();
    flushProjectWork(
      http,
      null,
      goldenMaster('a project with work in every status', 'listProjectWork'),
    );
    await settle();
    TestBed.tick();
    await settle();
    expect(counts()).toEqual([undefined, 2, 11, 0, 2, 4, undefined]);
  });

  describe('Assigned to (qits-5498, qits-6079)', () => {
    const STATE = 'a project with work in every status';
    const entities: WorkEntry[] = goldenMaster(STATE, 'listProjectWork').entities;
    const [epic, ticket] = ['EPIC', 'TICKET'].map(
      (archetype) =>
        entities.find((e) => e.archetype === archetype && e.status === 'REPORTED')!.qualifiedId!,
    );
    const verifiedEpic = entities.find(
      (e) => e.archetype === 'EPIC' && e.status === 'VERIFIED',
    )!.qualifiedId!;
    /** The recorded work, its REPORTED epic held by a user and its REPORTED ticket by an agent (both in In Progress preDev). */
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
      flushProjectWork(http, null, body);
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

    it('offers every holder on In Progress, marks the gone one, filters AssigneeFilter.graph() while keeping tab counts unfiltered, and bypasses + restores across single-option tabs', async () => {
      const withMixedAcceptance = {
        entities: held.entities.map((e): WorkEntry =>
          e.qualifiedId === verifiedEpic
            ? { ...e, assignee: 'dana.weber', assigneeType: 'USER', assigneeId: 'u-1' }
            : e,
        ),
      };
      const { harness, counts } = await shown('in-progress', [
        { entities: [{ qualifiedId: ticket }] },
      ]);
      await answer(harness, withMixedAcceptance);
      const assignees = TestBed.inject(AssigneeFilter);
      const unfiltered = [undefined, 0, 11, 2, 2, undefined, undefined];
      const { labels, pressed, click, allShows, hidden } = parts(harness);
      const mobile = phoneBar(harness.routeNativeElement as HTMLElement);
      // Both assigned REPORTED items are on In Progress (preDev); nobody else holds what the tab shows.
      expect(hidden()).toBe(false);
      expect(labels()).toEqual(['All', 'dana.weber', 'red-fox (Orphan)']);
      expect(pressed()).toEqual([]);
      expect(counts()).toEqual(unfiltered);
      expect(assignees.graph().count('board')).toBe(2);
      await click('red-fox (Orphan)');
      // Tab counts stay unfiltered on desktop and mobile while AssigneeFilter.graph() filters the page.
      expect(counts()).toEqual(unfiltered);
      expect(mobile.name().textContent?.replace(/\s+/g, ' ').trim()).toBe('In Progress 2');
      expect(assignees.graph().count('board')).toBe(1);
      expect(allShows()).toBe(false);
      await click('dana.weber');
      expect(pressed()).toEqual(['dana.weber', 'red-fox (Orphan)']);
      expect(counts()).toEqual(unfiltered);
      expect(assignees.graph().count('board')).toBe(2);
      expect(assignees.graph().count('acceptance')).toBe(1);
      expect(allShows()).toBe(true);
      await click('dana.weber');
      // Switching to Schedule (1 option: Unassigned) hides the bar and bypasses the filter,
      // while keeping red-fox selected in memory and tab counts unfiltered.
      await harness.navigateByUrl(`/work/schedule?project=${project.slug}`);
      expect(hidden()).toBe(true);
      expect(counts()).toEqual(unfiltered);
      expect(assignees.graph().count('schedule')).toBe(11);
      // Switching to Acceptance (2 options: Unassigned + dana.weber) shows the bar again and
      // applies the preserved red-fox choice, keeping red-fox offered as an extra button.
      await harness.navigateByUrl(`/work/acceptance?project=${project.slug}`);
      expect(hidden()).toBe(false);
      expect(labels()).toEqual(['All', 'Unassigned', 'dana.weber', 'red-fox (Orphan)']);
      expect(pressed()).toEqual(['red-fox (Orphan)']);
      expect(assignees.graph().count('acceptance')).toBe(0);
      expect(counts()).toEqual(unfiltered);
      await click('red-fox (Orphan)');
      await click('Unassigned');
      expect(assignees.graph().count('acceptance')).toBe(1);
      expect(counts()).toEqual(unfiltered);
      expect(hidden()).toBe(false);
      // Ideas and Orphaned have none, and show the others' counts unfiltered.
      await harness.navigateByUrl(`/work/ideas?project=${project.slug}`);
      expect(hidden()).toBe(true);
      expect(counts()).toEqual(unfiltered);
      await harness.navigateByUrl(`/work/orphaned?project=${project.slug}`);
      expect(hidden()).toBe(true);
      expect(counts()).toEqual(unfiltered);
    });

    it('hides Assigned to whenever the open tab has one or zero distinct options', async () => {
      // Unassigned golden master: Refinement has [Unassigned] (1), Schedule has [Unassigned] (1),
      // In Progress has [] (0), Acceptance has [Unassigned] (1), Archive has [Unassigned] (1).
      const { harness } = await shown('refinement');
      // Hidden while loading (0 options).
      expect(parts(harness).hidden()).toBe(true);
      await answer(harness, { entities });
      expect(parts(harness).hidden()).toBe(true);
      for (const tab of ['schedule', 'in-progress', 'acceptance', 'archive']) {
        await harness.navigateByUrl(`/work/${tab}?project=${project.slug}`);
        expect(parts(harness).hidden(), tab).toBe(true);
      }
      // Single holder on In Progress (1 option: dana.weber) stays hidden too.
      const singleHolder = {
        entities: entities.map((e): WorkEntry =>
          e.qualifiedId === epic
            ? { ...e, assignee: 'dana.weber', assigneeType: 'USER', assigneeId: 'u-1' }
            : e,
        ),
      };
      await harness.navigateByUrl(`/work/in-progress?project=${project.slug}`);
      TestBed.inject(SelectedWork).wantClosed(TestBed.inject(DestroyRef));
      await answer(harness, singleHolder);
      expect(parts(harness).hidden()).toBe(true);
      // Archive with all unassigned archived items (1 option) stays hidden as well.
      await harness.navigateByUrl(`/work/archive?project=${project.slug}`);
      expect(parts(harness).hidden()).toBe(true);
    });

    it('keeps each count of the row as wide as it is unfiltered', async () => {
      const { harness, counts } = await shown('in-progress');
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
        harness.routeNativeElement!.querySelectorAll<HTMLElement>(
          'nav[aria-label=Work] li a span',
        )[3].style.minWidth;
      expect(counts()[3]).toBe(12);
      const unfiltered = width();
      expect(unfiltered).toContain('2ch');
      await parts(harness).click('dana.weber');
      expect(counts()[3]).toBe(12);
      expect(TestBed.inject(AssigneeFilter).graph().count('board')).toBe(1);
      expect(width()).toBe(unfiltered);
    });

    it('turns every button off with All', async () => {
      const { harness, counts } = await shown('in-progress');
      await answer(harness, held);
      const { pressed, click, allShows } = parts(harness);
      await click('red-fox');
      await click('dana.weber');
      await click('All');
      expect(pressed()).toEqual([]);
      expect(allShows()).toBe(false);
      expect(document.activeElement?.textContent?.trim()).toBe('dana.weber');
      expect(counts()).toEqual([undefined, 0, 11, 2, 2, undefined, undefined]);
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
      // In the order chosen, and Archive + sibling tab counts stay unfiltered.
      expect(pressed()).toEqual(['red-fox', 'dana.weber']);
      expect(TestBed.inject(AssigneeFilter).graph().count('archive')).toBe(2);
      const tabCounts = [
        ...harness.routeNativeElement!.querySelectorAll<HTMLAnchorElement>(
          'nav[aria-label=Work] a',
        ),
      ].map((link) => {
        const badge = link.querySelector('span')!;
        return badge.classList.contains('hidden') ? undefined : Number(badge.textContent);
      });
      expect(tabCounts).toEqual([undefined, 2, 11, 0, 2, 4, undefined]);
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
      await harness.navigateByUrl(`/work/acceptance?project=${project.slug}`);
      await harness.navigateByUrl(`/work/archive?project=${project.slug}`);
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
      const { harness } = await shown('in-progress', [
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
      const implTicket = entities.find(
        (e) => e.archetype === 'TICKET' && e.status === 'IMPLEMENTING',
      )!.qualifiedId!;
      const threeHolders = {
        entities: held.entities.map((e): WorkEntry =>
          e.qualifiedId === implTicket
            ? { ...e, assignee: 'nora.berg', assigneeType: 'USER', assigneeId: 'u-2' }
            : e,
        ),
      };
      const { harness } = await shown('in-progress', [{ entities: [{ qualifiedId: ticket }] }]);
      await answer(harness, threeHolders);
      const { labels, click, pressed, hidden } = parts(harness);
      await click('red-fox (Orphan)');
      events.next({
        name: 'EntityAssigned',
        payload: JSON.stringify({ projectId: project.slug, projectSlug: project.slug }),
      } as DomainEvent);
      await new Promise((resolve) => setTimeout(resolve, WORK_REFRESH_DEBOUNCE_MS + 50));
      http.expectOne(`/projects/api/work/orphaned?project=${project.slug}`).flush({ entities: [] });
      await answer(harness, {
        entities: threeHolders.entities.map((e): WorkEntry =>
          e.qualifiedId === ticket
            ? { ...e, assignee: 'dana.weber', assigneeType: 'USER', assigneeId: 'u-1' }
            : e,
        ),
      });
      // Two holders still remain so the bar stays visible; the chosen one stays offered, though it
      // holds nothing now, and is not called gone.
      expect(hidden()).toBe(false);
      expect(labels()).toEqual(['All', 'dana.weber', 'nora.berg', 'red-fox']);
      expect(pressed()).toEqual(['red-fox']);
    });

    it('shows live agent display names in toggles with raw-name tooltip and filters accurately (qits-6147)', async () => {
      const adhocHeld = {
        entities: entities.map((e): WorkEntry => {
          if (e.qualifiedId === epic)
            return { ...e, assignee: 'dana.weber', assigneeType: 'USER', assigneeId: 'u-1' };
          if (e.qualifiedId === ticket)
            return {
              ...e,
              assignee: 'adhoc-coral-ferret',
              assigneeType: 'AGENT',
              assigneeId: 'A-ADHOC-1',
            };
          return e;
        }),
      };
      const { harness, counts } = await shown('in-progress');
      await answer(harness, adhocHeld);

      // Instantiate ActiveAgents (as ShellLayout does) and answer the single ACTIVE agents read.
      TestBed.inject(ActiveAgents);
      TestBed.tick();
      await settle();
      http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
        agents: [
          {
            agentId: 'A-ADHOC-1',
            name: 'adhoc-coral-ferret',
            displayName: 'Ad hoc 2',
            entityId: null,
          },
        ],
      });
      await settle();
      TestBed.tick();
      await harness.fixture.whenStable();

      const { bar, labels, pressed, click } = parts(harness);
      // Sorted alphabetically by visible label: Ad hoc 2 before dana.weber.
      expect(labels()).toEqual(['All', 'Ad hoc 2', 'dana.weber']);
      const buttons = [...bar.querySelectorAll<HTMLButtonElement>('button')];
      expect(buttons[1].getAttribute('title')).toBe('Ad hoc 2 (adhoc-coral-ferret)');
      expect(buttons[2].getAttribute('title')).toBe('dana.weber');

      // Filtering still matches the item via stable key while tab counts stay unfiltered.
      await click('Ad hoc 2');
      expect(pressed()).toEqual(['Ad hoc 2']);
      expect(TestBed.inject(AssigneeFilter).graph().count('board')).toBe(1);
      expect(counts()).toEqual([undefined, 0, 11, 2, 2, undefined, undefined]);
    });

    it('matches Archive assignee search against both display name and raw agent name (qits-6147)', async () => {
      const adhocClosed = {
        entities: entities.map((e): WorkEntry => {
          if (e.status !== 'DONE') return e;
          if (e.archetype === 'EPIC')
            return { ...e, assignee: 'dana.weber', assigneeType: 'USER', assigneeId: 'u-1' };
          return e.archetype === 'TICKET'
            ? {
                ...e,
                assignee: 'adhoc-coral-ferret',
                assigneeType: 'AGENT',
                assigneeId: 'A-ADHOC-1',
              }
            : e;
        }),
      };
      const harness = await archive(adhocClosed);
      TestBed.inject(ActiveAgents);
      TestBed.tick();
      await settle();
      http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
        agents: [
          {
            agentId: 'A-ADHOC-1',
            name: 'adhoc-coral-ferret',
            displayName: 'Ad hoc 2',
            entityId: null,
          },
        ],
      });
      await settle();
      TestBed.tick();
      await harness.fixture.whenStable();

      const { bar, labels, pressed, click } = parts(harness);
      const field = bar.querySelector('input')!;
      const type = async (text: string) => {
        field.value = text;
        field.dispatchEvent(new Event('input'));
        await harness.fixture.whenStable();
      };
      const optionLabels = () =>
        [...bar.querySelectorAll('[role=option]')].map((one) => {
          const span = one.querySelector('.truncate')!;
          return [span.textContent?.trim(), span.getAttribute('title')];
        });

      // Search by resolved display name.
      await type('ad hoc 2');
      expect(optionLabels()).toEqual([['Ad hoc 2', 'Ad hoc 2 (adhoc-coral-ferret)']]);

      // Search by raw identifier.
      await type('coral-ferret');
      expect(optionLabels()).toEqual([['Ad hoc 2', 'Ad hoc 2 (adhoc-coral-ferret)']]);

      // Selecting and deselecting keeps the display name and tooltip on the button (including extra).
      bar.querySelector<HTMLElement>('[role=option]')!.click();
      await harness.fixture.whenStable();
      expect(pressed()).toEqual(['Ad hoc 2']);
      await click('Ad hoc 2');
      expect(pressed()).toEqual([]);
      expect(labels()).toEqual(['All', 'Ad hoc 2']);
      const extraBtn = [...bar.querySelectorAll<HTMLButtonElement>('button')][1];
      expect(extraBtn.getAttribute('title')).toBe('Ad hoc 2 (adhoc-coral-ferret)');
    });

    it('keeps refiner-assigned REPORTED and REFINED items in Refinement, out of In Progress counts, and filterable on Refinement (qits-6152)', async () => {
      const refinedEpic = entities.find(
        (e) => e.archetype === 'EPIC' && e.status === 'REFINED',
      )!.qualifiedId!;
      const refinedTicket = entities.find(
        (e) => e.archetype === 'TICKET' && e.status === 'REFINED',
      )!.qualifiedId!;
      const withRefiner = {
        entities: entities.map((e): WorkEntry => {
          if (e.qualifiedId === epic)
            return { ...e, assignee: 'refiner', assigneeType: null, assigneeId: null };
          if (e.qualifiedId === refinedEpic || e.qualifiedId === refinedTicket)
            return { ...e, assignee: 'refiner', assigneeType: 'AGENT', assigneeId: 'a-ref' };
          return e;
        }),
      };
      const { harness, counts } = await shown('refinement');
      await answer(harness, withRefiner);
      const assignees = TestBed.inject(AssigneeFilter);
      const { labels, click, hidden } = parts(harness);

      // Refinement holds the 2 REPORTED items (1 unassigned ticket + 1 refiner epic) PLUS the 2
      // refiner-held REFINED items = 4; Schedule drops from 11 to 9; In Progress stays 0.
      expect(counts()).toEqual([undefined, 4, 9, 0, 2, undefined, undefined]);

      // On Refinement, both Unassigned and refiner are filterable.
      expect(hidden()).toBe(false);
      expect(labels()).toEqual(['All', 'Unassigned', 'refiner']);
      await click('refiner');
      expect(assignees.graph().count('backlog')).toBe(3);
      expect(assignees.graph().count('board')).toBe(0);
      await click('refiner');

      // On In Progress, nothing is in progress and refiner is not offered.
      await harness.navigateByUrl(`/work/in-progress?project=${project.slug}`);
      expect(hidden()).toBe(true);
      expect(assignees.graph().count('board')).toBe(0);
      expect(assignees.graph().preDev()).toEqual([]);
      expect(assignees.graph().epicBoards()).toEqual([]);

      // Once unassigned and transitioned to READY_FOR_DEV, they move cleanly to Schedule.
      events.next({
        name: 'EntityTransitioned',
        payload: JSON.stringify({
          entities: [
            { entityId: refinedEpic, projectId: project.slug, status: 'READY_FOR_DEV' },
            { entityId: refinedTicket, projectId: project.slug, status: 'READY_FOR_DEV' },
          ],
        }),
      } as DomainEvent);
      await new Promise((resolve) => setTimeout(resolve, WORK_REFRESH_DEBOUNCE_MS + 50));
      http.expectOne(`/projects/api/work/orphaned?project=${project.slug}`).flush({ entities: [] });
      await answer(harness, {
        entities: withRefiner.entities.map((e): WorkEntry =>
          e.qualifiedId === refinedEpic || e.qualifiedId === refinedTicket
            ? {
                ...e,
                status: 'READY_FOR_DEV',
                assignee: null,
                assigneeType: null,
                assigneeId: null,
              }
            : e,
        ),
      });
      expect(counts()).toEqual([undefined, 2, 11, 0, 2, undefined, undefined]);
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
    await harness.navigateByUrl(`/work/acceptance?project=${project.slug}`);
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
      ['Ideas', `/work/ideas?project=${project.slug}`, '', null],
      ['Refinement', `/work/refinement?project=${project.slug}`, '2', null],
      ['Schedule', `/work/schedule?project=${project.slug}`, '11', 'page'],
      ['In Progress', `/work/in-progress?project=${project.slug}`, '0', null],
      ['Acceptance', `/work/acceptance?project=${project.slug}`, '2', null],
      ['Archive', `/work/archive?project=${project.slug}`, '', null],
      ['Orphaned', `/work/orphaned?project=${project.slug}`, '', null],
    ]);
    expect(links().every((a) => a.hasAttribute('data-qits-outcome'))).toBe(true);
    expect(name().textContent?.replace(/\s+/g, ' ').trim()).toBe('Schedule 11');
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
    links()[4].click();
    await settle();
    await harness.fixture.whenStable();
    expect(burger.getAttribute('aria-expanded')).toBe('false');
    expect(panel().classList.contains('hidden')).toBe(true);
    expect(TestBed.inject(Router).url).toBe(`/work/acceptance?project=${project.slug}`);
    expect(name().textContent?.replace(/\s+/g, ' ').trim()).toBe('Acceptance 0');
    expect(links()[4].getAttribute('aria-current')).toBe('page');
  });

  it('asks for the work once while moving between the pages', async () => {
    const { harness, links, answered } = await shown('refinement');
    await answered('a project with work in every status');
    await harness.navigateByUrl(`/work/archive?project=${project.slug}`);
    await settle();
    expectNoProjectWorkRead(http, null);
    http.expectNone(OPEN_WORKSPACES);
    expect(links()[5].getAttribute('aria-current')).toBe('page');
  });

  it('fetches the all-projects work again after a transition in another project so unfiltered counts stay fresh (qits-6172)', async () => {
    const { answered, counts } = await shown('in-progress');
    await answered('a project with work in every status');
    vi.useFakeTimers();
    events.next({ id: '1', name: 'EntityTransitioned', payload: transitioned('another-project') });
    vi.advanceTimersByTime(WORK_REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    await settle();
    // Orphaned work is scoped to the selected project and does not re-read for another project.
    http.expectNone(`/projects/api/work/orphaned?project=${project.slug}`);
    await answered('a project with no work');
    expect(counts()).toEqual([undefined, 0, 0, 0, 0, undefined, undefined]);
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
    http.expectOne(`/projects/api/work/orphaned?project=${project.slug}`).flush({ entities: [] });
    await answered('a project with no work');
    expect(counts()).toEqual([undefined, 0, 0, 0, 0, undefined, undefined]);
    // The open workspaces follow qits-workspaces' agent events, not a work item's move (qits-1270).
    http.expectNone(OPEN_WORKSPACES);
  });
});
