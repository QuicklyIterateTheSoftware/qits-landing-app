import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../testing/browser/shell-menus';

const REPOSITORIES = 'a project with repository rows, asked for by its slug';
const RELEASED = 'released artifacts, some behind';
const NOTHING_RELEASED = 'no released artifacts';
const CATALOG = 'a docs catalog naming contract repositories';
/** contract-service's memory-limit decision: OOM-killed at 256m, raised to 384m (qits-3831). */
const MEMORY = 'the memory-limit decision of one repository';
/** qits-release's recorded backup detail (qits-6000). */
const BACKUP = 'a component with recorded backups';
/** A few days after the recorded releases, so "how long ago" is stable. */
const NOW = new Date('2026-01-20T00:00:00Z');

/**
 * Screenshots of a repository's page (qits-2478) inside the shell (`openRoute`), at the recorded
 * project's slug, its repositories answered with qits-githost's "a project with repository rows"
 * (qits-3387: `contract-service`, a SERVICE), the artifacts with qits-maintenance's "released
 * artifacts, some behind" (whose repositories are `contract-*` names: `contract-service`
 * publishes an image and a maven client) and the docs catalog with qits-artifacts' "a docs catalog
 * naming contract repositories" (`@contracts/contract-service`). Cases: a service (`service`),
 * nothing released (`nothing`), the artifacts refused (`refused`), an unknown name (`unknown`) and
 * the reads open (`loading`). No githost recording holds a frontend or a daemon: the Artifacts
 * page's spec shows their artifacts, and the repository card's spec a frontend's UI builder link.
 * Its Memory card (qits-3831) is answered with qits-maintenance's "the memory-limit decision of one
 * repository" (contract-service, OOM-killed at 256m and raised to 384m).
 * The repositories are answered under the open project's id. The tech stack (qits-3653) comes from
 * qits-githost's "a repository with counted lines", whose counted repository is `contract-service`.
 */
describe('RepositoryPage (screenshots)', () => {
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

  /** The page of `repo`, its reads still open. */
  async function open(repo: string) {
    await page.viewport(1140, 900);
    const opened = await openRoute((project) => `/projects/${project.slug}/components/${repo}`);
    http
      .expectOne('/githost/api/loc')
      .flush(await goldenMaster('a repository with counted lines', 'listLoc', 'qits-githost'));
    return {
      opened,
      repositories: (): TestRequest =>
        http.expectOne(`/githost/api/projects/${opened.project.slug}/repositories`),
      artifacts: (): TestRequest => http.expectOne('/maintenance/api/artifacts'),
      catalog: (): TestRequest => http.expectOne('/artifacts/docs/docs'),
      memory: (): TestRequest =>
        http.expectOne((request) => request.url.split('?')[0] === '/maintenance/api/memory-limits'),
      backup: (): TestRequest =>
        http.expectOne(
          `/orchestrator/api/backups/projects/${opened.project.slug}/components/${repo}`,
        ),
    };
  }

  /** `repo`'s page with every read answered; the artifacts from `released`. */
  async function render(repo: string, released = RELEASED): Promise<OpenedRoute> {
    const reads = await open(repo);
    reads
      .repositories()
      .flush(await goldenMaster(REPOSITORIES, 'listProjectRepositoryRecords', 'qits-githost'));
    reads.artifacts().flush(await goldenMaster(released, 'listArtifacts', 'qits-maintenance'));
    reads.catalog().flush(await goldenMaster(CATALOG, 'listDocsSites', 'qits-artifacts'));
    reads.memory().flush(await goldenMaster(MEMORY, 'getMemoryLimits', 'qits-maintenance'));
    if (repo === 'no-such-repository') {
      reads.backup().flush(null, { status: 404, statusText: 'Not Found' });
    } else {
      reads.backup().flush(await goldenMaster(BACKUP, 'getComponentBackup', 'qits-orchestrator'));
    }
    await reads.opened.settled();
    return reads.opened;
  }

  /** Lets an exit's navigation finish, answering every read the next page makes with a 404. */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const pending = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of pending) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = pending.length ? 0 : quiet + 1;
    }
  }

  /** A list's rows' first link or name, in order. */
  const names = (opened: OpenedRoute, list: string) =>
    [...(opened.page.querySelector(`ul[aria-label="${list}"]`)?.querySelectorAll('li') ?? [])].map(
      (li) => li.querySelector('a, span')?.textContent?.trim(),
    );

  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it.each(['service', 'shell menus'])(
    'shows a service: its pages, its image and package, its docs site (%s)',
    async (picture) => {
      const opened = await render('contract-service');
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { level: 1 }))
        .toHaveTextContent('contract-service');
      await expect.element(view).toMatchTextContent('Service');
      await expect
        .element(view.getByLabelText('Tech stack'))
        .toMatchTextContent(/Java\s*TypeScript/);
      const pages = view.getByRole('navigation', { name: 'Repository pages' });
      await expect.element(pages.getByRole('link', { name: 'Contracts →' })).toBeVisible();
      await expect.element(pages.getByRole('link', { name: 'Entities →' })).toBeVisible();
      await expect.element(pages.getByRole('link', { name: 'Docs →' })).toBeVisible();
      expect(pages.getByRole('link', { name: 'UI builder →' }).query()).toBeNull();
      expect(names(opened, 'Published artifacts')).toEqual([
        'qits/contract-service',
        'eu.wohlben.qits:contract-service-client',
      ]);
      await expect
        .element(view.getByRole('link', { name: 'qits/contract-service' }))
        .toHaveAttribute(
          'href',
          `/projects/${opened.project.slug}/components/contract-service/artifacts/qits/images/contract-service`,
        );
      await expect
        .element(view.getByRole('link', { name: 'eu.wohlben.qits:contract-service-client' }))
        .toHaveAttribute(
          'href',
          `/projects/${opened.project.slug}/components/contract-service/artifacts/maven/maven-packages/eu.wohlben.qits:contract-service-client`,
        );
      expect(names(opened, 'Docs sites')).toEqual(['@contracts/contract-service']);
      // Its Memory card: the service's limit, ten-day working-set peak, headroom and decision.
      const memory = view.getByRole('list', { name: 'Memory limits' });
      await expect.element(memory).toMatchTextContent(/contract-service\s*Raise to 384m/);
      await expect.element(memory).toMatchTextContent(/256m/);
      await expect.element(memory).toMatchTextContent(/240 MiB/);
      await expect.element(memory).toMatchTextContent(/16\.0 MiB \(6%\)/);
      // Its Backup card (qits-6000): backed-up database, copies, excluded items with reasons, and restore test.
      await expect.element(view).toMatchTextContent('qits_release');
      await expect.element(view).toMatchTextContent('7 daily, 4 weekly');
      await expect.element(view).toMatchTextContent('public.release_step_log');
      await expect.element(view).toMatchTextContent('ephemeral step logs');
      await expect.element(view).toMatchTextContent('temporary cache rebuilt on startup');
      // The repository sidebar is open, its Overview current (qits-2492), and the trail names it.
      await expect
        .element(
          page.getByRole('navigation', { name: 'qits' }).getByRole('link', { name: 'Overview' }),
        )
        .toHaveAttribute('aria-current', 'page');
      await expect
        .element(page.getByRole('navigation', { name: 'Breadcrumb' }))
        .toMatchTextContent('contract-service');
      if (picture === 'service') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('service', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'service');
      }
    },
  );

  it('says a repository that released nothing has no artifact yet', async () => {
    const opened = await render('contract-service', NOTHING_RELEASED);
    const view = page.elementLocator(opened.page);
    await expect
      .element(view)
      .toMatchTextContent('contract-service has published no image, package or daemon yet.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('nothing', { kind: 'NO_DATA' });
  });

  it('says reading artifacts needs a staff role, and keeps the rest', async () => {
    const reads = await open('contract-service');
    reads
      .repositories()
      .flush(await goldenMaster(REPOSITORIES, 'listProjectRepositoryRecords', 'qits-githost'));
    reads.artifacts().flush(null, { status: 403, statusText: 'Forbidden' });
    reads.catalog().flush(await goldenMaster(CATALOG, 'listDocsSites', 'qits-artifacts'));
    reads.memory().flush(null, { status: 403, statusText: 'Forbidden' });
    reads.backup().flush(null, { status: 403, statusText: 'Forbidden' });
    await reads.opened.settled();
    const view = page.elementLocator(reads.opened.page);
    await expect
      .element(view.getByRole('alert'))
      .toMatchTextContent('Reading published artifacts needs a staff role');
    expect(names(reads.opened, 'Docs sites')).toEqual(['@contracts/contract-service']);
    await expect
      .element(page.elementLocator(reads.opened.frame))
      .toMatchScreenshot('refused', { kind: 'ERROR' });
  });

  it('says the project has no repository of an unknown name', async () => {
    const opened = await render('no-such-repository');
    const view = page.elementLocator(opened.page);
    await expect
      .element(view)
      .toMatchTextContent('This project has no repository no-such-repository.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('unknown', { kind: 'NO_DATA' });
  });

  it('marks the page as loading', async () => {
    const reads = await open('contract-service');
    const view = page.elementLocator(reads.opened.page);
    await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
    await expect
      .element(page.elementLocator(reads.opened.frame))
      .toMatchScreenshot('loading', { kind: 'PENDING' });
    reads
      .repositories()
      .flush(await goldenMaster(REPOSITORIES, 'listProjectRepositoryRecords', 'qits-githost'));
    reads.artifacts().flush(await goldenMaster(RELEASED, 'listArtifacts', 'qits-maintenance'));
    reads.catalog().flush(await goldenMaster(CATALOG, 'listDocsSites', 'qits-artifacts'));
    reads.memory().flush(await goldenMaster(MEMORY, 'getMemoryLimits', 'qits-maintenance'));
    reads.backup().flush(await goldenMaster(BACKUP, 'getComponentBackup', 'qits-orchestrator'));
    await reads.opened.settled();
  });

  it('open-repository-artifact image: an image opens its page below the repository', async () => {
    const opened = await render('contract-service');
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('link', { name: 'qits/contract-service' }),
    );
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/contract-service/artifacts/qits/images/contract-service`,
    );
    expect(reached()).toEqual(['open-repository-artifact:image']);
  });

  it('open-repository-artifact docsSite: a docs site opens its page below the repository', async () => {
    const opened = await render('contract-service');
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('link', { name: '@contracts/contract-service' }),
    );
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/contract-service/artifacts/docs/docs/@contracts%2Fcontract-service`,
    );
    expect(reached()).toEqual(['open-repository-artifact:docsSite']);
  });

  it('open-repository-pages contracts: Contracts opens the repository’s contracts', async () => {
    const opened = await render('contract-service');
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('link', { name: 'Contracts →' }),
    );
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/contract-service/contracts`,
    );
    expect(reached()).toEqual(['open-repository-pages:contracts']);
  });

  it.each([
    [
      'contract-service',
      'eu.wohlben.qits:contract-service-client',
      'maven',
      '/artifacts/maven/maven-packages/eu.wohlben.qits:contract-service-client',
    ],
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

  it.each([['contract-service', 'Entities →', 'open-repository-pages:entities', '/entities']])(
    '%s: “%s” opens the repository’s page (%s)',
    async (repo, label, outcome, rest) => {
      const opened = await render(repo);
      await userEvent.click(page.elementLocator(opened.page).getByRole('link', { name: label }));
      await leftFor(opened);
      expect(TestBed.inject(Router).url).toBe(
        `/projects/${opened.project.slug}/components/${repo}${rest}`,
      );
      expect(reached()).toEqual([outcome]);
    },
  );

  it('open-repository-docs repository: “Docs →” opens the repository’s Docs page', async () => {
    const opened = await render('contract-service');
    await userEvent.click(page.elementLocator(opened.page).getByRole('link', { name: 'Docs →' }));
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/contract-service/docs`,
    );
    expect(reached()).toEqual(['open-repository-docs:repository']);
  });

  it('open-repository-docs-category section: a docs category opens the Docs page at that section', async () => {
    const opened = await render('contract-service');
    await userEvent.click(
      page
        .elementLocator(opened.page)
        .getByRole('navigation', { name: 'Docs by category' })
        .getByRole('link', { name: /^Contracts/ }),
    );
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/contract-service/docs?section=contracts`,
    );
    expect(reached()).toEqual(['open-repository-docs-category:section']);
  });

  it('open-repository-memory page: “Memory page →” opens the project’s Memory page', async () => {
    const opened = await render('contract-service');
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('link', { name: 'Memory page →' }),
    );
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/observability/memory`,
    );
    expect(reached()).toEqual(['open-repository-memory:page']);
  });

  it('open-repository-memory service: “Its memory →” opens the Memory page at that service', async () => {
    const opened = await render('contract-service');
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('link', { name: 'Its memory →' }),
    );
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/observability/memory?service=contract-service`,
    );
    expect(reached()).toEqual(['open-repository-memory:service']);
  });

  it('open-repository-backups overview: “All backups →” opens the platform Backups overview', async () => {
    const opened = await render('contract-service');
    await userEvent.click(
      page.elementLocator(opened.page).getByRole('link', { name: 'All backups →' }),
    );
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe('/system/backups');
    expect(reached()).toEqual(['open-repository-backups:overview']);
  });

  it('leave-repository repositories: “← Components” goes back to the list', async () => {
    const opened = await render('contract-service');
    await page.elementLocator(opened.page).getByRole('link', { name: '← Components' }).click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(`/projects/${opened.project.slug}/components`);
    expect(reached()).toEqual(['leave-repository:repositories']);
  });
});
