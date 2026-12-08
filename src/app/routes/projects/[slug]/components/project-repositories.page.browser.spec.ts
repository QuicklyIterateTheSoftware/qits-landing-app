import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { goldenMaster } from '../../../../../testing/browser/golden-master';
import { openRoute, provideAppRoute } from '../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../testing/browser/shell-menus';

/**
 * Screenshots of the Repositories page inside the shell (`openRoute`), answered with qits-githost's
 * recordings (qits-3387): "a project with a wrapper repository" (the wrapper on top,
 * `components/qits-ci` below, and a repository the wrapper does not name) and "a project with
 * repository rows" (no wrapper; a row with no name). No githost recording holds a backup twin, so
 * every card reads "No twin": the plain spec covers the backup states. The open project is the
 * recorded one ("a project exists"), found by the URL's slug in the recorded project list.
 */

const WRAPPER = 'a project with a wrapper repository';
const ROWS = 'a project with repository rows';

describe('ProjectRepositoriesPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    // Back to the configured viewport, so the next spec file renders as it always does.
    await page.viewport(800, 600);
  });

  async function render() {
    // Tall enough for the whole tree: a screenshot shows only what is in the viewport.
    await page.viewport(1140, 1200);
    const opened = await openRoute((project) => `/projects/${project.slug}/components`);
    return {
      opened,
      request: http.expectOne(`/githost/api/projects/${opened.project.id}/repositories`),
    };
  }

  it('lays the repositories out like the wrapper', async () => {
    const { opened, request } = await render();
    request.flush(await goldenMaster(WRAPPER, 'listProjectRepositoryRecords', 'qits-githost'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { name: 'components/' })).toBeVisible();
    await expect.element(view.getByRole('heading', { name: 'qits-ci/' })).toBeVisible();
    await expect.element(view).toMatchTextContent('qits-ci-service');
    await expect.element(view).toMatchTextContent('contract-old-service');
    await expect.element(view).toMatchTextContent('No twin');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('tree', { kind: 'DATA' });
    await shootShellMenus(opened, 'tree');
  });

  it('lists every row outside the wrapper when the project has none, a nameless one too', async () => {
    const { opened, request } = await render();
    request.flush(await goldenMaster(ROWS, 'listProjectRepositoryRecords', 'qits-githost'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('Not in the wrapper');
    await expect.element(view).toMatchTextContent('contract-service');
    await expect.element(view).toMatchTextContent('Library');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('rows', { kind: 'DATA' });
  });

  it('shows a card’s clone URL, backup URL and main branch when opened', async () => {
    const { opened, request } = await render();
    request.flush(await goldenMaster(WRAPPER, 'listProjectRepositoryRecords', 'qits-githost'));
    await opened.settled();
    await page
      .elementLocator(opened.page)
      .getByRole('button', { name: 'Show more' })
      .first()
      .click();
    // The pointer stays on the button after the click; its hover colour would vary the screenshot.
    await commands.parkPointer();
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('https://githost.example.test/git/');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('opened', { kind: 'DATA' });
  });

  it('marks the page as loading, then as failed to load', async () => {
    const { opened, request } = await render();
    const view = page.elementLocator(opened.page);
    const frame = page.elementLocator(opened.frame);
    await expect.element(view.getByRole('img', { name: 'Loading' })).toBeVisible();
    await expect.element(frame).toMatchScreenshot('loading', { kind: 'PENDING' });
    request.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
    await expect.element(view.getByRole('img', { name: 'Failed to load' })).toBeVisible();
    await expect.element(frame).toMatchScreenshot('error', { kind: 'ERROR' });
  });

  it('open-repository page: a card’s name opens the repository’s page (qits-2478)', async () => {
    const { opened, request } = await render();
    request.flush(await goldenMaster(ROWS, 'listProjectRepositoryRecords', 'qits-githost'));
    await opened.settled();
    await page
      .elementLocator(opened.page)
      .getByRole('link', { name: 'contract-service', exact: true })
      .click();
    await commands.parkPointer();
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const pending = http.match(() => true).filter((r) => !r.cancelled);
      for (const r of pending) r.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = pending.length ? 0 : quiet + 1;
    }
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/contract-service`,
    );
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-repository:page',
    ]);
  });

  it('open-components-repository-create create: New repository opens the new repository form', async () => {
    const { opened, request } = await render();
    request.flush(await goldenMaster(WRAPPER, 'listProjectRepositoryRecords', 'qits-githost'));
    await opened.settled();
    await page.elementLocator(opened.page).getByRole('button', { name: 'New repository' }).click();
    await opened.settled();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/setup/create-repository`,
    );
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-components-repository-create:create',
    ]);
  });
});
