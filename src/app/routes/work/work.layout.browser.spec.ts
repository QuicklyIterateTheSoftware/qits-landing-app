import { Location } from '@angular/common';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { IN_PROGRESS_VIEW_KEY } from '$core/work/in-progress-view';
import { goldenMaster } from '../../../testing/browser/golden-master';
import { assignedWorkAnswer } from '../../../testing/browser/recorded-work';
import { openRoute, provideAppRoute, type OpenedRoute } from '../../../testing/browser/app-route';
import { shootProjectFilter } from '../../../testing/browser/project-filter';
import {
  asking,
  CHOICES,
  OTHER,
  OWN,
  TWO_PROJECTS,
  mergedWorkAnswer,
} from '../../../testing/browser/two-projects';
import { isWorkListUrl, workListReads } from '../../../testing/browser/work-reads';

/**
 * Screenshots of the work section's tabs inside the shell (`openRoute`), over the real tab pages
 * (In Progress, Archive), answered with qits-projects' golden masters: the project list as
 * recorded, and "a project with work in every status" (one epic and one ticket per status) for the
 * counts. The layout also loads the open workspaces, answered by `openRoute` from qits-workspaces'
 * "a project with workspaces bound to work items"; In Progress reads the active agents, answered
 * from "a project with agents bound to work items" as in its own spec. The layout follows
 * transitions through the event stream; the stream here never connects.
 *
 * Each tab is a declared exit (`switch-work-tab`, epic qits-2000), shown by `tabs` and followed
 * once, from the Archive (the Archive's own from Refinement). The tab page it opens is its own
 * spec's: its reads are answered with an error (`leftFor`).
 *
 * The tabs stay at the top while the page scrolls, and what pins in the page pins below them
 * (qits-2077): shown on the In Progress board's inline view (stored before the page opens, as the
 * gear would have), the one board whose headings pin; no work page has page actions, so theirs is
 * checked by where they would pin. On a phone the tabs are a bar: the burger and the open page's
 * name, shown closed and with the burger's list open, whose links are the same exits.
 */

describe('WorkLayout (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    // As wide as the tabs were, plus the sidebar.
    await page.viewport(1040, 600);
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    localStorage.removeItem(IN_PROGRESS_VIEW_KEY);
    // Back to the configured viewport, so the next spec file renders as it always does.
    await page.viewport(800, 600);
  });

  /** The section of the recorded project at `tab`, with its work requested. */
  async function shown(tab: string) {
    const opened = await openRoute((project) => `/work/${tab}?project=${project.slug}`, {
      work: 'unanswered',
      ...(tab === 'in-progress' ? { agents: 'a project with agents bound to work items' } : {}),
    });
    const work = workListReads(http, null);
    const layout = opened.frame.querySelector<HTMLElement>('app-work-layout')!;
    // A locator finds the element by what it shows when made, so make it once the page is drawn.
    return {
      opened,
      locate: () => page.elementLocator(layout),
      frame: page.elementLocator(opened.frame),
      work,
      project: opened.project,
    };
  }

  it('shows the tabs in workflow order, each with its count, no Campaigns or Milestones, and marks the current one', async () => {
    // Tall enough for the whole board below the tabs: the shell shows only what is in the viewport.
    await page.viewport(1040, 2000);
    const { opened, locate, frame, work, project } = await shown('in-progress');
    work.flush(await assignedWorkAnswer('a project with work in every status'));
    await opened.settled();
    const element = locate();
    const tabs = element.getByRole('navigation', { name: 'Work' }).getByRole('link');
    await expect.element(tabs.nth(3)).toMatchTextContent('5');
    expect(tabs.elements().map((a) => a.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Ideas',
      'Refinement 2',
      'Schedule 6',
      'In Progress 5',
      'Acceptance 2',
      // No count until the Archive has read the closed items (qits-5108).
      'Archive',
      'Orphaned',
    ]);
    expect(tabs.elements().map((a) => a.getAttribute('href'))).toEqual([
      `/work/ideas?project=${project.slug}`,
      `/work/refinement?project=${project.slug}`,
      `/work/schedule?project=${project.slug}`,
      `/work/in-progress?project=${project.slug}`,
      `/work/acceptance?project=${project.slug}`,
      `/work/archive?project=${project.slug}`,
      `/work/orphaned?project=${project.slug}`,
    ]);
    await expect.element(tabs.nth(3)).toHaveAttribute('aria-current', 'page');
    await expect.element(tabs.nth(0)).not.toHaveAttribute('aria-current');
    await expect
      .element(element.getByRole('heading', { level: 1 }))
      .toMatchTextContent('In Progress');
    await expect.element(frame).toMatchScreenshot('tabs', { kind: 'DATA' });
  });

  // qits-2098: the underline is the `<li>`'s (`has-[[aria-current=page]]`), not the link's alone, so
  // it reaches across the gear, which sits beside the link inside the same `<li>`.
  it('underlines the active tab’s li, including the gear, and not an inactive one', async () => {
    const { opened, locate, work } = await shown('in-progress');
    work.flush(await assignedWorkAnswer('a project with work in every status'));
    await opened.settled();
    const element = locate();
    const tabs = element.getByRole('navigation', { name: 'Work' }).getByRole('link');
    const activeLi = tabs.nth(3).element().closest('li')!;
    const inactiveLi = tabs.nth(0).element().closest('li')!;
    expect(getComputedStyle(activeLi).borderBottomColor).not.toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(inactiveLi).borderBottomColor).toBe('rgba(0, 0, 0, 0)');
    await expect
      .element(
        page.elementLocator(activeLi).getByRole('button', { name: 'In Progress view settings' }),
      )
      .toBeVisible();
  });

  // qits-5498, qits-6079, qits-6172: the filter by holder shows when the open tab has >= 2 distinct
  // options, filters the page, and leaves all tab count badges unchanged.
  it('filters the page by who holds the work without changing tab counts', async () => {
    const { opened, locate, frame, work } = await shown('in-progress');
    // Assign the implementing epic to a second holder beside dana.weber's ticket so In Progress has 2 options.
    work.flush(
      await assignedWorkAnswer('an epic in detail', (entity) =>
        entity.archetype === 'EPIC' && entity.status === 'IMPLEMENTING'
          ? { ...entity, assignee: 'red-fox', assigneeType: 'AGENT', assigneeId: 'a-1' }
          : entity,
      ),
    );
    await opened.settled();
    const tabTexts = () =>
      locate()
        .getByRole('navigation', { name: 'Work' })
        .getByRole('link')
        .elements()
        .map((a) => a.textContent?.replace(/\s+/g, ' ').trim());
    const unfilteredTabs = tabTexts();
    const group = locate().getByRole('group', { name: 'Assigned to' });
    const buttons = [...group.element().querySelectorAll('button')];
    const places = () =>
      buttons.map((button) => {
        const { x, y, width } = button.getBoundingClientRect();
        return [x, y, width];
      });
    const before = places();
    const all = page.elementLocator(buttons[0]);
    await expect.element(all).not.toBeVisible();
    await group.getByRole('button', { name: 'dana.weber' }).click();
    await opened.settled();
    expect(tabTexts()).toEqual(unfilteredTabs);
    await group.getByRole('button', { name: 'red-fox' }).click();
    await opened.settled();
    expect(tabTexts()).toEqual(unfilteredTabs);
    await expect.element(all).toBeVisible();
    // All came without moving anything.
    expect(places()).toEqual(before);
    await expect.element(frame).toMatchScreenshot('assigned-to', { kind: 'DATA' });
    await all.click();
    await expect.element(all).not.toBeVisible();
    expect(tabTexts()).toEqual(unfilteredTabs);
    expect(places()).toEqual(before);
  });

  it('hides Assigned to on Refinement and Schedule where only one option exists (qits-6079)', async () => {
    for (const tab of ['refinement', 'schedule'] as const) {
      const { opened, locate, work } = await shown(tab);
      work.flush(await goldenMaster('a project with work in every status', 'listWork'));
      await opened.settled();
      const bar = locate().element().querySelector<HTMLElement>('[data-assigned-to]')!;
      await expect.element(page.elementLocator(bar)).not.toBeVisible();
      if (tab === 'schedule') {
        for (const read of http.match((r) => /^\/projects\/api\/work\/[^/]+$/.test(r.url))) {
          read.flush(null, { status: 404, statusText: 'Not Found' });
        }
        await opened.idle();
      }
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideAppRoute()] });
      http = TestBed.inject(HttpTestingController);
    }
  });

  // qits-5519, qits-6079: too many holders for buttons on Archive; shown when >= 2 options exist.
  it('finds the holders of the Archive in a list', async () => {
    const { opened, locate, frame, work } = await shown('archive');
    work.flush(
      await assignedWorkAnswer('a project with work in every status', (entity) =>
        entity.archetype === 'EPIC' && entity.status === 'DONE'
          ? {
              ...entity,
              assignee: 'dana.weber',
              assigneeType: 'USER',
              assigneeId: '00000000-0000-4000-8000-000000000012',
            }
          : entity,
      ),
    );
    await opened.settled();
    const tabTexts = () =>
      locate()
        .getByRole('navigation', { name: 'Work' })
        .getByRole('link')
        .elements()
        .map((a) => a.textContent?.replace(/\s+/g, ' ').trim());
    const unfilteredTabs = tabTexts();
    const field = locate().getByRole('combobox', { name: 'Search assignees' });
    await field.click();
    const option = locate().getByRole('option', { name: 'Unassigned' });
    // A card of the page (`z-10`) under the list, as the Archive has many: the list is above it.
    const card = document.createElement('div');
    card.className = 'relative z-10 -mt-40 h-80 bg-surface';
    opened.page.append(card);
    const box = option.element().getBoundingClientRect();
    const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    expect(option.element().contains(at)).toBe(true);
    card.remove();
    await option.click();
    await opened.settled();
    await expect
      .element(locate().getByRole('button', { name: 'Unassigned' }))
      .toHaveAttribute('aria-pressed', 'true');
    expect(tabTexts()).toEqual(unfilteredTabs);
    await expect.element(frame).toMatchScreenshot('assigned-to-search', { kind: 'DATA' });
  });

  it('hides the counts while the work is loading', async () => {
    const { opened, locate, frame, work } = await shown('archive');
    const element = locate();
    const tabs = element.getByRole('navigation', { name: 'Work' }).getByRole('link');
    await expect.element(tabs.nth(5)).toHaveAttribute('aria-current', 'page');
    await expect.element(tabs.nth(1)).toHaveAccessibleName('Refinement');
    await expect.element(frame).toMatchScreenshot('loading', { kind: 'PENDING' });
    work.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
  });

  // qits-2077: the row stays at the top of `<main>`, which scrolls on its own from 768px up.
  it('keeps the tabs at the top while the page scrolls, and pins the page’s headings below them', async () => {
    localStorage.setItem(IN_PROGRESS_VIEW_KEY, 'inline');
    await page.viewport(1440, 900);
    const { opened, locate, frame, work } = await shown('in-progress');
    work.flush(await assignedWorkAnswer('a project with work in every status'));
    await opened.settled();
    const layout = locate().element();
    const row = layout.querySelector<HTMLElement>('[data-work-tabs]')!;
    const main = opened.frame.querySelector('main')!;
    const headings = opened.page.querySelector<HTMLElement>('[data-board-headings]')!;
    await expect.element(page.elementLocator(headings)).toBeVisible();
    // Past the page's heading and into the board.
    main.scrollTop = headings.getBoundingClientRect().top - main.getBoundingClientRect().top + 120;
    await expect.poll(() => main.scrollTop).toBeGreaterThan(0);
    await opened.idle();
    const top = (element: Element) => element.getBoundingClientRect().top;
    expect(top(row)).toBe(top(main));
    expect(Math.round(top(headings))).toBe(Math.round(row.getBoundingClientRect().bottom));
    // The page's actions (none on a work page) would pin there too.
    const actions = opened.page.querySelector('[data-page-actions]')!;
    expect(getComputedStyle(actions).top).toBe(`${row.offsetHeight}px`);
    await expect.element(frame).toMatchScreenshot('scrolled', {
      kind: 'DATA',
      viewports: ['DESKTOP'],
      reason: 'a wider or narrower window would move the scrolled board',
    });
  });

  /** The phone bar's burger and the name beside it, in the section at `tab` with its work loaded. */
  async function onPhone(tab: string) {
    await page.viewport(390, 844);
    const shownTab = await shown(tab);
    shownTab.work.flush(await assignedWorkAnswer('a project with work in every status'));
    await shownTab.opened.settled();
    const element = shownTab.locate();
    const burger = element.getByRole('button', { name: 'Work views' });
    await expect.element(burger).toBeVisible();
    const name = () => burger.element().closest('ui-dropdown')!.nextElementSibling!;
    return { ...shownTab, element, burger, name };
  }

  it('shows the tabs on a phone as a burger and the open page’s name with its count', async () => {
    const { locate, frame, burger, name } = await onPhone('in-progress');
    const layout = locate().element();
    expect(getComputedStyle(layout.querySelector('nav[aria-label=Work]')!).display).toBe('none');
    await expect.element(burger).toHaveAttribute('aria-expanded', 'false');
    expect(name().textContent?.replace(/\s+/g, ' ').trim()).toBe('In Progress 5');
    // The gear beside it: In Progress is open.
    await expect
      .element(locate().getByRole('button', { name: 'In Progress view settings' }))
      .toBeVisible();
    await expect.element(frame).toMatchScreenshot('phone-bar', {
      kind: 'DATA',
      viewports: ['PHONE'],
      reason: 'the bar shows below md only',
    });
  });

  it('opens the In Progress view settings on a phone', async () => {
    const { locate, frame } = await onPhone('in-progress');
    const gear = locate().getByRole('button', { name: 'In Progress view settings' });
    await gear.click();
    await commands.parkPointer();
    await expect.element(gear).toHaveAttribute('aria-expanded', 'true');
    await expect.element(frame).toMatchScreenshot('phone-view-settings', {
      kind: 'DATA',
      viewports: ['PHONE'],
      reason: 'the bar shows below md only',
    });
  });

  it('opens the list of the tabs from the burger on a phone, and closes it as one opens', async () => {
    const { opened, element, frame, burger, project } = await onPhone('in-progress');
    await burger.click();
    await expect.element(burger).toHaveAttribute('aria-expanded', 'true');
    const panel = element.getByRole('region', { name: 'Work views' });
    await expect.element(panel).toBeVisible();
    const links = panel.getByRole('link');
    expect(links.elements().map((a) => a.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Ideas',
      'Refinement 2',
      'Schedule 6',
      'In Progress 5',
      'Acceptance 2',
      // No count until the Archive has read the closed items (qits-5108).
      'Archive',
      'Orphaned',
    ]);
    expect(links.elements().map((a) => a.getAttribute('aria-current'))).toEqual([
      null,
      null,
      null,
      'page',
      null,
      null,
      null,
    ]);
    await expect.element(frame).toMatchScreenshot('phone-menu', {
      kind: 'DATA',
      viewports: ['PHONE'],
      reason: 'the bar shows below md only',
    });
    await panel.getByRole('link', { name: 'Archive' }).click();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'switch-work-tab:archive',
    ]);
    expect(TestBed.inject(Router).url).toBe(`/work/archive?project=${project.slug}`);
    await expect.element(burger).toHaveAttribute('aria-expanded', 'false');
  });

  /**
   * Lets the navigation a tab started finish, and answers every read the tab page makes with a 404
   * (an error answer is only a status): that page is its own spec's (`idle()`, not `settled()`,
   * qits-2056). Answers in rounds, until a round leaves nothing open.
   */
  async function leftFor(opened: OpenedRoute): Promise<string[]> {
    const asked: string[] = [];
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      asked.push(...open.map(({ request }) => request.urlWithParams));
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
    return asked;
  }

  it.each([
    ['ideas', 'Ideas', 'ideas'],
    ['refinement', 'Refinement', 'refinement'],
    ['schedule', 'Schedule', 'schedule'],
    ['inProgress', 'In Progress', 'in-progress'],
    ['acceptance', 'Acceptance', 'acceptance'],
    ['archive', 'Archive', 'archive'],
    ['orphaned', 'Orphaned', 'orphaned'],
  ])('switch-work-tab %s: the %s tab opens its page', async (outcome, label, segment) => {
    const { opened, locate, work, project } = await shown(
      segment === 'archive' ? 'refinement' : 'archive',
    );
    work.flush(await goldenMaster('a project with work in every status', 'listWork'));
    await opened.settled();
    const tab = locate()
      .getByRole('navigation', { name: 'Work' })
      .getByRole('link', { name: label });
    await tab.click();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      `switch-work-tab:${outcome}`,
    ]);
    expect(TestBed.inject(Router).url).toBe(`/work/${segment}?project=${project.slug}`);
    await expect.element(tab).toHaveAttribute('aria-current', 'page');
  });

  /** In Progress for `projects`, none for all: reads all projects so tab counts stay unfiltered (qits-5892, qits-6172). */
  async function merged(projects: readonly string[], state = 'an epic in detail') {
    const opened = await openRoute(`/work/in-progress${asking(projects)}`, {
      projects: TWO_PROJECTS,
      work: 'unanswered',
      agents: 'a project with agents bound to work items',
    });
    const reads = http.match(({ urlWithParams }) => isWorkListUrl(urlWithParams));
    expect(reads).toHaveLength(4);
    for (const { request } of reads) {
      const query = new URLSearchParams(request.urlWithParams.split('?')[1]);
      expect(query.getAll('project')).toEqual([]);
    }
    const work = await mergedWorkAnswer([], state);
    for (const read of reads) read.flush(work);
    await opened.settled();
    return opened;
  }

  it.each(CHOICES)(
    'shows the work of $chosen of the projects chosen, in one list ($summary), keeping tab counts unfiltered',
    async ({ chosen, projects, summary }) => {
      await page.viewport(1040, 2000);
      const opened = await merged(projects);
      const layout = page.elementLocator(opened.frame);
      await expect
        .element(layout.getByRole('button', { name: `Project: ${summary}`, exact: true }).first())
        .toBeVisible();
      // Tab counts always reflect all projects (both OWN and OTHER), regardless of Project filter.
      const tabs = layout
        .getByRole('navigation', { name: 'Work' })
        .getByRole('link')
        .elements()
        .map((a) => a.textContent?.replace(/\s+/g, ' ').trim());
      expect(tabs).toEqual([
        'Ideas',
        'Refinement 2',
        'Schedule 2',
        'In Progress 4',
        'Acceptance 2',
        'Archive',
        'Orphaned',
      ]);
      // One epic board per project; a card names its project unless only one is shown.
      const boards = [...opened.page.querySelectorAll('app-epic-board')];
      expect(boards).toHaveLength(projects.length === 1 ? 1 : 2);
      const tags = [...boards.at(-1)!.querySelectorAll('app-project-tag')];
      expect(tags.some((tag) => tag.textContent?.includes(OTHER) && tag.checkVisibility())).toBe(
        projects.length !== 1,
      );
      await expect.element(layout).toMatchScreenshot(`projects-${chosen}`, { kind: 'DATA' });
    },
  );

  it.each(CHOICES)(
    'keeps the filter and the create button on a phone’s screen, $chosen chosen',
    async ({ projects, summary }) => {
      await page.viewport(390, 844);
      const opened = await merged(projects);
      const layout = page.elementLocator(opened.frame);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      const burger = layout.getByRole('button', { name: 'Work views' });
      const barName = burger.element().closest('ui-dropdown')!.nextElementSibling!;
      expect(barName.textContent?.replace(/\s+/g, ' ').trim()).toBe('In Progress 4');
      const filter = layout.getByRole('button', { name: `Project: ${summary}`, exact: true });
      const create = opened.frame.querySelector('app-new-work-item')!;
      for (const element of [filter.first().element(), create]) {
        const box = element.getBoundingClientRect();
        expect(box.width).toBeGreaterThan(0);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(window.innerWidth);
      }
    },
  );

  it('offers the projects in the filter, all of them shown', async () => {
    const opened = await merged([]);
    await shootProjectFilter(opened, 'All projects');
  });

  it('opens an item of the other project from the merged list, and comes back to the same filter', async () => {
    await page.viewport(1040, 2000);
    const opened = await merged([OWN, OTHER]);
    const board = [...opened.page.querySelectorAll('app-epic-board')].at(-1)!;
    const link = board.querySelector<HTMLAnchorElement>(`a[href*="/work/detail/${OTHER}-"]`)!;
    const id = link.getAttribute('href')!.split('/').at(-1)!;
    link.click();
    const asked = await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(`/work/detail/${id}`);
    expect(asked).toContain(`/projects/api/work/${id}`);
    // The list's reads stand: neither the item's page nor the way back reads the work again.
    expect(asked.filter((url) => /^\/projects\/api\/work\?.*order=tree/.test(url))).toEqual([]);
    // The harness navigates without listening to the history, as the running app does.
    TestBed.inject(Router).setUpLocationChangeListener();
    TestBed.inject(Location).back();
    await expect
      .poll(() => TestBed.inject(Router).url)
      .toBe(`/work/in-progress${asking([OWN, OTHER])}`);
    const again = await leftFor(opened);
    expect(again.filter((url) => /^\/projects\/api\/work\?.*order=tree/.test(url))).toEqual([]);
    expect(opened.page.querySelectorAll('app-epic-board')).toHaveLength(2);
  });

  it.each(CHOICES)(
    'open-work-create create: files the item in a project’s own form, $chosen chosen',
    async ({ chosen, projects }) => {
      const opened = await merged(projects);
      const frame = page.elementLocator(opened.frame.querySelector('app-new-work-item')!);
      if (chosen === 'one') {
        await frame.getByRole('link', { name: 'New work item' }).click();
      } else {
        await frame.getByRole('button', { name: 'New work item' }).click();
        const panel = frame.getByRole('region', { name: 'Project of the new work item' });
        await expect.element(panel).toBeVisible();
        if (chosen === 'none') {
          await expect
            .element(page.elementLocator(opened.frame))
            .toMatchScreenshot('new-work-item-project', { kind: 'DATA' });
        }
        await panel.getByRole('link', { name: 'telemetry' }).click();
      }
      await leftFor(opened);
      expect(TestBed.inject(Router).url).toBe(`/projects/${OTHER}/work/create`);
      expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
        'open-work-create:create',
      ]);
    },
  );
});
