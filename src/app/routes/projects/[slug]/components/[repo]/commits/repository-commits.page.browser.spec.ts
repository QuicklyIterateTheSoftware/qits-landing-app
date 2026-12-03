import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../testing/browser/shell-menus';

const REPOSITORIES = 'a project with 3 repositories';
const BRANCHES = 'a repository with a side branch';
/** qits-projects' recording of a side branch's commits (`?branch=docs/approval`). */
const COMMITS = 'a release request awaiting approval';
const BRANCH = 'docs/approval';
const REPO = 'contract-service';

/**
 * Screenshots of a repository's Commits page (qits-3051) inside the shell (`openRoute`): its
 * repositories from qits-projects' "a project with 3 repositories" (`contract-service`), its
 * branches from qits-githost's "a repository with a side branch", and the commits of `docs/approval`
 * from qits-projects' "a release request awaiting approval" (one commit not yet on `main`). The
 * providers' ids are unrelated: each answer is given under the project's id of the repository.
 * Cases: the list (`commits`), the reads open (`loading`), and each outcome the page declares.
 */
describe('RepositoryCommitsPage (screenshots)', () => {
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

  /** The page of `BRANCH`'s commits, every read answered. */
  async function render(): Promise<OpenedRoute> {
    await page.viewport(1140, 900);
    const repositories = await goldenMaster(REPOSITORIES, 'listProjectRepositories');
    const id = repositories.entries.find(
      (entry: { repository?: { name?: string } }) => entry.repository?.name === REPO,
    )?.repository?.id;
    const opened = await openRoute(
      (project) =>
        `/projects/${project.slug}/components/${REPO}/commits?branch=${encodeURIComponent(BRANCH)}`,
    );
    http.expectOne(`/projects/api/projects/${opened.project.id}/repositories`).flush(repositories);
    await opened.settled();
    http
      .expectOne(`/githost/api/repositories/${id}`)
      .flush(await goldenMaster(BRANCHES, 'getRepository', 'qits-githost'));
    await opened.settled();
    http
      .expectOne(under(`/projects/api/repositories/${id}/commits`))
      .flush(await goldenMaster(COMMITS, 'listBranchCommits'));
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

  it('lists the branch’s commits not yet on its parent', async () => {
    const opened = await render();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { level: 1 })).toHaveTextContent('Commits');
    await expect.element(view.getByRole('combobox', { name: 'Branch' })).toHaveValue(BRANCH);
    await expect.element(view).toMatchTextContent('1 commit on docs/approval not yet on main.');
    await expect.element(view).toMatchTextContent('Say who approves a suite release');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('commits', { kind: 'DATA' });
    await shootShellMenus(opened, 'commits');
  });

  it('marks the page as loading', async () => {
    await page.viewport(1140, 900);
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/components/${REPO}/commits`,
    );
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('loading', { kind: 'PENDING' });
    await leftFor(opened);
  });

  it('open-repository-commit commit: a commit opens its page, remembering the branch', async () => {
    const opened = await render();
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('link', { name: /Say who approves/ }),
    );
    await leftFor(opened);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/components/${REPO}/commits/e447df8a0cabaeafedbf4c0235e013bb29697cd9?branch=docs%2Fapproval`,
    );
    expect(reached()).toEqual(['open-repository-commit:commit']);
  });

  it('open-repository-code files: Files opens the Code page at the branch', async () => {
    const opened = await render();
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('link', { name: 'Files', exact: true }),
    );
    await leftFor(opened);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/components/${REPO}/code?branch=docs%2Fapproval`,
    );
    expect(reached()).toEqual(['open-repository-code:files']);
  });

  it('pick-commits-branch branch: the Branch select lists another branch’s commits', async () => {
    const opened = await render();
    await userEvent.selectOptions(
      page.elementLocator(opened.page).getByRole('combobox', { name: 'Branch' }),
      'main',
    );
    await leftFor(opened);
    expect(url()).toBe(`/projects/${opened.project.slug}/components/${REPO}/commits?branch=main`);
    expect(reached()).toEqual(['pick-commits-branch:branch']);
  });
});
