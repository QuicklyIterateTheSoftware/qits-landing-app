import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../../testing/browser/golden-master';
import { openRoute, provideAppRoute } from '../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../testing/browser/shell-menus';

/**
 * Screenshots of a project's Setup page inside the shell (`openRoute`), which names the project
 * under its heading and holds the theme's radios under Appearance (qits-2792): answered with qits-projects' recorded project list and project ("a project
 * exists"; the page reads the project by the id the list gives its slug, qits-2146), failed, and
 * for a slug that list does not hold. Under Git host, Orphaned repositories opens its page
 * (qits-3051); under Repositories, New repository opens the new repository form, and Reconcile
 * from the wrapper reports what "a project with one repository" recorded, or fails (qits-3054).
 * Below it, the repositories the wrapper does not name: none in "a project with 3 repositories"
 * (no recording holds one, so the list and its Delete are the plain spec's); under Backups, Sync
 * backups says how many backups "a project with repositories in components" scheduled (qits-3087).
 */

describe('ProjectSetupPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The page for `slug` (the recorded project's by default), with the project list requested,
   *  which is also the frame's own: left to `answer` to flush. */
  async function render(slug?: string) {
    const recorded = await goldenMaster('a project exists', 'listProjects');
    const opened = await openRoute((project) => `/projects/${slug ?? project.slug}/setup`, {
      projects: 'unanswered',
    });
    const list = http.expectOne('/projects/api/projects');
    const answer = async (
      body: object | null,
      options?: { status: number; statusText: string },
    ) => {
      list.flush(body, options);
      await opened.settled();
    };
    return { opened, recorded, list, answer };
  }

  /**
   * Answers the page's read of the project's repositories (qits-3087), for the ones its wrapper
   * does not name: "a project with 3 repositories", every one named.
   */
  async function repositoriesAnswered(opened: Awaited<ReturnType<typeof render>>['opened']) {
    http
      .expectOne(`/githost/api/projects/${opened.project.slug}/repositories`)
      .flush(
        await goldenMaster(
          'a project with repository rows, asked for by its slug',
          'listProjectRepositoryRecords',
          'qits-githost',
        ),
      );
    await opened.settled();
  }

  it.each(['loaded', 'shell menus'])('names the project (%s)', async (picture) => {
    const { opened, recorded, answer } = await render();
    await answer(recorded);
    // Then the page's own read of the project, by the id the list gives its slug (qits-2146).
    http
      .expectOne(`/projects/api/projects/${opened.project.slug}`)
      .flush(await goldenMaster('a project exists', 'getProject'));
    await opened.settled();
    await repositoriesAnswered(opened);
    const element = page.elementLocator(opened.page);
    await expect.element(element.getByRole('heading', { name: 'Setup' })).toBeVisible();
    await expect.element(element.getByRole('heading', { name: 'Appearance' })).toBeVisible();
    if (picture === 'loaded') {
      await expect
        .element(page.elementLocator(opened.frame))
        .toMatchScreenshot('loaded', { kind: 'DATA' });
    }
    if (picture === 'shell menus') {
      await shootShellMenus(opened, 'loaded');
    }
  });

  it('chooses the theme under Appearance, the only theme control with a project open', async () => {
    const { opened, recorded, answer } = await render();
    await answer(recorded);
    http
      .expectOne(`/projects/api/projects/${opened.project.slug}`)
      .flush(await goldenMaster('a project exists', 'getProject'));
    await opened.settled();
    await repositoriesAnswered(opened);
    const theme = page.elementLocator(opened.page).getByRole('group', { name: 'Theme' });
    await expect.element(theme.getByRole('radio', { name: 'System' })).toBeChecked();
    // The shell holds no other: no theme menu in the top bar, no radios in the sidebar.
    expect(opened.frame.querySelectorAll('fieldset')).toHaveLength(1);
    await userEvent.click(theme.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.dataset['theme']).toBe('dark');
    await userEvent.click(theme.getByRole('radio', { name: 'System' }));
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('offers the theme while the project cannot be read', async () => {
    const { opened, answer } = await render();
    await answer(null, { status: 500, statusText: 'Server Error' });
    await expect
      .element(page.elementLocator(opened.page).getByRole('group', { name: 'Theme' }))
      .toBeVisible();
  });

  it('shows that the project is loading', async () => {
    const { opened, list } = await render();
    const element = page.elementLocator(opened.page);
    await expect.element(element.getByRole('img', { name: 'Loading' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('loading', { kind: 'PENDING' });
    list.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
  });

  it('marks the page as failed to load when the projects could not be loaded', async () => {
    const { opened, answer } = await render();
    await answer(null, { status: 500, statusText: 'Server Error' });
    const element = page.elementLocator(opened.page);
    await expect.element(element.getByRole('img', { name: 'Failed to load' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('error', { kind: 'ERROR' });
  });

  it('marks the page as failed to load when no project has the slug', async () => {
    // qits-projects' recorded list; the URL names a slug that is not in it.
    const { opened, recorded, answer } = await render('unknown');
    await answer(recorded);
    const element = page.elementLocator(opened.page);
    await expect.element(element.getByRole('img', { name: 'Failed to load' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('unknown', { kind: 'ERROR' });
  });

  it('open-orphaned-repositories orphans: Orphaned repositories opens its page', async () => {
    const { opened, recorded, answer } = await render();
    await answer(recorded);
    http
      .expectOne(`/projects/api/projects/${opened.project.slug}`)
      .flush(await goldenMaster('a project exists', 'getProject'));
    await opened.settled();
    await repositoriesAnswered(opened);
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('link', { name: 'Orphaned repositories →' }),
    );
    for (let round = 0; round < 5; round++) {
      await opened.idle();
      for (const request of http.match(() => true).filter((r) => !r.cancelled)) {
        request.flush(null, { status: 404, statusText: 'Not Found' });
      }
    }
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/setup/orphaned-repositories`,
    );
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-orphaned-repositories:orphans',
    ]);
  });

  it('open-repository-create create: New repository opens the new repository form', async () => {
    const { opened, recorded, answer } = await render();
    await answer(recorded);
    http
      .expectOne(`/projects/api/projects/${opened.project.slug}`)
      .flush(await goldenMaster('a project exists', 'getProject'));
    await opened.settled();
    await repositoriesAnswered(opened);
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('link', { name: 'New repository →' }),
    );
    await opened.settled();
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/setup/create-repository`,
    );
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-repository-create:create',
    ]);
  });

  /** The page with the project read, ready to reconcile. */
  async function loaded() {
    await page.viewport(1140, 1200);
    const { opened, recorded, answer } = await render();
    await answer(recorded);
    http
      .expectOne(`/projects/api/projects/${opened.project.slug}`)
      .flush(await goldenMaster('a project exists', 'getProject'));
    await opened.settled();
    await repositoriesAnswered(opened);
    await page
      .elementLocator(opened.page)
      .getByRole('button', { name: 'Reconcile from the wrapper' })
      .click();
    await opened.idle();
    const reconcile = http.expectOne(
      (r) =>
        r.method === 'POST' &&
        r.url === `/githost/api/projects/${opened.project.slug}/repositories/reconcile`,
    );
    return { opened, reconcile };
  }

  it('reconcile-repositories reported: Reconcile from the wrapper reports each entry', async () => {
    const { opened, reconcile } = await loaded();
    reconcile.flush(
      await goldenMaster(
        'a project with a wrapper repository, asked for by its slug',
        'reconcileProjectRepositories',
        'qits-githost',
      ),
    );
    await opened.settled();
    const report = page.elementLocator(opened.page).getByRole('list', { name: 'Reconcile report' });
    await expect.element(report).toMatchTextContent('components/qits-ci/qits-ci-service');
    await expect.element(report).toMatchTextContent('KEPT');
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'reconcile-repositories:reported',
    ]);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('reconciled', { kind: 'DATA' });
    await page.viewport(800, 600);
  });

  it('reconcile-repositories refused: a failed reconcile says so', async () => {
    const { opened, reconcile } = await loaded();
    reconcile.flush(null, { status: 500, statusText: 'Error' });
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.page).getByRole('alert'))
      .toMatchTextContent('The reconcile failed.');
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'reconcile-repositories:refused',
    ]);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('reconcile-failed', { kind: 'ERROR' });
    await page.viewport(800, 600);
  });
  it('sync-backups: Sync backups says how many backups it scheduled', async () => {
    await page.viewport(1140, 1400);
    const { opened, recorded, answer } = await render();
    await answer(recorded);
    http
      .expectOne(`/projects/api/projects/${opened.project.slug}`)
      .flush(await goldenMaster('a project exists', 'getProject'));
    await opened.settled();
    await repositoriesAnswered(opened);
    const element = page.elementLocator(opened.page);
    await expect
      .element(element.getByText('The wrapper names every repository of this project.'))
      .toBeVisible();
    await element.getByRole('button', { name: 'Sync backups' }).click();
    await opened.idle();
    http
      .expectOne(
        (r) =>
          r.method === 'POST' &&
          r.url === `/githost/api/projects/${opened.project.slug}/repositories/backup-sync`,
      )
      .flush(
        await goldenMaster(
          "a repository with a backup twin, asked for by its project's slug",
          'backupSyncProjectRepositories',
          'qits-githost',
        ),
      );
    await opened.settled();
    await expect.element(element.getByRole('status')).toMatchTextContent(/Scheduled \d+ backup/);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('backups-scheduled', { kind: 'DATA' });
    await page.viewport(800, 600);
  });
});
