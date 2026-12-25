import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { IDEAS_VIEW_KEY } from '$core/ideas/ideas-view';
import { goldenMaster } from '../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../testing/browser/shell-menus';

const IDEAS = 'a project with ideas';

/**
 * Screenshots of the Ideas page (epic qits-888) inside the shell (`openRoute`), answered with
 * qits-projects' recordings: "a project with ideas"' list (a queued and a planned idea). The open
 * project is "a project exists"'. Both ideas are rankable (qits-1791), so each row has a drag
 * handle on its bottom-right corner; an archived or DONE idea's missing handle is the unit spec's,
 * as no recorded list holds one.
 *
 * Its exits (epic qits-2000), shown by `list`, are each followed once: an idea's title
 * (`open-listed-idea` `open`) and New idea (`open-idea-create` `open`). The page each leaves for
 * is its own spec's: its reads are answered with an error (`leftFor`).
 *
 * The tree view (qits-2820) is switched on from the page's gear, as a reader does: it reads the
 * list with the archived ones, answered with the same recording (it holds none archived), and nests
 * "Share the build cache" under the idea enabling it, "Faster builds". Filtered to planned, the
 * queued enabler stays above its child, dimmed.
 */
describe('ProjectIdeasPage (screenshots)', () => {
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

  /** The page at `path` below the recorded project ("a project exists"). */
  async function open(path: string) {
    await page.viewport(1140, 900);
    return openRoute((project) => `/projects/${project.slug}/${path}`);
  }

  /** The list read: the generated client writes its query into the URL. */
  const listRead = () =>
    http.expectOne((req) => req.urlWithParams.startsWith('/projects/api/ideas?'));

  it.each(['list', 'shell menus'])('lists the ideas with their status (%s)', async (picture) => {
    const opened = await open('ideas');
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
    const opened = await open('ideas');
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
    const opened = await open('ideas');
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
    const opened = await open('ideas');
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
    const opened = await open('ideas');
    const list = await goldenMaster(IDEAS, 'listIdeas');
    listRead().flush(list);
    await opened.settled();
    return { opened, list, view: page.elementLocator(opened.page) };
  }

  it('open-listed-idea open: an idea’s title opens its page', async () => {
    const { opened, list, view } = await listed();
    const idea = list.ideas.find((i: { title: string }) => i.title === 'Share the build cache');
    await view.getByRole('link', { name: 'Share the build cache' }).click();
    await leftFor(opened);
    expect(reached()).toEqual(['open-listed-idea:open']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/ideas/detail/${idea.qualifiedId}`,
    );
  });

  it('open-idea-create open: New idea opens the form', async () => {
    const { opened, view } = await listed();
    await view.getByRole('button', { name: 'New idea' }).click();
    await leftFor(opened);
    expect(reached()).toEqual(['open-idea-create:open']);
    expect(TestBed.inject(Router).url).toBe(`/projects/${opened.project.slug}/ideas/create`);
  });

  it.each(['loading', 'error'])(
    'marks the page as loading, then says it failed, with Retry (%s)',
    async (picture) => {
      const opened = await open('ideas');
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
