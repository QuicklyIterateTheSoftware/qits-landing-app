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
 * (qits-3051).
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

  it('names the project', async () => {
    const { opened, recorded, answer } = await render();
    await answer(recorded);
    // Then the page's own read of the project, by the id the list gives its slug (qits-2146).
    http
      .expectOne(`/projects/api/projects/${opened.project.id}`)
      .flush(await goldenMaster('a project exists', 'getProject'));
    await opened.settled();
    const element = page.elementLocator(opened.page);
    await expect.element(element.getByRole('heading', { name: 'Setup' })).toBeVisible();
    await expect.element(element.getByRole('heading', { name: 'Appearance' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('loaded', { kind: 'DATA' });
    await shootShellMenus(opened, 'loaded');
  });

  it('chooses the theme under Appearance, the only theme control with a project open', async () => {
    const { opened, recorded, answer } = await render();
    await answer(recorded);
    http
      .expectOne(`/projects/api/projects/${opened.project.id}`)
      .flush(await goldenMaster('a project exists', 'getProject'));
    await opened.settled();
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
      .expectOne(`/projects/api/projects/${opened.project.id}`)
      .flush(await goldenMaster('a project exists', 'getProject'));
    await opened.settled();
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
});
