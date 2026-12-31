import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { WEB_SOCKET } from '$core/platform/web-socket';
import { goldenMaster, goldenMasterText } from '../../../../../../../testing/browser/golden-master';
import { leftFor } from '../../../../../../../testing/browser/contracts-bundles';
import { expectUnclipped } from '../../../../../../../testing/browser/unclipped';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../testing/browser/shell-menus';
import { trailText } from '../../../../../../../testing/browser/trail';

/**
 * Screenshots of the UI builder inside the shell (`openRoute`), answered with qits-artifacts'
 * recording of "a published routes bundle" (`@routes/qits-landing`, whose newest version names
 * `qits-landing-app`: a root redirect, `projects`, `projects/:slug/repositories` with two states, a
 * redirect and `**`), qits-projects' recorded project and qits-githost's recorded repositories ("a
 * project with a wrapper repository", qits-3387). The project's repositories do not list
 * `qits-landing-app`, so its scope is not known and no chip shows; the case without a site is
 * `qits-ci-service`, whose component is `qits-ci` (no githost recording holds a frontend).
 *
 * The `kinds-viewports` cases answer the bundle with "a published routes bundle with kinds and
 * viewports" (qits-2059: the same site at a newer version, whose `projects/:slug/repositories` has
 * the states `loaded`, DATA at PHONE, TABLET and DESKTOP, `empty`, NO_DATA at DESKTOP, and `error`,
 * ERROR at the test's own width): each tab carries its kind's chip, data first, and the Viewport
 * switch shows, DESKTOP pressed until another width is picked.
 *
 * A freeze's HTML is left unanswered in most cases, so the frame's place shows the state being
 * read. The frame link case answers it with qits-2041's "a published routes bundle freeze", whose
 * recorded body (read as text, `goldenMasterText`, qits-2058) links `/projects/qits/repositories`:
 * clicked in the frame, it selects that route (`?route=`), a same-route navigation that declares no
 * outcome.
 *
 * The entity maps (qits-1950) are read once the bundle is in. Answered with the bundle's own
 * catalog they find no `@contracts/` site, so the route's calls touch no mapped entity and
 * qits-projects-service is named without a map. The `entities` and `entity-view` cases answer them
 * with "a published contracts bundle with an entity map" (`@contracts/qits-projects`, naming
 * qits-projects-service: Project and Repository, which the bundle's calls reach, WorkEntity, which
 * none does, and one technical entity), recorded by qits-artifacts from qits-1950's release on.
 *
 * An entity's page is a declared exit (`open-builder-entity`, epic qits-2000), each followed once:
 * the ↗ of an entity the route touches (`routeEntity`, shown by `entities`), the ↗ of an entity in
 * the sidebar's Entities entry (`listedEntity`) and the picked entity's name (`pickedEntity`), both shown by
 * `entity-view`. The page each leaves for is its own spec's (`leftFor`).
 *
 * The builder's Routes, Entities and Outcomes are in the shell's sidebar once the bundle is in
 * (qits-2493, `sidebar()`), below “← qits-landing-app” (`leave-sidebar-ui-builder`, followed once),
 * in the repository sidebar's place; the page's grid is the preview and the right panel.
 */

const BUNDLE = 'a published routes bundle';
const CONTRACTS = 'a published contracts bundle with an entity map';
const KINDS = 'a published routes bundle with kinds and viewports';

describe('UiBuilderPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideAppRoute(),
        // The agent dialog's terminal (qits-2157): a socket that never opens.
        {
          provide: WEB_SOCKET,
          useValue: () => ({
            onopen: null,
            onmessage: null,
            onclose: null,
            onerror: null,
            readyState: 0,
            send: () => {},
            close: () => {},
          }),
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    // A freeze and the bundle's assets: no recording holds their bytes (see above).
    http.match((req) => req.url.includes('/-/'));
    http.verify();
    await page.viewport(800, 600);
  });

  /**
   * The shell's sidebar, which holds the builder's own navigation once the bundle is in (qits-2493):
   * Routes, Entities and Outcomes, the open one's list below it.
   */
  const sidebar = () => page.getByRole('navigation', { name: 'qits' });

  /** The shell's trail, which names the sidebar's layers (qits-2570). */
  const trail = () => page.getByRole('navigation', { name: 'Breadcrumb' });

  /** What the trail reads on qits-landing-app's UI builder, from 768px up. */
  const builderTrail = (opened: OpenedRoute) =>
    `Qits›${opened.project.name ?? opened.project.slug}›qits-landing-app›UI Builder`;

  /** The page for `repo`, with the project, its repositories and the docs catalog requested. */
  async function render(repo: string) {
    // Wide enough for the sidebar and the two columns.
    await page.viewport(1520, 800);
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/components/${repo}/ui-builder`,
    );
    http
      .expectOne(`/githost/api/projects/${opened.project.slug}/repositories`)
      .flush(
        await goldenMaster(
          'a project with a wrapper repository, asked for by its slug',
          'listProjectRepositoryRecords',
          'qits-githost',
        ),
      );
    return { opened, sites: http.expectOne('/artifacts/docs/docs') };
  }

  /**
   * Answers the catalog, the site's versions and its manifest from the recorded bundle `state`
   * (`a published routes bundle` unless named), then the entity maps' catalog: with the state's
   * (no contracts site), or with `entities`.
   */
  async function answerBundle(
    opened: OpenedRoute,
    sites: { flush(body: unknown): void },
    entities?: () => Promise<void>,
    state = BUNDLE,
  ) {
    sites.flush(await goldenMaster(state, 'listDocsSites', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne((req) => req.url.endsWith('/artifacts/docs/docs/%40routes%2Fqits-landing'))
      .flush(await goldenMaster(state, 'listDocsVersions', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne((req) => req.url.endsWith('/manifest.json'))
      .flush(await goldenMaster(state, 'getDocsFile', 'qits-artifacts'));
    await opened.settled();
    await (entities ?? (() => answerNoEntityMap(state)))();
    await opened.settled();
  }

  /** Answers the entity maps' catalog with `state`'s, which holds no `@contracts/` site. */
  async function answerNoEntityMap(state: string) {
    http
      .expectOne('/artifacts/docs/docs')
      .flush(await goldenMaster(state, 'listDocsSites', 'qits-artifacts'));
  }

  /** Answers the entity maps' catalog, the contracts site's versions and its `entities.json`. */
  async function answerEntityMap(opened: OpenedRoute) {
    http
      .expectOne('/artifacts/docs/docs')
      .flush(await goldenMaster(CONTRACTS, 'listDocsSites', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne((req) => req.url.endsWith('/artifacts/docs/docs/%40contracts%2Fqits-projects'))
      .flush(await goldenMaster(CONTRACTS, 'listDocsVersions', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne((req) => req.url.endsWith('/entities.json'))
      .flush(await goldenMaster(CONTRACTS, 'getDocsFile', 'qits-artifacts'));
  }

  it.each(['loaded', 'shell menus'])(
    'shows the route tree with the first route with states selected (%s)',
    async (picture) => {
      const { opened, sites } = await render('qits-landing-app');
      await answerBundle(opened, sites);
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { name: '/projects/:slug/repositories' }))
        .toBeVisible();
      await expect.element(view.getByRole('tab', { name: 'error' })).toBeVisible();
      // `error` answers listProjects alone, shown as the route's own call: the bundle has only one
      // route with freezes, below APP_WIDE_MIN_ROUTES (qits-2080).
      await expect.element(view).toMatchTextContent('listProjects');
      // The builder's own navigation in the sidebar (qits-2493), below the way back to the
      // repository, in the repository sidebar's place; the tree under Routes, the open entry.
      const entries = sidebar().getByRole('list', { name: 'UI builder' });
      await expect
        .element(entries.getByRole('button', { name: 'Routes', exact: true }))
        .toHaveAttribute('aria-current', 'page');
      await expect
        .element(sidebar().getByRole('navigation', { name: 'Routes' }))
        .toMatchTextContent('repositories');
      await expect
        .element(sidebar().getByRole('link', { name: '← qits-landing-app' }))
        .toBeVisible();
      expect(sidebar().getByRole('list', { name: 'Repository' }).query()).toBeNull();
      expect(view.getByRole('navigation', { name: 'Routes' }).query()).toBeNull();
      // Its own layer, the trail's last crumb (qits-2570): Qits › <project> › <repo> › UI Builder.
      await expect.poll(trailText).toBe(builderTrail(opened));
      await expect
        .element(trail().getByText('UI Builder', { exact: true }).last())
        .toHaveAttribute('aria-current', 'page');
      await expect
        .element(trail().getByRole('link', { name: 'qits-landing-app', exact: true }).last())
        .toHaveAttribute('href', `/projects/${opened.project.slug}/components/qits-landing-app`);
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

  it('lists the domain entities the route touches, with their verbs', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites, () => answerEntityMap(opened));
    const view = page.elementLocator(opened.page);
    await expect
      .element(view.getByRole('heading', { name: '/projects/:slug/repositories' }))
      .toBeVisible();
    await expect.element(view.getByText('Repository', { exact: true })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('entities', { kind: 'DATA' });
  });

  it('opens a call’s popover whole, out of the Calls panel that scrolls (qits-2081)', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites);
    const view = page.elementLocator(opened.page);
    // The shown state's one call is its own (qits-2080): below APP_WIDE_MIN_ROUTES, so visible
    // without opening any group.
    const call = view.getByRole('button', { name: /listProjects/ }).first();
    await call.click();
    await commands.parkPointer();
    await opened.settled();
    const dialog = view.getByRole('dialog');
    await expect.element(dialog).toMatchTextContent('No contracts published for');
    await expect.poll(() => dialog.element().getAttribute('data-floating-side')).toBe('below');
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expectUnclipped(dialog.element());
    // Wider than the Calls panel: it reaches out of it, to the left.
    const calls = opened.page.querySelector('[aria-label="Calls"]')!.getBoundingClientRect();
    expect(dialog.element().getBoundingClientRect().left).toBeLessThan(calls.left);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('call-open', { kind: 'DATA' });
  });

  it('marks each state with its kind, data first, and shows the viewport switch', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites, undefined, KINDS);
    const view = page.elementLocator(opened.page);
    await expect
      .element(view.getByRole('heading', { name: '/projects/:slug/repositories' }))
      .toBeVisible();
    const tabs = view.getByRole('tablist', { name: 'States' });
    // Data first: `loaded` is selected, though `empty` and `error` sort before it by name.
    await expect
      .element(tabs.getByRole('tab', { name: 'loaded' }))
      .toHaveAttribute('aria-selected', 'true');
    // Each tab's chip says its kind.
    const chip = (name: string) =>
      tabs.getByRole('tab', { name }).element().querySelector('ui-chip')?.textContent?.trim();
    expect(chip('loaded')).toBe('data');
    expect(chip('error')).toBe('error');
    expect(chip('empty')).toBe('no data');
    const viewports = view.getByRole('group', { name: 'Viewport' });
    for (const width of ['Phone', 'Tablet']) {
      await expect
        .element(viewports.getByRole('button', { name: width }))
        .toHaveAttribute('aria-pressed', 'false');
    }
    await expect
      .element(viewports.getByRole('button', { name: 'Desktop' }))
      .toHaveAttribute('aria-pressed', 'true');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('kinds-viewports', { kind: 'DATA' });
  });

  it.each(['state-data', 'state-error'])(
    'lists the calls of the state picked, not the route’s (qits-2080) (%s)',
    async (picture) => {
      const { opened, sites } = await render('qits-landing-app');
      await answerBundle(opened, sites, undefined, KINDS);
      const view = page.elementLocator(opened.page);
      const calls = page.elementLocator(opened.page.querySelector('[aria-label="Calls"]')!);
      const tabs = view.getByRole('tablist', { name: 'States' });
      // `loaded` (DATA) answers both calls, shown as its own: below APP_WIDE_MIN_ROUTES, the one
      // route with freezes cannot make a call app-wide (qits-2080).
      await expect
        .element(tabs.getByRole('tab', { name: 'loaded' }))
        .toHaveAttribute('aria-selected', 'true');
      await expect.element(calls).toMatchTextContent('listProjectRepositories');
      if (picture === 'state-data') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('state-data', { kind: 'DATA' });
      }

      // `error` answers listProjects alone, also its own.
      await tabs.getByRole('tab', { name: 'error' }).click();
      await commands.parkPointer();
      await opened.settled();
      await expect
        .element(tabs.getByRole('tab', { name: 'error' }))
        .toHaveAttribute('aria-selected', 'true');
      await expect.element(calls).toMatchTextContent('listProjects');
      await expect.element(calls).not.toMatchTextContent('listProjectRepositories');
      if (picture === 'state-error') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('state-error', { kind: 'ERROR' });
      }
    },
  );

  it.each([
    ['Phone', 'viewport-picked'],
    ['Tablet', 'viewport-tablet'],
  ])('draws the state at the viewport %s', async (width, name) => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites, undefined, KINDS);
    const view = page.elementLocator(opened.page);
    const viewports = view.getByRole('group', { name: 'Viewport' });
    await viewports.getByRole('button', { name: width }).click();
    // The pointer stays on the button after the click; its hover colour would vary the screenshot.
    await commands.parkPointer();
    await opened.settled();
    await expect
      .element(viewports.getByRole('button', { name: width }))
      .toHaveAttribute('aria-pressed', 'true');
    await expect
      .element(viewports.getByRole('button', { name: 'Desktop' }))
      .toHaveAttribute('aria-pressed', 'false');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot(name, { kind: 'DATA' });
  });

  it('marks the entities no route shows, and lists a picked entity’s routes', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites, () => answerEntityMap(opened));
    const view = page.elementLocator(opened.page);
    await sidebar().getByRole('button', { name: 'Entities', exact: true }).click();
    await opened.settled();
    await expect.element(sidebar()).toMatchTextContent('1 of 3 domain entities have no route');
    await expect.element(sidebar()).toMatchTextContent('No route shows this');
    await sidebar().getByRole('button', { name: 'Project 1' }).click();
    await commands.parkPointer();
    await opened.settled();
    await expect
      .element(view.getByRole('button', { name: '/projects/:slug/repositories' }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('entity-view', { kind: 'DATA' });
  });

  it('says in the sidebar that the bundle records no outcomes', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites, () => answerEntityMap(opened));
    const entry = sidebar().getByRole('button', { name: 'Outcomes', exact: true });
    await entry.click();
    await commands.parkPointer();
    await opened.settled();
    await expect.element(entry).toHaveAttribute('aria-expanded', 'true');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('outcomes-view', { kind: 'DATA' });
  });

  /** The outcomes recorded so far, as `interaction:outcome`. */
  const fired = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  /** The entity page of qits-projects-service's `entity` (its class name). */
  const entityPage = (opened: OpenedRoute, entity: string) =>
    `/projects/${opened.project.slug}/components/qits-projects-service/entities/eu.wohlben.qits.entities.${entity}`;

  it('open-builder-entity routeEntity: an entity the route touches opens its page', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites, () => answerEntityMap(opened));
    const view = page.elementLocator(opened.page);
    await view.getByRole('link', { name: 'Open Repository entity page' }).click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(fired()).toEqual(['open-builder-entity:routeEntity']);
    expect(TestBed.inject(Router).url).toBe(entityPage(opened, 'domain.Repository'));
  });

  it('open-builder-entity listedEntity: an entity’s ↗ in the Entities tab opens its page', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites, () => answerEntityMap(opened));
    const view = page.elementLocator(opened.page);
    await sidebar().getByRole('button', { name: 'Entities', exact: true }).click();
    await opened.settled();
    // WorkEntity: no route shows it, so its ↗ is the Entities entry's alone.
    await sidebar().getByRole('link', { name: 'Open WorkEntity entity page' }).click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(fired()).toEqual(['open-builder-entity:listedEntity']);
    expect(TestBed.inject(Router).url).toBe(entityPage(opened, 'entity.WorkEntity'));
  });

  it('open-builder-entity pickedEntity: the picked entity’s name opens its page', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites, () => answerEntityMap(opened));
    const view = page.elementLocator(opened.page);
    await sidebar().getByRole('button', { name: 'Entities', exact: true }).click();
    await opened.settled();
    await sidebar().getByRole('button', { name: 'Project 1' }).click();
    await opened.settled();
    await view.getByRole('link', { name: 'Project', exact: true }).click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(fired()).toEqual(['open-builder-entity:pickedEntity']);
    expect(TestBed.inject(Router).url).toBe(entityPage(opened, 'domain.Project'));
  });

  it('leave-sidebar-ui-builder overview: “← <repo>” goes back to the repository’s page (qits-2493)', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites);
    await sidebar().getByRole('link', { name: '← qits-landing-app' }).click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(fired()).toEqual(['leave-sidebar-ui-builder:overview']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/qits-landing-app`,
    );
    // The builder let go of its navigation: the repository sidebar is back.
    await expect.element(sidebar().getByRole('list', { name: 'Repository' })).toBeVisible();
  });

  it('open-userflow-traces traces: the header opens the repository’s userflow traces (qits-3318)', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites);
    await page.elementLocator(opened.page).getByRole('link', { name: 'Userflow traces →' }).click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(fired()).toEqual(['open-userflow-traces:traces']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/qits-landing-app/userflows/traces`,
    );
  });

  it('selects the route a link in the frozen page leads to', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites);
    // The bundle's assets: no recording lists them here, so the frame draws without its font.
    for (const request of http.match((req) => /\/-\/[^/]+$/.test(req.url))) {
      request.flush(null, { status: 404, statusText: 'Not Found' });
    }
    http
      .expectOne((req) => req.url.endsWith('.html'))
      .flush(
        await goldenMasterText('a published routes bundle freeze', 'getDocsFile', 'qits-artifacts'),
      );
    await opened.settled();
    const frame = opened.page.querySelector<HTMLIFrameElement>('iframe');
    // The frame's links are held once its document has loaded (`holdLinks`).
    await expect
      .poll(
        () =>
          frame?.contentDocument?.readyState === 'complete' &&
          frame.contentDocument.querySelector('a'),
      )
      .toBeTruthy();
    await opened.settled();
    const router = TestBed.inject(Router);
    expect(router.parseUrl(router.url).queryParams['route']).toBeUndefined();
    frame!
      .contentDocument!.querySelector<HTMLAnchorElement>('a[href="/projects/qits/repositories"]')!
      .click();
    await opened.settled();
    await expect
      .poll(() => router.parseUrl(router.url).queryParams['route'])
      .toBe('projects/:slug/repositories');
    // A same-route query change: no outcome.
    expect(fired()).toEqual([]);
  });

  it('outlines the data marks of the frozen page once it is loaded (qits-4780)', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites);
    for (const request of http.match((req) => /\/-\/[^/]+$/.test(req.url))) {
      request.flush(null, { status: 404, statusText: 'Not Found' });
    }
    http
      .expectOne((req) => req.url.endsWith('.html'))
      .flush(
        await goldenMasterText('a published routes bundle freeze', 'getDocsFile', 'qits-artifacts'),
      );
    await opened.settled();
    const frame = opened.page.querySelector<HTMLIFrameElement>('iframe')!;
    await expect
      .poll(
        () =>
          frame.contentDocument?.readyState === 'complete' &&
          frame.contentDocument.querySelector('a'),
      )
      .toBeTruthy();
    // The recorded page marks no data, so its elements get marks here and the load is told again.
    const doc = frame.contentDocument!;
    const [main, heading, link] = ['main', 'h1', 'a'].map((tag) => doc.querySelector(tag)!);
    const line = (element: Element) => {
      const { outlineStyle, outlineColor } = getComputedStyle(element);
      return `${outlineStyle} ${outlineColor}`;
    };
    expect(line(link)).toContain('none');
    main.setAttribute('data-qits-source', 'qits-projects#listProjects');
    heading.setAttribute('data-qits-item', 'id=1');
    link.setAttribute('data-qits-field', 'name');
    frame.dispatchEvent(new Event('load'));
    // It defines no token either, so the colours are this page's own.
    const probe = document.createElement('i');
    opened.page.append(probe);
    const colour = (token: string) => {
      probe.style.color = `var(${token})`;
      return getComputedStyle(probe).color;
    };
    expect(line(main)).toBe(`dashed ${colour('--color-warning')}`);
    expect(line(heading)).toBe(`solid ${colour('--color-success')}`);
    expect(line(link)).toBe(`dotted ${colour('--color-ocean-deep-300')}`);
    probe.remove();
  });

  it('scrolls each of the two panels on its own, and never the window', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites);
    // 1280px is the narrowest the panels sit side by side; 400px is short enough that the frozen
    // page overflows its panel. The routes are in the shell's sidebar (qits-2493), which scrolls on
    // its own as every sidebar does.
    await page.viewport(1280, 400);
    await opened.settled();
    const main = opened.frame.querySelector('main')!;
    const grid = opened.page.querySelector<HTMLElement>('[data-columns]')!;
    const columns = [...grid.children] as HTMLElement[];
    expect(columns.map((column) => column.getAttribute('aria-label'))).toEqual([
      'Preview',
      'Calls',
    ]);
    // The recording's tree and calls are short; a spacer makes every panel taller than its box,
    // so each has room to scroll (the layout is under test, not the recording).
    for (const column of columns) {
      if (column.scrollHeight > column.clientHeight) continue;
      const spacer = document.createElement('div');
      spacer.style.height = '1200px';
      column.append(spacer);
    }
    for (const column of columns) {
      expect(column.scrollHeight).toBeGreaterThan(column.clientHeight);
    }
    // Scrolled to its end, <main> shows the panels filling it exactly below the pinned actions
    // (the Agent action, qits-2157; `--page-actions-h`), the title row gone.
    main.scrollTop = main.scrollHeight;
    const box = main.getBoundingClientRect();
    const actions = opened.page.querySelector('[data-page-actions]')!.getBoundingClientRect();
    expect(actions.height).toBeGreaterThan(0);
    expect(Math.round(actions.top)).toBe(Math.round(box.top));
    expect(Math.round(grid.getBoundingClientRect().top)).toBe(Math.round(box.top + actions.height));
    expect(Math.round(grid.getBoundingClientRect().bottom)).toBe(Math.round(box.bottom));
    const mainTop = main.scrollTop;
    for (const [i, column] of columns.entries()) {
      column.scrollTop = 150;
      expect(column.scrollTop).toBe(150);
      for (const [j, other] of columns.entries()) {
        if (j !== i) expect(other.scrollTop).toBe(j < i ? 150 : 0);
      }
      expect(main.scrollTop).toBe(mainTop);
      expect(document.scrollingElement!.scrollTop).toBe(0);
    }
  });

  it('opens the ui-builder agent’s dialog from the Agent action (qits-2157)', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites);
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Agent', exact: true }).click();
    await opened.settled();
    // Opened, the dialog starts the agent (qits-2499), which the recording leaves running...
    http
      .expectOne(`/projects/api/projects/${opened.project.slug}/agents/ui-builder/start`)
      .flush(await goldenMaster('a project whose named agent is running', 'startAgent'));
    await opened.settled();
    // ...then reads the project's named agents, as recorded: ui-builder IDLE on its command.
    http
      .expectOne(`/projects/api/projects/${opened.project.slug}/agents`)
      .flush(await goldenMaster('a project whose agents qits-workspaces runs', 'listAgents'));
    await opened.settled();
    // AgentDialog looks up the named agent's harness (qits-6046) when absent from ActiveAgents.
    const notFound = await goldenMaster('no agent with that id', 'getAgent', 'qits-workspaces');
    for (const req of http.match((r) => r.url.startsWith('/workspaces/api/agents/'))) {
      req.flush(notFound, { status: 404, statusText: 'Not Found' });
    }
    await opened.settled();
    await commands.parkPointer();
    const dialog = view.getByRole('dialog', { name: 'UI builder agent' });
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByText('Idle', { exact: true })).toBeVisible();
    await expect.element(dialog.getByRole('button', { name: 'Insert page context' })).toBeVisible();
    expect(dialog.getByRole('textbox', { name: 'Prompt' }).query()).toBeNull();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('agent-open', { kind: 'DATA' });

    await dialog.getByRole('button', { name: 'Close the agent dialog' }).click();
    await opened.settled();
    await expect
      .element(view.getByRole('dialog', { name: 'UI builder agent' }))
      .not.toBeInTheDocument();
  });

  it('says on the Pitched tab that no pitch mocks the screenshot yet (qits-2158)', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites);
    const view = page.elementLocator(opened.page);
    const tabs = view.getByRole('tablist', { name: 'Screenshot' });
    await expect
      .element(tabs.getByRole('tab', { name: 'Original' }))
      .toHaveAttribute('aria-selected', 'true');
    await tabs.getByRole('tab', { name: 'Pitched' }).click();
    await commands.parkPointer();
    await opened.settled();
    // The project's pitches, as qits-projects recorded them: one live pitch of `contract-app`'s
    // `work/board-desktop-light.html`, none of this bundle's screenshots. No recording pitches a
    // screenshot of `@routes/qits-landing`, so a drawn pitch (and its diff) is the plain spec's.
    http
      .expectOne((req) =>
        req.urlWithParams.endsWith(`/projects/api/pitches?project=${opened.project.slug}`),
      )
      .flush(await goldenMaster('a project with a pitch', 'listPitches'));
    await opened.settled();
    await expect
      .element(tabs.getByRole('tab', { name: 'Pitched' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect
      .element(view)
      .toMatchTextContent('No pitch for this screenshot yet — ask the agent to pitch one.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('pitched-none', { kind: 'NO_DATA' });
  });

  it('says a route without states has nothing frozen', async () => {
    const { opened, sites } = await render('qits-landing-app');
    await answerBundle(opened, sites);
    const view = page.elementLocator(opened.page);
    // The row's count is its fold button's; the route button is named by its segment alone.
    await sidebar().getByRole('button', { name: 'projects', exact: true }).click();
    // The pointer stays on the button after the click; its hover colour would vary the screenshot.
    await commands.parkPointer();
    await opened.settled();
    await expect.element(view).toMatchTextContent('No screenshot test for this route');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('no-states', { kind: 'NO_DATA' });
  });

  it('says so when no frozen routes are published for the repository', async () => {
    const { opened, sites } = await render('qits-ci-service');
    sites.flush(await goldenMaster('a published docs site', 'listDocsSites', 'qits-artifacts'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect
      .element(view)
      .toMatchTextContent('No frozen routes published for qits-ci-service.');
    await expect.element(view).toMatchTextContent('Scope: qits-ci');
    // The trail is decided from the route, not from the sidebar the page holds (qits-2570): with
    // nothing published the repository sidebar stays, and the trail still ends with UI Builder.
    await expect.element(sidebar().getByRole('list', { name: 'Repository' })).toBeVisible();
    await expect
      .poll(trailText)
      .toBe(`Qits›${opened.project.name ?? opened.project.slug}›qits-ci-service›UI Builder`);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('none', { kind: 'NO_DATA' });
  });

  it('marks the page as failed when the docs store cannot be read', async () => {
    const { opened, sites } = await render('qits-landing-app');
    sites.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('img', { name: 'Failed to load' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('error', { kind: 'ERROR' });
  });
});
