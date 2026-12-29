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
 *
 * The tiles' facts (qits-3653) are answered from each provider's recordings: qits-githost's
 * "a repository with counted lines", qits-maintenance's "released artifacts, some behind",
 * qits-deployments' "an application running in an environment" and "the deployments of an
 * environment asked for by its name", qits-system's "a single-node swarm" and qits-release's "a project with a finalized
 * release request" (its repositories' last releases, one read for every tile, qits-4011); a tile
 * whose repository it does not name says "No release". The lines and the
 * artifacts name contract-service of "a project with repository rows", so its tile shows them; no
 * recorded release request names a recorded repository (a tile finds its release by the name) and
 * no recording's application is built from one, so no tile shows a release or a deployment (the
 * plain spec does).
 */

const WRAPPER = 'a project with a wrapper repository, asked for by its slug';
const ROWS = 'a project with repository rows, asked for by its slug';
/** qits-release's last release request of each recorded repository (qits-4011). */
const RELEASES = 'a project with a finalized release request';
/**
 * qits-release's feature parity (qits-3721): it names contract-suite-app and contract-suite-cli,
 * which no recorded repository is, so no tile shows an unmatched badge here (the plain spec does).
 */
const PARITY = 'a project whose mirrored apps released parity reports';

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

  /** The read whose path is `path`, its query aside. */
  const read = (path: string) => http.expectOne((r) => r.url.split('?')[0] === path);

  /** Answers the tiles' facts from the recordings, the tier's deployments once asked for. */
  async function answerFacts(opened: Awaited<ReturnType<typeof openRoute>>) {
    read('/githost/api/loc').flush(
      await goldenMaster('a repository with counted lines', 'listLoc', 'qits-githost'),
    );
    read('/maintenance/api/artifacts').flush(
      await goldenMaster('released artifacts, some behind', 'listArtifacts', 'qits-maintenance'),
    );
    read('/system/api/swarm/services').flush(
      await goldenMaster('a single-node swarm', 'listSwarmServices', 'qits-system'),
    );
    read('/nodes/api/services').flush(
      await goldenMaster(
        'a swarm without services, asked by an admin',
        'listServices',
        'nodes-control',
      ),
    );
    read('/maintenance/api/adoption/latest').flush(
      await goldenMaster(
        'released libraries, some adopted',
        'listLatestAdoption',
        'qits-maintenance',
      ),
    );
    read('/deployments/api/applications').flush(
      await goldenMaster(
        'an application running in an environment',
        'listApplications',
        'qits-deployments',
      ),
    );
    await opened.idle();
    read('/deployments/api/deployments').flush(
      await goldenMaster(
        'the deployments of an environment asked for by its name',
        'listDeployments',
        'qits-deployments',
      ),
    );
  }

  /** The page's one read of its repositories' last releases (qits-4011), open now. */
  const releaseRead = (opened: Awaited<ReturnType<typeof openRoute>>) =>
    read(`/release/api/projects/${opened.project.slug}/last-releases`);

  /** Answers the last releases' read with `RELEASES`' recording. */
  async function answerReleases(request: ReturnType<HttpTestingController['expectOne']>) {
    request.flush(await goldenMaster(RELEASES, 'listProjectLastReleases', 'qits-release'));
  }

  /** Answers the repositories with `state`'s recording, then the last releases' read. */
  async function answerRepositories(
    opened: Awaited<ReturnType<typeof openRoute>>,
    request: ReturnType<HttpTestingController['expectOne']>,
    state: string,
  ) {
    request.flush(await goldenMaster(state, 'listProjectRepositoryRecords', 'qits-githost'));
    await opened.idle();
    await answerReleases(releaseRead(opened));
    await answerParity(opened);
    await opened.settled();
  }

  /** Answers the tiles' parity read (qits-3721) with `PARITY`'s recording. */
  async function answerParity(opened: Awaited<ReturnType<typeof openRoute>>) {
    read(`/release/api/projects/${opened.project.slug}/parity`).flush(
      await goldenMaster(PARITY, 'getProjectParity', 'qits-release'),
    );
  }

  async function render() {
    // Tall enough for the whole tree: a screenshot shows only what is in the viewport.
    await page.viewport(1140, 1200);
    const opened = await openRoute((project) => `/projects/${project.slug}/components`);
    await answerFacts(opened);
    return {
      opened,
      request: http.expectOne(`/githost/api/projects/${opened.project.slug}/repositories`),
    };
  }

  it.each(['tree', 'shell menus'])(
    'lays the repositories out like the wrapper (%s)',
    async (picture) => {
      const { opened, request } = await render();
      await answerRepositories(opened, request, WRAPPER);
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('heading', { name: 'components/' })).toBeVisible();
      await expect.element(view.getByRole('heading', { name: 'qits-ci/' })).toBeVisible();
      await expect.element(view).toMatchTextContent('qits-ci-service');
      await expect.element(view).toMatchTextContent('contract-old-service');
      await expect.element(view).toMatchTextContent('No twin');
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

  it.each(['rows', 'rows-opened'])(
    'lists every row outside the wrapper when the project has none, a nameless one too (%s)',
    async (picture) => {
      const { opened, request } = await render();
      await answerRepositories(opened, request, ROWS);
      const view = page.elementLocator(opened.page);
      await expect.element(view).toMatchTextContent('Not in the wrapper');
      await expect.element(view).toMatchTextContent('contract-service');
      // contract-service's facts (qits-3653): its lines; the recorded release is another repository's.
      await expect.element(view).toMatchTextContent('No release');
      await expect.element(view).toMatchTextContent('loc: 0k, test: 0k');
      if (picture === 'rows') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('rows', { kind: 'DATA' });
      }
      // Its lines by language, in the tile's fold: "0k" alone reads the same without any lines.
      await view.getByRole('button', { name: 'Show more' }).last().click();
      await commands.parkPointer();
      await opened.settled();
      await expect.element(view.getByRole('rowheader', { name: 'TypeScript' })).toBeVisible();
      if (picture === 'rows-opened') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('rows-opened', { kind: 'DATA' });
      }
    },
  );

  it('shows the cards’ clone URLs, backup URLs and main branches when opened', async () => {
    const { opened, request } = await render();
    await answerRepositories(opened, request, WRAPPER);
    // Every card: the wrapper's, one in a component and one outside the wrapper are drawn apart.
    const more = page.elementLocator(opened.page).getByRole('button', { name: 'Show more' });
    while (more.elements().length) await more.first().click();
    // A click scrolls its button into view: back to the top, so the page's heading shows.
    opened.page.closest('main')?.scrollTo(0, 0);
    window.scrollTo(0, 0);
    // The pointer stays on the button after the click; its hover colour would vary the screenshot.
    await commands.parkPointer();
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('https://githost.example.test/git/');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('opened', { kind: 'DATA' });
  });

  it('shows each tile’s release loading until the last releases are read, then “No release” (qits-4011)', async () => {
    const { opened, request } = await render();
    request.flush(await goldenMaster(WRAPPER, 'listProjectRepositoryRecords', 'qits-githost'));
    await opened.idle();
    const releases = releaseRead(opened);
    const view = page.elementLocator(opened.page);
    const frame = page.elementLocator(opened.frame);
    // No tile reads as "no release" while its read is open: a spinner, and no dash.
    await expect
      .element(view.getByRole('img', { name: 'Loading the release' }).first())
      .toBeVisible();
    await expect.element(view).not.toMatchTextContent('No release');
    await expect.element(frame).toMatchScreenshot('release-loading', { kind: 'PENDING' });
    await answerReleases(releases);
    // The parity names no recorded repository: no tile shows an unmatched badge either.
    await answerParity(opened);
    await opened.settled();
    // Answered: no spinner left (a hidden one is no image), and a tile without one says so.
    await expect
      .element(view.getByRole('img', { name: 'Loading the release' }).first())
      .not.toBeInTheDocument();
    await expect.element(view).toMatchTextContent('No release');
  });

  it.each(['loading', 'error'])(
    'marks the page as loading, then as failed to load (%s)',
    async (picture) => {
      const { opened, request } = await render();
      const view = page.elementLocator(opened.page);
      const frame = page.elementLocator(opened.frame);
      await expect.element(view.getByRole('img', { name: 'Loading' })).toBeVisible();
      if (picture === 'loading') {
        await expect.element(frame).toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      request.flush(null, { status: 500, statusText: 'Server Error' });
      await answerReleases(releaseRead(opened));
      await answerParity(opened);
      await opened.settled();
      await expect.element(view.getByRole('img', { name: 'Failed to load' })).toBeVisible();
      if (picture === 'error') {
        await expect.element(frame).toMatchScreenshot('error', { kind: 'ERROR' });
      }
    },
  );

  it('open-repository page: a card’s name opens the repository’s page (qits-2478)', async () => {
    const { opened, request } = await render();
    await answerRepositories(opened, request, ROWS);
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
    await answerRepositories(opened, request, WRAPPER);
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
