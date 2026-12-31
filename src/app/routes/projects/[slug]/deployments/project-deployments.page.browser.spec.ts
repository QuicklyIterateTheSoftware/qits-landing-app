import type { TestRequest } from '@angular/common/http/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { openRoute, provideAppRoute } from '../../../../../testing/browser/app-route';
import { leftFor } from '../../../../../testing/browser/contracts-bundles';
import {
  deploymentGraphAppsAnswer,
  deploymentGraphEmptyAppsAnswer,
  deploymentGraphHomesAnswer,
  deploymentGraphPactEdgesAnswer,
  deploymentGraphServicesAnswer,
  deploymentGraphTierAnswer,
} from '../../../../../testing/browser/deployment-graph';
import { shootShellMenus } from '../../../../../testing/browser/shell-menus';
import { provideTestPlatformOrigins } from '../../../../../testing/platform-origins';

/**
 * Browser & screenshot specs for the Project Deployments graph page (`/projects/:slug/deployments`,
 * qits-6077): default zero-edge tile grid, tile selection with directed Pact edges (dependents,
 * dependees, bidirectional pairs, external/non-deployed links, no-edges note), deselection
 * (re-click, Escape, Clear selection, empty grid background), keyboard selection, tile link
 * navigation, empty project, loading, 403 refusal, partial API errors, 390px phone viewport and
 * dark theme.
 */
describe('ProjectDeploymentsPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideAppRoute(),
        provideTestPlatformOrigins({}, { idp: 'https://idp.qits.example.test' }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    document.documentElement.removeAttribute('data-theme');
    http.verify();
    await page.viewport(800, 600);
  });

  const matching = (path: string): TestRequest[] =>
    http.match((req) => req.urlWithParams.split('?')[0] === path).filter((req) => !req.cancelled);

  async function render(width = 1200, height = 900) {
    await page.viewport(width, height);
    const opened = await openRoute((project) => `/projects/${project.slug}/deployments`);
    return { opened, view: page.elementLocator(opened.page) };
  }

  async function answered(
    opts: {
      width?: number;
      height?: number;
      empty?: boolean;
      pactError?: number;
      homesError?: number;
      servicesError?: number;
    } = {},
  ) {
    const rendered = await render(opts.width ?? 1200, opts.height ?? 900);
    const slug = rendered.opened.project.slug;

    const [appsReq] = matching('/deployments/api/applications');
    const [homesReq] = matching('/deployments/api/service-homes');
    const [servicesReq] = matching('/nodes/api/services');
    const [pactReq] = matching('/maintenance/api/pact-edges');

    appsReq?.flush(
      opts.empty ? await deploymentGraphEmptyAppsAnswer() : await deploymentGraphAppsAnswer(slug),
    );
    if (opts.homesError) {
      homesReq?.flush(null, { status: opts.homesError, statusText: 'Error' });
    } else {
      homesReq?.flush(await deploymentGraphHomesAnswer());
    }
    if (opts.servicesError) {
      servicesReq?.flush(null, { status: opts.servicesError, statusText: 'Error' });
    } else {
      servicesReq?.flush(await deploymentGraphServicesAnswer());
    }
    if (opts.pactError) {
      pactReq?.flush(null, { status: opts.pactError, statusText: 'Error' });
    } else {
      pactReq?.flush(await deploymentGraphPactEdgesAnswer(slug));
    }

    await rendered.opened.settled();

    for (const tierReq of matching('/deployments/api/deployments')) {
      tierReq.flush(await deploymentGraphTierAnswer());
    }
    await rendered.opened.settled();
    return rendered;
  }

  it.each(['loaded', 'shell menus'])(
    'renders project deployment tiles directly with zero edges by default (%s)',
    async (picture) => {
      const { opened, view } = await answered();
      expect(TestBed.inject(Router).url).toBe(`/projects/${opened.project.slug}/deployments`);

      const tiles = opened.page.querySelectorAll('[data-tile-id]');
      expect(tiles.length).toBe(5);
      // Zero edges drawn by default
      expect(opened.page.querySelectorAll('[data-edge]').length).toBe(0);
      expect(opened.page.querySelector('[data-selection-summary]')).toBeNull();

      await expect.element(view).toMatchTextContent('contract-app');
      await expect.element(view).toMatchTextContent('2026.1231.115408');
      await expect.element(view).toMatchTextContent('2 of 2');
      await expect.element(view).toMatchTextContent('ubuntu-16gb-fsn1-1');
      await expect
        .element(view.getByRole('link', { name: 'Requests' }))
        .toHaveAttribute('href', `/projects/${opened.project.slug}/deployments/requests`);

      if (picture === 'loaded') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loaded', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'loaded');
      }
    },
  );

  it('draws directed Pact edges on tile selection, highlights neighbours, dims unrelated tiles, and deselects cleanly', async () => {
    const { opened, view } = await answered();
    const serviceTile = opened.page.querySelector<HTMLElement>(
      '[data-application="contract-service"]',
    )!;
    await page.elementLocator(serviceTile).click();
    await opened.settled();

    // Selection summary strip with counts and external/non-deployed participant
    await expect.element(view).toMatchTextContent('3 dependents · 1 dependee');
    await expect.element(view).toMatchTextContent('contract-cli');

    // Directed SVG edges: 2 incoming dependents (app -> service, helper -> service) + 1 outgoing dependee (service -> helper)
    const edges = [...opened.page.querySelectorAll<SVGElement>('[data-edge]')];
    expect(edges.length).toBe(3);
    const dependents = edges.filter((e) => e.dataset['edgeDirection'] === 'dependent');
    const dependees = edges.filter((e) => e.dataset['edgeDirection'] === 'dependee');
    const bidirectional = edges.filter((e) => e.dataset['edgeBidirectional'] === 'true');
    expect(dependents.length).toBe(2);
    expect(dependees.length).toBe(1);
    expect(bidirectional.length).toBe(2);

    // Tile relation states
    expect(serviceTile.getAttribute('aria-pressed')).toBe('true');
    expect(
      opened.page.querySelector<HTMLElement>('[data-application="contract-helper"]')?.dataset[
        'relation'
      ],
    ).toBe('both');
    expect(
      opened.page.querySelector<HTMLElement>('[data-application="contract-app"]')?.dataset[
        'relation'
      ],
    ).toBe('dependent');
    expect(
      opened.page.querySelector<HTMLElement>('[data-application="contract-isolated"]')?.dataset[
        'relation'
      ],
    ).toBe('unrelated');

    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('selected', { kind: 'DATA' });

    // Deselect by clicking the selected tile again
    await page.elementLocator(serviceTile).click();
    await opened.settled();
    expect(opened.page.querySelectorAll('[data-edge]').length).toBe(0);
    expect(opened.page.querySelector('[data-selection-summary]')).toBeNull();

    // Select via keyboard Enter and deselect via Escape
    serviceTile.focus();
    await userEvent.keyboard('{Enter}');
    await opened.settled();
    expect(serviceTile.getAttribute('aria-pressed')).toBe('true');
    expect(opened.page.querySelectorAll('[data-edge]').length).toBe(3);

    await userEvent.keyboard('{Escape}');
    await opened.settled();
    expect(opened.page.querySelectorAll('[data-edge]').length).toBe(0);

    // Select isolated tile with 0 Pact edges and verify empty-edges note, then clear via Clear selection
    const isolatedTile = opened.page.querySelector<HTMLElement>(
      '[data-application="contract-isolated"]',
    )!;
    await page.elementLocator(isolatedTile).click();
    await opened.settled();
    await expect.element(view).toMatchTextContent('No Pact dependency edges recorded');
    expect(opened.page.querySelectorAll('[data-edge]').length).toBe(0);

    await view.getByRole('button', { name: 'Clear selection' }).click();
    await opened.settled();
    expect(opened.page.querySelector('[data-selection-summary]')).toBeNull();

    // Select contract-app to verify cross-project external dependee chip (other-control-goservice (other))
    const appTile = opened.page.querySelector<HTMLElement>('[data-application="contract-app"]')!;
    await page.elementLocator(appTile).click();
    await opened.settled();
    await expect.element(view).toMatchTextContent('other-control-goservice (other)');
  });

  it('stacks cleanly on a 390px phone with zero horizontal overflow and keeps relation badges accessible', async () => {
    const { opened, view } = await answered({ width: 390, height: 844 });
    const serviceTile = opened.page.querySelector<HTMLElement>(
      '[data-application="contract-service"]',
    )!;
    await page.elementLocator(serviceTile).click();
    await opened.settled();

    // SVG overlay hidden below sm (<640px)
    const overlay = opened.page.querySelector<SVGElement>('[data-edges-overlay]');
    if (overlay) {
      expect(getComputedStyle(overlay).display).toBe('none');
    }
    await expect.element(view).toMatchTextContent('Dependent & Dependee');
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    expect(opened.page.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
  });

  it('renders cleanly in dark theme with semantic tokens', async () => {
    const { opened } = await answered();
    const serviceTile = opened.page.querySelector<HTMLElement>(
      '[data-application="contract-service"]',
    )!;
    const lightBg = getComputedStyle(serviceTile).backgroundColor;
    document.documentElement.setAttribute('data-theme', 'dark');
    const darkBg = getComputedStyle(serviceTile).backgroundColor;
    await page.elementLocator(serviceTile).click();
    await opened.settled();
    expect(opened.page.querySelectorAll('[data-edge]').length).toBe(3);
    expect(darkBg).not.toBe(lightBg);
  });

  it('shows empty state when the project has no deployed applications', async () => {
    const { opened, view } = await answered({ empty: true });
    await expect.element(view).toMatchTextContent('No deployed applications in this project yet.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it.each(['loading', 'refused'])(
    'marks the page as loading, then shows refusal on 403 (%s)',
    async (picture) => {
      const { opened, view } = await render();
      await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      matching('/deployments/api/applications')[0]?.flush(null, {
        status: 403,
        statusText: 'Forbidden',
      });
      matching('/deployments/api/service-homes')[0]?.flush(null, {
        status: 403,
        statusText: 'Forbidden',
      });
      matching('/nodes/api/services')[0]?.flush(null, { status: 403, statusText: 'Forbidden' });
      matching('/maintenance/api/pact-edges')[0]?.flush(null, {
        status: 403,
        statusText: 'Forbidden',
      });
      await opened.settled();
      await expect.element(view.getByRole('alert')).toMatchTextContent('Reading deployments needs');
      if (picture === 'refused') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('refused', { kind: 'ERROR' });
      }
    },
  );

  it('degrades gracefully on partial API failures while keeping tiles visible', async () => {
    const { opened, view } = await answered({
      pactError: 503,
      homesError: 503,
      servicesError: 403,
    });
    expect(opened.page.querySelectorAll('[data-tile-id]').length).toBe(5);
    await expect
      .element(view)
      .toMatchTextContent('Pact dependency edges could not be loaded; deployment tiles remain');
    await expect.element(view).toMatchTextContent('node placement, live task counts');
  });

  it('open-project-deployment-requests requests: Requests link opens deployment requests', async () => {
    const { opened, view } = await answered();
    await view.getByRole('link', { name: 'Requests' }).click();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-project-deployment-requests:requests',
    ]);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/deployments/requests`,
    );
  });

  it('open-deployment-tile-link component: repository link opens component overview without selecting', async () => {
    const { opened, view } = await answered();
    await view.getByRole('link', { name: 'contract-app', exact: true }).click();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-deployment-tile-link:component',
    ]);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/contract-app`,
    );
  });

  it('open-deployment-tile-link release: version link opens release deployment requests', async () => {
    const { opened, view } = await answered();
    await view.getByRole('link', { name: '2026.1231.115408' }).click();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-deployment-tile-link:release',
    ]);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/deployments/requests/by-release/contract-app/2026.1231.115408`,
    );
  });

  it('open-deployment-tile-link service: service link opens swarm service detail page', async () => {
    const { opened, view } = await answered();
    await view.getByRole('link', { name: 'dev-contract-app' }).click();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-deployment-tile-link:service',
    ]);
    expect(TestBed.inject(Router).url).toBe(
      '/nodes/-/services/00000000-0000-4000-8000-000000000101',
    );
  });
});
