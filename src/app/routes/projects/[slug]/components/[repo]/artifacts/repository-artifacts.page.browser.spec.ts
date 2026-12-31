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

const RELEASED = 'released artifacts, some behind';
const CATALOG = 'a docs catalog naming contract repositories';
/** A few days after the recorded releases, so "how long ago" is stable. */
const NOW = new Date('2026-01-20T00:00:00Z');

/**
 * Screenshots of a repository's Artifacts page (qits-2492) inside the shell, with the repository
 * sidebar open: `contract-service`'s artifacts from qits-maintenance's "released artifacts, some
 * behind" and its docs site from qits-artifacts' "a docs catalog naming contract repositories".
 * The sidebar's entries and its way back are followed once each. The same recordings give
 * `contract-frontend`'s npm package and `contract-daemon`'s daemon (`frontend`, `daemon`): this
 * page reads no repository rows, so it shows them where the repository's page cannot (no githost
 * recording holds a frontend or a daemon, qits-3387).
 */
describe('RepositoryArtifactsPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    vi.useRealTimers();
    await page.viewport(800, 600);
  });

  async function render(repo = 'contract-service'): Promise<OpenedRoute> {
    await page.viewport(1140, 900);
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/components/${repo}/artifacts`,
    );
    http
      .expectOne('/maintenance/api/artifacts')
      .flush(await goldenMaster(RELEASED, 'listArtifacts', 'qits-maintenance'));
    http
      .expectOne('/artifacts/docs/docs')
      .flush(await goldenMaster(CATALOG, 'listDocsSites', 'qits-artifacts'));
    await opened.settled();
    return opened;
  }

  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const pending = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of pending) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = pending.length ? 0 : quiet + 1;
    }
  }

  const sidebar = () => page.getByRole('navigation', { name: 'qits' });
  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it.each(['populated', 'shell menus'])(
    'lists what the repository publishes, with the repository sidebar open (%s)',
    async (picture) => {
      const opened = await render();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('heading', { level: 1 })).toHaveTextContent('Artifacts');
      await expect.element(view.getByRole('link', { name: 'qits/contract-service' })).toBeVisible();
      await expect
        .element(view.getByRole('link', { name: '@contracts/contract-service' }))
        .toBeVisible();
      const entries = sidebar().getByRole('list', { name: 'Repository' }).getByRole('link');
      expect(entries.elements().map((a) => a.textContent?.trim())).toEqual([
        '← Components',
        'Overview',
        'Code',
        'Commits',
        'Artifacts',
        'Docs',
        'Contracts',
        'Entities',
        'UI builder',
        'Release requests',
        'Feature parity',
        'Depends on',
        'Dependents',
      ]);
      await expect
        .element(sidebar().getByRole('link', { name: 'Artifacts' }))
        .toHaveAttribute('aria-current', 'page');
      await expect
        .element(sidebar().getByRole('link', { name: 'Overview' }))
        .not.toHaveAttribute('aria-current');
      // The project's sections are not rendered while a repository is open.
      expect(sidebar().getByRole('link', { name: 'Events', exact: true }).query()).toBeNull();
      if (picture === 'populated') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('populated', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'populated');
      }
    },
  );

  it('lists a frontend’s npm package and its routes site', async () => {
    const opened = await render('contract-frontend');
    const view = page.elementLocator(opened.page);
    await expect
      .element(view.getByRole('link', { name: '@qits/contract-ui' }))
      .toHaveAttribute(
        'href',
        `/projects/${opened.project.slug}/components/contract-frontend/artifacts/npm/packages/@qits%2Fcontract-ui`,
      );
    await expect
      .element(view.getByRole('link', { name: '@routes/contract-frontend' }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('frontend', { kind: 'DATA' });
  });

  it('lists a daemon’s daemon artifact', async () => {
    const opened = await render('contract-daemon');
    await expect
      .element(
        page
          .elementLocator(opened.page)
          .getByRole('link', { name: 'contract-daemon', exact: true }),
      )
      .toHaveAttribute(
        'href',
        `/projects/${opened.project.slug}/components/contract-daemon/artifacts/daemons/daemons/contract-daemon`,
      );
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('daemon', { kind: 'DATA' });
  });

  it.each([
    [
      'contract-frontend',
      '@qits/contract-ui',
      'npm',
      '/artifacts/npm/packages/@qits%2Fcontract-ui',
    ],
    ['contract-daemon', 'contract-daemon', 'daemon', '/artifacts/daemons/daemons/contract-daemon'],
  ])(
    'open-repository-artifact: %s’s %s opens its page below the repository (%s)',
    async (repo, name, key, to) => {
      const opened = await render(repo);
      await userEvent.click(
        page.elementLocator(opened.page).getByRole('link', { name, exact: true }),
      );
      await leftFor(opened);
      expect(TestBed.inject(Router).url).toBe(
        `/projects/${opened.project.slug}/components/${repo}${to}`,
      );
      expect(reached()).toEqual([`open-repository-artifact:${key}`]);
    },
  );

  it('open-sidebar-repository-page overview: Overview opens the repository’s page', async () => {
    const opened = await render();
    await userEvent.click(sidebar().getByRole('link', { name: 'Overview' }));
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/contract-service`,
    );
    expect(reached()).toEqual(['open-sidebar-repository-page:overview']);
  });

  it('open-sidebar-repository-page releaseRequests: Release requests opens the repository’s list', async () => {
    const opened = await render();
    await userEvent.click(sidebar().getByRole('link', { name: 'Release requests' }));
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/contract-service/release-requests`,
    );
    expect(reached()).toEqual(['open-sidebar-repository-page:releaseRequests']);
  });

  it('leave-sidebar-repository components: “← Components” goes back to the project', async () => {
    const opened = await render();
    await userEvent.click(sidebar().getByRole('link', { name: '← Components' }));
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(`/projects/${opened.project.slug}/components`);
    expect(reached()).toEqual(['leave-sidebar-repository:components']);
    await expect
      .element(sidebar().getByRole('link', { name: 'Events', exact: true }))
      .toBeVisible();
  });
});
