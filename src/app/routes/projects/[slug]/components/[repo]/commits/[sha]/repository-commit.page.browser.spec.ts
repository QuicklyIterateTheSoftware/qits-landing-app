import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../../testing/browser/shell-menus';

const REPOSITORIES = 'a project with repository rows, asked for by its slug';
/** qits-githost's recording of one commit's files and patch. */
const COMMIT = 'a repository with a branch off main, asked for by its name';
const SHA = '0000000000000000000000000000000000000001';
const REPO = 'contract-service';

/**
 * Screenshots of one commit's page (qits-3051) inside the shell (`openRoute`), every read from
 * qits-githost (qits-3387): the repositories from "a project with repository rows"
 * (`contract-service`), and the commit's files and the first file's patch from "a repository with
 * a branch off main" (its commit changes `pom.xml` and adds `src/Feature.java`), given under the
 * shell project's id. Cases: the commit (`commit`),
 * the reads open (`loading`), and each outcome the page declares.
 */
describe('RepositoryCommitPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  const under = (url: string) => (request: HttpRequest<unknown>) => request.url.startsWith(url);

  /** The commit's page, every read answered. */
  async function render(query = ''): Promise<OpenedRoute> {
    await page.viewport(1140, 900);
    const repositories = await goldenMaster(
      REPOSITORIES,
      'listProjectRepositoryRecords',
      'qits-githost',
    );
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/components/${REPO}/commits/${SHA}${query}`,
    );
    http.expectOne(`/githost/api/projects/${opened.project.slug}/repositories`).flush(repositories);
    await opened.settled();
    const commit = `/githost/api/repositories/${REPO}/commits/${SHA}`;
    http
      .expectOne(`${commit}/changes?project=${opened.project.slug}`)
      .flush(await goldenMaster(COMMIT, 'listCommitChanges', 'qits-githost'));
    await opened.settled();
    http
      .expectOne(under(`${commit}/diff`))
      .flush(await goldenMaster(COMMIT, 'getCommitFileDiff', 'qits-githost'));
    await opened.settled();
    return opened;
  }

  /** Lets a navigation finish, answering every read the next page makes with a 404. */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const pending = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of pending) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = pending.length ? 0 : quiet + 1;
    }
  }

  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);
  const url = () => TestBed.inject(Router).url;

  it.each(['commit', 'shell menus'])(
    'shows the files the commit changes and the chosen file’s patch (%s)',
    async (picture) => {
      const opened = await render();
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { level: 1 }))
        .toHaveTextContent(`Commit ${SHA.slice(0, 10)}`);
      await expect.element(view).toMatchTextContent('src/Feature.java');
      if (picture === 'commit') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('commit', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'commit');
      }
    },
  );

  it('marks the page as loading', async () => {
    await page.viewport(1140, 900);
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/components/${REPO}/commits/${SHA}`,
    );
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('loading', { kind: 'PENDING' });
    await leftFor(opened);
  });

  it('open-repository-commits commits: Commits goes back to the branch the reader came from', async () => {
    const opened = await render('?branch=main');
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('link', { name: 'Commits', exact: true }),
    );
    await leftFor(opened);
    expect(url()).toBe(`/projects/${opened.project.slug}/components/${REPO}/commits?branch=main`);
    expect(reached()).toEqual(['open-repository-commits:commits']);
  });

  it('open-repository-code commit: Browse this commit opens the Code page at the commit', async () => {
    const opened = await render();
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('link', { name: 'Browse this commit' }),
    );
    await leftFor(opened);
    expect(url()).toBe(`/projects/${opened.project.slug}/components/${REPO}/code?commit=${SHA}`);
    expect(reached()).toEqual(['open-repository-code:commit']);
  });
});
