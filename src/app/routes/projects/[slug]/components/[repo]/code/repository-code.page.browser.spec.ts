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
const TAGS = 'a repository with the release tag, asked for by its name';
const FILES = 'a repository with files on main, asked for by its name';
const REPO = 'contract-service';
/** The recorded file (`getRepositoryFile` in "a repository with files on main"). */
const FILE = '.config/qits/release.yml';

/**
 * Screenshots of a repository's Code page (qits-3051) inside the shell (`openRoute`), at the
 * recorded project's slug: its repositories from qits-projects' "a project with 3 repositories"
 * (`contract-service`), and from qits-githost, by that repository's id, its branches ("a
 * repository with a side branch": `main` and `maintenance/contract`), its tags ("a repository with
 * the release tag") and its tree and one file at `main` ("a repository with files on main"). The
 * providers' ids are unrelated: the git host's answers are given under the project's id of the
 * repository. Cases: the tree (`tree`), a file with a line marked (`file`), a rev that does not
 * exist (`missing-rev`), an unknown name (`unknown`) and the reads open (`loading`); and each
 * outcome the page declares.
 */
describe('RepositoryCodePage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /** The git host's address of `REPO`, by its name; the project's slug is its `?project=`. */
  const base = `/githost/api/repositories/${REPO}`;
  const inProject = (opened: OpenedRoute) => `?project=${opened.project.slug}`;

  const under = (url: string) => (request: HttpRequest<unknown>) => request.url.startsWith(url);

  /** The page at `query`, its repositories, branches and tags answered. */
  async function open(query = '', repo = REPO) {
    await page.viewport(1140, 900);
    const repositories = await goldenMaster(
      REPOSITORIES,
      'listProjectRepositoryRecords',
      'qits-githost',
    );
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/components/${repo}/code${query}`,
    );
    http.expectOne(`/githost/api/projects/${opened.project.slug}/repositories`).flush(repositories);
    await opened.settled();
    return { opened };
  }

  /** The page at `query` with the branches, tags and tree answered. */
  async function render(query = ''): Promise<{ opened: OpenedRoute }> {
    const { opened } = await open(query);
    http
      .expectOne(`${base}${inProject(opened)}`)
      .flush(await goldenMaster(BRANCHES, 'getRepository', 'qits-githost'));
    http
      .expectOne(`${base}/tags${inProject(opened)}`)
      .flush(await goldenMaster(TAGS, 'listTags', 'qits-githost'));
    await opened.settled();
    http
      .expectOne(under(`${base}/tree`))
      .flush(await goldenMaster(FILES, 'getRepositoryTree', 'qits-githost'));
    await opened.settled();
    return { opened };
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
  const sidebar = () => page.getByRole('navigation', { name: 'qits' });

  it.each(['tree', 'shell menus'])(
    'shows the tree at the default branch, with the branches and tags to pick (%s)',
    async (picture) => {
      const { opened } = await render();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('heading', { level: 1 })).toHaveTextContent('Code');
      await expect.element(view.getByRole('combobox', { name: 'Rev' })).toHaveValue('branch:main');
      await expect.element(view.getByRole('tree', { name: 'Repository files' })).toBeVisible();
      await expect.element(view.getByRole('button', { name: 'README.md' })).toBeVisible();
      await expect.element(view).toMatchTextContent('Choose a file to see its contents.');
      await expect
        .element(sidebar().getByRole('link', { name: 'Code', exact: true }))
        .toHaveAttribute('aria-current', 'page');
      if (picture === 'tree') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('tree', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'tree');
      }
    },
  );

  it('shows a file with its marked lines, its directory open', async () => {
    const { opened } = await render(`?path=${encodeURIComponent(FILE)}&lines=1`);
    http
      .expectOne(under(`${base}/file`))
      .flush(await goldenMaster(FILES, 'getRepositoryFile', 'qits-githost'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { name: FILE })).toBeVisible();
    await expect.element(view).toMatchTextContent('archetype: java-service');
    expect(opened.page.querySelector('[data-line="1"]')?.className).toContain('bg-warning-soft');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('file', { kind: 'DATA' });
  });

  it('says a rev that does not exist, with a way to the default branch', async () => {
    const { opened } = await open('?branch=gone');
    http
      .expectOne(`${base}${inProject(opened)}`)
      .flush(await goldenMaster(BRANCHES, 'getRepository', 'qits-githost'));
    http
      .expectOne(`${base}/tags${inProject(opened)}`)
      .flush(await goldenMaster(TAGS, 'listTags', 'qits-githost'));
    await opened.settled();
    http.expectOne(under(`${base}/tree`)).flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('alert')).toMatchTextContent('There is no gone');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('missing-rev', { kind: 'ERROR' });
    await view.getByRole('button', { name: 'Go to the default branch' }).click();
    await leftFor(opened);
    expect(url()).toBe(`/projects/${opened.project.slug}/components/${REPO}/code`);
    expect(reached()).toEqual(['pick-code-rev:rev']);
  });

  it('says the project has no repository of an unknown name', async () => {
    const { opened } = await open('', 'no-such-repository');
    const view = page.elementLocator(opened.page);
    await expect
      .element(view)
      .toMatchTextContent('This project has no repository no-such-repository.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('unknown', { kind: 'NO_DATA' });
  });

  it('marks the page as loading', async () => {
    await page.viewport(1140, 900);
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/components/${REPO}/code`,
    );
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('loading', { kind: 'PENDING' });
    http
      .expectOne(`/githost/api/projects/${opened.project.slug}/repositories`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    await leftFor(opened);
  });

  it('pick-code-rev rev: the Rev select shows the tree at another branch', async () => {
    const { opened } = await render();
    await userEvent.selectOptions(
      page.elementLocator(opened.page).getByRole('combobox', { name: 'Rev' }),
      'branch:maintenance/contract',
    );
    await leftFor(opened);
    expect(url()).toBe(
      `/projects/${opened.project.slug}/components/${REPO}/code?branch=maintenance%2Fcontract`,
    );
    expect(reached()).toEqual(['pick-code-rev:rev']);
  });

  it('open-code-file file: a file in the tree opens it at the same rev', async () => {
    const { opened } = await render();
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('button', { name: 'README.md' }),
    );
    await leftFor(opened);
    expect(url()).toBe(`/projects/${opened.project.slug}/components/${REPO}/code?path=README.md`);
    expect(reached()).toEqual(['open-code-file:file']);
  });

  it('open-repository-commits commits: Commits opens the branch’s commits', async () => {
    const { opened } = await render();
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('link', { name: 'Commits', exact: true }),
    );
    await leftFor(opened);
    expect(url()).toBe(`/projects/${opened.project.slug}/components/${REPO}/commits?branch=main`);
    expect(reached()).toEqual(['open-repository-commits:commits']);
  });
});
