import { Location } from '@angular/common';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { IDEAS_VIEW_KEY } from '$core/ideas/ideas-view';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';
import {
  asking,
  CHOICES,
  mergedIdeasAnswer,
  OTHER,
  OWN,
  TWO_PROJECTS,
} from '../../../../testing/browser/two-projects';

const IDEAS = 'a project with ideas';

/**
 * Screenshots of the Ideas tab (`/work/ideas`, epic qits-888, moved into Work in qits-6072) inside
 * the shell and WorkLayout (`openRoute`), answered with qits-projects' recordings: "a project with
 * ideas"' list (a queued and a planned idea). Both ideas are rankable (qits-1791), so each row has
 * a drag handle on its bottom-right corner; an archived or DONE idea's missing handle is the unit
 * spec's, as no recorded list holds one.
 *
 * Its exits (epic qits-2000), shown by `list`, are each followed once: an idea's title
 * (`open-listed-idea` `open`) and New idea (`open-idea-create` `open`, in `WorkLayout`'s head,
 * tested for 0, 1 and 2 chosen projects). The page each leaves for is its own spec's: its reads
 * are answered with an error (`leftFor`).
 *
 * The tree view (qits-2820) is switched on from the page's gear, as a reader does: it reads the
 * list with the archived ones, answered with the same recording (it holds none archived), and nests
 * "Share the build cache" under the idea enabling it, "Faster builds". Filtered to planned, the
 * queued enabler stays above its child, dimmed.
 */
describe('WorkIdeasPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    localStorage.removeItem(IDEAS_VIEW_KEY);
    await page.viewport(800, 600);
  });

  /** The Ideas tab narrowed to the recorded project ("a project exists"). */
  async function open() {
    await page.viewport(1140, 900);
    return openRoute((project) => `/work/ideas?project=${project.slug}`);
  }

  /** The list read: the generated client writes its query into the URL. */
  const listRead = () =>
    http.expectOne((req) => req.urlWithParams.split('?')[0] === '/projects/api/ideas');

  it.each(['list', 'shell menus'])('lists the ideas with their status (%s)', async (picture) => {
    const opened = await open();
    listRead().flush(await goldenMaster(IDEAS, 'listIdeas'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('Share the build cache');
    // Both recorded ideas are rankable (QUEUED, PLANNED, neither archived): each has a handle.
    await expect.element(view.getByRole('button', { name: 'Move Faster builds' })).toBeVisible();
    await expect
      .element(view.getByRole('button', { name: 'Move Share the build cache' }))
      .toBeVisible();
    if (picture === 'list') {
      await expect
        .element(page.elementLocator(opened.frame))
        .toMatchScreenshot('list', { kind: 'DATA' });
    }
    if (picture === 'shell menus') {
      await shootShellMenus(opened, 'list');
    }
  });

  /** The page with the recorded list, narrowed to `status`. */
  async function narrowed(status: string) {
    const opened = await open();
    listRead().flush(await goldenMaster(IDEAS, 'listIdeas'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: status, exact: true }).click();
    await commands.parkPointer();
    await opened.settled();
    return page.elementLocator(opened.frame);
  }

  it.each(['planned', 'queued'])('narrows the list to %s ideas', async (status) => {
    const frame = await narrowed(status);
    await expect.element(frame).toMatchScreenshot(`status-${status}`, { kind: 'DATA' });
  });

  it('says so when no idea is done', async () => {
    const frame = await narrowed('done');
    await expect.element(frame).toMatchTextContent('No done ideas.');
    await expect.element(frame).toMatchScreenshot('status-done', { kind: 'NO_DATA' });
  });

  it('opens the view settings from the gear', async () => {
    const opened = await open();
    listRead().flush(await goldenMaster(IDEAS, 'listIdeas'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Ideas view settings' }).click();
    await commands.parkPointer();
    await expect.element(view.getByRole('radio', { name: 'Tree' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('view-settings', { kind: 'DATA' });
  });

  /** The page with the recorded list, switched to the tree view from its gear. */
  async function inTree() {
    const opened = await open();
    listRead().flush(await goldenMaster(IDEAS, 'listIdeas'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Ideas view settings' }).click();
    await view.getByRole('radio', { name: 'Tree' }).click();
    await userEvent.keyboard('{Escape}');
    const read = listRead();
    expect(
      new URL(read.request.urlWithParams, 'http://localhost').searchParams.get('archived'),
    ).toBe('true');
    read.flush(await goldenMaster(IDEAS, 'listIdeas'));
    await opened.settled();
    return { opened, view };
  }

  it('nests an enabled idea under the idea enabling it, in the tree view', async () => {
    const { opened, view } = await inTree();
    const children = view.getByRole('list', { name: 'Enabled by Faster builds' });
    await expect.element(children).toMatchTextContent('Share the build cache');
    await expect
      .element(view.getByRole('button', { name: 'Collapse Faster builds' }))
      .toHaveAttribute('aria-expanded', 'true');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('tree', { kind: 'DATA' });
  });

  it('shows a filtered-out enabler dimmed above its shown child, in the tree view', async () => {
    const { opened, view } = await inTree();
    await view.getByRole('button', { name: 'planned' }).click();
    await opened.settled();
    await expect
      .element(view.getByRole('list', { name: 'Enabled by Faster builds' }))
      .toMatchTextContent('Share the build cache');
    expect(opened.page.querySelector('[data-dimmed]')?.textContent).toContain('Faster builds');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('tree-filtered', { kind: 'DATA' });
  });

  /**
   * Lets the navigation an exit started finish, and answers every read the page it left for makes
   * with a 404 (an error answer is only a status): that page is its own spec's (`idle()`, not
   * `settled()`, qits-2056). Answers in rounds, until a round leaves nothing open.
   */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
  }

  /** The outcomes the test reached, as their marks name them. */
  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  /** The page with the recorded list. */
  async function listed() {
    const opened = await open();
    const list = await goldenMaster(IDEAS, 'listIdeas');
    listRead().flush(list);
    await opened.settled();
    return { opened, list, view: page.elementLocator(opened.page) };
  }

  /** The Ideas tab for `projects`, none for all: one request whatever is chosen (qits-6072). */
  async function merged(projects: readonly string[]) {
    const opened = await openRoute(`/work/ideas${asking(projects)}`, {
      projects: TWO_PROJECTS,
    });
    const read = listRead();
    const query = new URLSearchParams(read.request.urlWithParams.split('?')[1] ?? '');
    expect(query.getAll('project')).toEqual(projects);
    read.flush(await mergedIdeasAnswer(projects));
    await opened.settled();
    return opened;
  }

  it('open-listed-idea open: an idea’s title opens its page', async () => {
    const { opened, list, view } = await listed();
    const idea = list.ideas.find((i: { title: string }) => i.title === 'Share the build cache');
    await view.getByRole('link', { name: 'Share the build cache' }).click();
    await leftFor(opened);
    expect(reached()).toEqual(['open-listed-idea:open']);
    expect(TestBed.inject(Router).url).toBe(`/work/ideas/detail/${idea.qualifiedId}`);
  });

  it.each(CHOICES)(
    'open-idea-create open: New idea opens a project’s form, $chosen chosen',
    async ({ chosen, projects }) => {
      await page.viewport(1140, 900);
      const opened = await merged(projects);
      const create = page.elementLocator(opened.frame.querySelector('app-new-idea')!);
      if (chosen === 'one') {
        await create.getByRole('link', { name: 'New idea' }).click();
      } else {
        await create.getByRole('button', { name: 'New idea' }).click();
        const panel = create.getByRole('region', { name: 'Project of the new idea' });
        await expect.element(panel).toBeVisible();
        if (chosen === 'none') {
          await expect
            .element(page.elementLocator(opened.frame))
            .toMatchScreenshot('new-idea-project', { kind: 'DATA' });
        }
        await panel.getByRole('link', { name: 'telemetry' }).click();
      }
      await leftFor(opened);
      expect(TestBed.inject(Router).url).toBe(`/projects/${OTHER}/ideas/create`);
      expect(reached()).toEqual(['open-idea-create:open']);
    },
  );

  it.each(CHOICES)(
    'lists ideas of $chosen of the projects in one request, with project tags unless one is chosen',
    async ({ projects, summary }) => {
      await page.viewport(1140, 900);
      const opened = await merged(projects);
      const layout = page.elementLocator(opened.frame);
      await expect
        .element(layout.getByRole('button', { name: `Project: ${summary}`, exact: true }).first())
        .toBeVisible();
      const rows = [...opened.page.querySelectorAll('ul[aria-label=Ideas] > li')];
      expect(rows).toHaveLength(projects.length === 1 ? 2 : 4);
      const tags = [...opened.page.querySelectorAll('app-project-tag')];
      expect(tags.some((tag) => tag.textContent?.includes(OTHER) && tag.checkVisibility())).toBe(
        projects.length !== 1,
      );
    },
  );

  it.each(CHOICES)(
    'fits a 390px phone with filter and New idea visible and no horizontal overflow, $chosen chosen',
    async ({ projects, summary }) => {
      await page.viewport(390, 844);
      const opened = await merged(projects);
      const layout = page.elementLocator(opened.frame);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      const filter = layout.getByRole('button', { name: `Project: ${summary}`, exact: true });
      const create = opened.frame.querySelector('app-new-idea')!;
      for (const element of [filter.first().element(), create]) {
        const box = element.getBoundingClientRect();
        expect(box.width).toBeGreaterThan(0);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(window.innerWidth);
      }
    },
  );

  it('says when an unknown project is asked and reads no ideas', async () => {
    await page.viewport(1140, 900);
    const opened = await openRoute('/work/ideas?project=nowhere', { projects: TWO_PROJECTS });
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchTextContent('There is no project “nowhere”.');
    http.expectNone((req) => req.urlWithParams.split('?')[0] === '/projects/api/ideas');
  });

  it('shows tree view across two projects with project tags', async () => {
    await page.viewport(1140, 900);
    const opened = await merged([]);
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Ideas view settings' }).click();
    await view.getByRole('radio', { name: 'Tree' }).click();
    await userEvent.keyboard('{Escape}');
    const read = listRead();
    expect(
      new URL(read.request.urlWithParams, 'http://localhost').searchParams.get('archived'),
    ).toBe('true');
    read.flush(await mergedIdeasAnswer([]));
    await opened.settled();
    const roots = [...opened.page.querySelectorAll('ul[aria-label=Ideas] > li > div')];
    expect(roots).toHaveLength(2);
    const tags = [...opened.page.querySelectorAll('app-project-tag')];
    expect(tags.some((tag) => tag.textContent?.includes(OWN) && tag.checkVisibility())).toBe(true);
    expect(tags.some((tag) => tag.textContent?.includes(OTHER) && tag.checkVisibility())).toBe(
      true,
    );
  });

  it('opens an idea of the second project and navigates back without losing the filter', async () => {
    await page.viewport(1140, 900);
    const opened = await merged([OWN, OTHER]);
    const link = opened.page.querySelector<HTMLAnchorElement>(
      `a[href="/work/ideas/detail/${OTHER}-i-1"]`,
    )!;
    expect(link).not.toBeNull();
    link.click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(`/work/ideas/detail/${OTHER}-i-1`);
    // The sidebar keeps the chosen projects while viewing the idea.
    const ideasNav = opened.frame.querySelector<HTMLAnchorElement>(
      '#layout-nav a[href^="/work/ideas"]',
    );
    expect(ideasNav?.getAttribute('href')).toBe(`/work/ideas${asking([OWN, OTHER])}`);
    TestBed.inject(Router).setUpLocationChangeListener();
    TestBed.inject(Location).back();
    await expect.poll(() => TestBed.inject(Router).url).toBe(`/work/ideas${asking([OWN, OTHER])}`);
    await leftFor(opened);
  });

  it('preserves the chosen projects when switching Work tabs from Ideas', async () => {
    await page.viewport(1140, 900);
    const opened = await merged([OWN, OTHER]);
    const schedule = page
      .elementLocator(opened.frame)
      .getByRole('navigation', { name: 'Work' })
      .getByRole('link', { name: 'Schedule' });
    await schedule.click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(`/work/schedule${asking([OWN, OTHER])}`);
  });

  it.each(['loading', 'error'])(
    'marks the page as loading, then says it failed, with Retry (%s)',
    async (picture) => {
      const opened = await open();
      const read = listRead();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' })).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      read.flush(null, { status: 500, statusText: 'Server Error' });
      await opened.settled();
      await expect.element(view.getByRole('button', { name: 'Retry' })).toBeVisible();
      if (picture === 'error') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('error', { kind: 'ERROR' });
      }
    },
  );
});
