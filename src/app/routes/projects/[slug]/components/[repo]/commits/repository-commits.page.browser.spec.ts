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

const REPOSITORIES = 'a project with repository rows, asked for by its slug';
const BRANCHES = 'a repository with a side branch, asked for by its name';
/** qits-githost's recording of a side branch's commits (`?branch=feature/contract`). */
const COMMITS = 'a repository with a branch off main, asked for by its name';
const BRANCH = 'feature/contract';
const REPO = 'contract-service';

/**
 * Screenshots of a repository's Commits page (qits-3051) inside the shell (`openRoute`), every read
 * from qits-githost (qits-3387): its repositories from "a project with repository rows"
 * (`contract-service`), its branches from "a repository with a side branch", and the commits of
 * `feature/contract` from "a repository with a branch off main" (two commits not yet on `main`).
 * The project's id is the shell's: each answer is given under it.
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
    const repositories = await goldenMaster(
      REPOSITORIES,
      'listProjectRepositoryRecords',
      'qits-githost',
    );
    const opened = await openRoute(
      (project) =>
        `/projects/${project.slug}/components/${REPO}/commits?branch=${encodeURIComponent(BRANCH)}`,
    );
    http.expectOne(`/githost/api/projects/${opened.project.slug}/repositories`).flush(repositories);
    await opened.settled();
    http
      .expectOne(`/githost/api/repositories/${REPO}?project=${opened.project.slug}`)
      .flush(await goldenMaster(BRANCHES, 'getRepository', 'qits-githost'));
    await opened.settled();
    http
      .expectOne(under(`/githost/api/repositories/${REPO}/commits`))
      .flush(await goldenMaster(COMMITS, 'listBranchCommits', 'qits-githost'));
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

  it.each(['commits', 'shell menus'])(
    'lists the branch’s commits not yet on its parent (%s)',
    async (picture) => {
      const opened = await render();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('heading', { level: 1 })).toHaveTextContent('Commits');
      await expect.element(view.getByRole('combobox', { name: 'Branch' })).toHaveValue(BRANCH);
      await expect
        .element(view)
        .toMatchTextContent('2 commits on feature/contract not yet on main.');
      await expect.element(view).toMatchTextContent('feat(contract-1): branch');
      if (picture === 'commits') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('commits', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'commits');
      }
    },
  );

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
      page.elementLocator(opened.page).getByRole('link', { name: /tidy up the notes/ }),
    );
    await leftFor(opened);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/components/${REPO}/commits/0000000000000000000000000000000000000002?branch=feature%2Fcontract`,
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
      `/projects/${opened.project.slug}/components/${REPO}/code?branch=feature%2Fcontract`,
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
