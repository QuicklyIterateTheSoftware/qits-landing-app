import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { goldenMaster } from '../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../testing/browser/shell-menus';

/** qits-githost's recording of what it stores: two repositories, ids …01 and …02. */
const STORED = 'two repositories';
/**
 * Its recording of the same two, `…01` unreadable (qits-4766), from a later release than the pinned
 * one: the test skips itself until the pin records it and the pact holds it.
 */
const UNREADABLE = 'two repositories, one unreadable';
/** qits-githost's recording of every repository row: ids …02 and …03, so …01 is orphaned. */
const CATALOGUE = 'a project with repository rows';

/**
 * Screenshots of the orphaned repositories page (qits-3051) inside the shell (`openRoute`): what
 * qits-githost stores ("two repositories") against every repository row it holds ("a project with
 * repository rows", qits-3387). The two recordings share the id `…02` only, so `…01` is the one
 * orphan. Cases: the list (`orphans`), the orphan marked as damaged (`damaged`), the reads open (`loading`) and a failed read (`error`).
 */
describe('OrphanedRepositoriesPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  async function open(): Promise<OpenedRoute> {
    await page.viewport(1140, 900);
    return openRoute((project) => `/projects/${project.slug}/setup/orphaned-repositories`);
  }

  it.each(['orphans', 'shell menus'])(
    'lists the stored repositories no project names (%s)',
    async (picture) => {
      const opened = await open();
      const stored = await goldenMaster(STORED, 'listRepositories', 'qits-githost');
      http.expectOne('/githost/api/repositories').flush(stored);
      http
        .expectOne('/githost/api/repository-records')
        .flush(await goldenMaster(CATALOGUE, 'listRepositoryRecords', 'qits-githost'));
      await opened.settled();
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { level: 1 }))
        .toHaveTextContent('Orphaned repositories');
      await expect.element(view).toMatchTextContent('2 repositories stored, 1 of them orphaned.');
      await expect.element(view).toMatchTextContent(stored.repositories[0].id);
      if (picture === 'orphans') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('orphans', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'orphans');
      }
    },
  );

  it('marks an orphan the git host cannot read as damaged', async (context) => {
    const recorded = await goldenMaster(UNREADABLE, 'listRepositories', 'qits-githost').catch(
      () => undefined,
    );
    if (!recorded) context.skip();
    const opened = await open();
    http
      .expectOne('/githost/api/repositories')
      .flush(await goldenMaster(UNREADABLE, 'listRepositories', 'qits-githost'));
    http
      .expectOne('/githost/api/repository-records')
      .flush(await goldenMaster(CATALOGUE, 'listRepositoryRecords', 'qits-githost'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByText('Damaged', { exact: true })).toBeVisible();
    await expect.element(view).toMatchTextContent('Do not delete it as a leftover');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('damaged', { kind: 'DATA' });
  });

  it('marks the page as loading', async () => {
    const opened = await open();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('loading', { kind: 'PENDING' });
    http.expectOne('/githost/api/repositories').flush(null, { status: 500, statusText: 'Error' });
    http
      .expectOne('/githost/api/repository-records')
      .flush(null, { status: 500, statusText: 'Error' });
    await opened.settled();
  });

  it('says the stored repositories could not be read', async () => {
    const opened = await open();
    http.expectOne('/githost/api/repositories').flush(null, { status: 500, statusText: 'Error' });
    http
      .expectOne('/githost/api/repository-records')
      .flush(await goldenMaster(CATALOGUE, 'listRepositoryRecords', 'qits-githost'));
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.page))
      .toMatchTextContent('The stored repositories could not be read.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('error', { kind: 'ERROR' });
  });
});
