import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { goldenMaster } from '../../../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../../testing/browser/shell-menus';
import {
  answerFile,
  answerTwoSiteCatalog,
  DEPENDENCY,
  GITHOST,
  INDEX,
  leftFor,
} from '../../../../../../../../testing/browser/contracts-bundles';
import { trailText } from '../../../../../../../../testing/browser/trail';

/**
 * Screenshots of a provider state's page inside the shell (`openRoute`), answered with
 * qits-artifacts' recordings as `contracts.page.browser.spec.ts` explains. No recording holds a
 * recorded response of an index, so a state with its JSON, a byte answer and an unknown slug are
 * the plain spec's (`contract-state.page.spec.ts`, against qits-projects' own published index).
 *
 * qits-githost-service's `a git project with a repository` is qits-2041's (`contracts-bundles.ts`):
 * its index from `a published contracts bundle with a golden-master index`, and the index its
 * qits-projects dependency points into from `a published contracts bundle a dependency points
 * into`; its recorded response is read from no recording, so that read is refused and the
 * operation says so. Its links are declared exits (epic qits-2000), each followed once: a
 * dependency in another repository (`open-state-dependency` `dependency`), "← All states"
 * (`leave-contract-state` `allStates`) and the frame's Contracts tab (`switch-contracts-section`
 * `contracts`). The page each leaves for is its own spec's (`leftFor`).
 */
const CONTRACTS = 'a published contracts bundle with an entity map';

describe('ContractStatePage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const open = (repo: string) =>
    openRoute(
      (project) => `/projects/${project.slug}/components/${repo}/contracts/a-project-exists`,
    );

  it('names the bundle and says so when its golden masters cannot be read', async () => {
    const opened = await open('qits-projects-service');
    http
      .expectOne('/artifacts/docs/docs')
      .flush(await goldenMaster(CONTRACTS, 'listDocsSites', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne((req) => req.url.endsWith('/artifacts/docs/docs/%40contracts%2Fqits-projects'))
      .flush(await goldenMaster(CONTRACTS, 'listDocsVersions', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne((req) => req.url.endsWith('/golden-masters%2Findex.json'))
      // A 404 is a bundle without golden masters (qits-3877); a failed read is any other error.
      .flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { name: 'Provider state' })).toBeVisible();
    await expect
      .element(view)
      .toMatchTextContent(
        'Could not read the golden masters of @contracts/qits-projects 2100.1.0.',
      );
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('unreadable-index', { kind: 'ERROR' });
  });

  it('says so when no contracts bundle is published for the repository', async () => {
    const opened = await open('contract-frontend');
    http
      .expectOne('/artifacts/docs/docs')
      .flush(await goldenMaster(CONTRACTS, 'listDocsSites', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne((req) => req.url.endsWith('/artifacts/docs/docs/%40contracts%2Fqits-projects'))
      .flush(await goldenMaster(CONTRACTS, 'listDocsVersions', 'qits-artifacts'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect
      .element(view)
      .toMatchTextContent('No contracts bundle is published for contract-frontend.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('none', { kind: 'NO_DATA' });
  });

  /** githost's `a git project with a repository`, both indexes answered, its recording refused. */
  async function withDependencies(): Promise<OpenedRoute> {
    const opened = await openRoute(
      (project) =>
        `/projects/${project.slug}/components/${GITHOST}/contracts/a-git-project-with-a-repository`,
    );
    await answerTwoSiteCatalog(opened);
    await answerFile(opened, 'qits-githost', 'golden-masters/index.json', INDEX);
    await answerFile(opened, 'qits-projects', 'golden-masters/index.json', DEPENDENCY);
    // The recorded response: no recording holds it.
    for (const request of http.match((req) => req.url.endsWith('%2FgetGitRepository.json'))) {
      request.flush(null, { status: 404, statusText: 'Not Found' });
    }
    await opened.settled();
    return opened;
  }

  /** The outcomes recorded so far, as `interaction:outcome`. */
  const fired = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it.each(['dependencies', 'shell menus'])(
    'links each dependency to its state, in its own repository (%s)',
    async (picture) => {
      const opened = await withDependencies();
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { name: 'a git project with a repository' }))
        .toBeVisible();
      await expect.element(view.getByRole('link', { name: 'a git project exists' })).toBeVisible();
      await expect
        .element(view.getByRole('link', { name: 'qits-projects: a project exists' }))
        .toBeVisible();
      await expect.element(view.getByRole('link', { name: '← All states' })).toBeVisible();
      await expect
        .element(view.getByRole('link', { name: '← All states' }))
        .not.toHaveAttribute('aria-current');
      if (picture === 'dependencies') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('dependencies', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'dependencies');
      }
    },
  );

  it('open-state-dependency dependency: a dependency opens the state in its repository', async () => {
    const opened = await withDependencies();
    const view = page.elementLocator(opened.page);
    await view.getByRole('link', { name: 'qits-projects: a project exists' }).click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(fired()).toEqual(['open-state-dependency:dependency']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/qits-projects-service/contracts/a-project-exists`,
    );
  });

  it('leave-contract-state allStates: “← All states” goes back to the list', async () => {
    const opened = await withDependencies();
    const view = page.elementLocator(opened.page);
    await view.getByRole('link', { name: '← All states' }).click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(fired()).toEqual(['leave-contract-state:allStates']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/${GITHOST}/contracts`,
    );
  });

  it('switch-contracts-section contracts: the Contracts tab opens the list', async () => {
    const opened = await withDependencies();
    const view = page.elementLocator(opened.page);
    const tab = view.getByRole('link', { name: 'Contracts', exact: true });
    await expect.element(tab).toHaveAttribute('aria-current', 'page');
    await tab.click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(fired()).toEqual(['switch-contracts-section:contracts']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/${GITHOST}/contracts`,
    );
  });

  it('names the repository’s layer in the trail, not the page: Qits › <project> › <repo> (qits-2570)', async () => {
    const opened = await withDependencies();
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect.poll(trailText).toBe(`Qits›${opened.project.name}›${GITHOST}`);
    await expect.element(breadcrumb).not.toMatchTextContent('Contracts');
    // The last crumb names the layer, not this page within it; the sidebar's highlight shows that.
    await expect
      .element(breadcrumb.getByText(GITHOST, { exact: true }).last())
      .toHaveAttribute('aria-current', 'location');
    await expect
      .element(
        page
          .getByRole('navigation', { name: 'qits' })
          .getByRole('link', { name: 'Contracts', exact: true }),
      )
      .toHaveAttribute('aria-current', 'page');
  });
});
