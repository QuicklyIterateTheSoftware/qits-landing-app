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
import { trailText } from '../../../../../../../../testing/browser/trail';

/**
 * Screenshots of a release's adoption page inside the shell (`openRoute`, qits-2333; under its
 * repository since qits-2489), at the
 * recorded project's slug (qits-projects' "a project exists"), its one read
 * (`getAdoptionByRelease`) answered from qits-maintenance's golden masters, each at the release it
 * records (contract-ui-jslib@2026.905.1, publishing npm `@qits/contract-ui`): "a repository with
 * downstream components" (`pending`: contract-frontend one hop out, contract-service two, both
 * PENDING), "a release some consumers adopted" (`populated`: contract-admin-frontend PENDING and
 * contract-frontend ADOPTED at 2026.905.2 one hop out, contract-service two hops out reached from
 * both) and "a release nobody consumes" (`empty`), the last two from
 * `@qits/maintenance-golden-masters` 2026.1119.183438 on. A refusal is a 403 with no body,
 * as the service answers a credential without a staff role; a failure a 500. A release with no
 * package is no recording's: the plain spec covers it.
 *
 * Its exit (`open-repository-depends-on` `repository`) is followed once: an adopter's card opens
 * the repository's Depends on page in this app.
 */
const PENDING = 'a repository with downstream components';
const ADOPTED = 'a release some consumers adopted';
const NOBODY = 'a release nobody consumes';

/** The release every state records its journey for. */
const RELEASE = { repository: 'contract-ui-jslib', version: '2026.905.1' };
const ADOPTION_URL = `/maintenance/api/adoption/by-release?repository=${RELEASE.repository}&version=${RELEASE.version}`;

describe('RepositoryAdoptionPage (screenshots)', () => {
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

  /** The release's page, its read still open; wide and tall enough for the whole chart. */
  async function open(width = 1140, height = 900) {
    await page.viewport(width, height);
    const opened = await openRoute(
      (project) =>
        `/projects/${project.slug}/components/${RELEASE.repository}/adoption/${RELEASE.version}`,
    );
    return { opened, read: () => http.expectOne(ADOPTION_URL) };
  }

  /** The page of the journey `state` recorded, answered. */
  async function render(state: string, width?: number) {
    const { opened, read } = await open(width);
    read().flush(await goldenMaster(state, 'getAdoptionByRelease', 'qits-maintenance'));
    await opened.settled();
    // The canvas stays hidden until it measured its cards and took its first view.
    await expect.poll(() => opened.page.querySelector('.v-initializing')).toBeNull();
    return { opened, view: page.elementLocator(opened.page) };
  }

  const card = (root: Element, repository: string) =>
    root.querySelector<HTMLElement>(`[data-card][data-repository="${repository}"]`);

  it.each(['pending', 'shell menus'])(
    'shows a release both its downstream repositories are still waiting for (%s)',
    async (picture) => {
      const { opened, view } = await render(PENDING);
      await expect
        .element(view.getByRole('heading', { level: 2 }))
        .toMatchTextContent('contract-ui-jslib@2026.905.1');
      await expect.element(view.getByText('npm @qits/contract-ui')).toBeVisible();
      await expect
        .element(view.getByText('2 repositories downstream of this release, 0 carrying it.'))
        .toBeVisible();
      await expect.element(view.getByRole('link', { name: 'contract-frontend' })).toBeVisible();
      expect(opened.page.querySelectorAll('[data-card]')).toHaveLength(3);
      expect(opened.page.querySelectorAll('path[data-edge]')).toHaveLength(2);
      // PENDING is quiet: no alert anywhere.
      expect(
        [...opened.page.querySelectorAll('[role="alert"]')].filter((a) => !a.closest('.hidden')),
      ).toEqual([]);
      // The repository sidebar keeps Dependents current.
      await expect
        .element(
          page.getByRole('navigation', { name: 'qits' }).getByRole('link', { name: 'Dependents' }),
        )
        .toHaveAttribute('aria-current', 'page');
      if (picture === 'pending') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('pending', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'pending');
      }
    },
  );

  it('shows a release some consumers adopted, one repository reached from two', async () => {
    const { opened, view } = await render(ADOPTED);
    await expect
      .element(view.getByText('3 repositories downstream of this release, 1 carrying it.'))
      .toBeVisible();
    const adopted = card(opened.page, 'contract-frontend')!;
    expect(adopted.querySelector('[data-state]')?.textContent?.trim()).toBe('ADOPTED');
    expect(adopted.textContent).toContain('2026.905.2');
    const service = card(opened.page, 'contract-service')!;
    expect(service.dataset['column']).toBe('2');
    expect(service.textContent).toContain(
      'Reached from contract-admin-frontend, contract-frontend.',
    );
    expect(opened.page.querySelectorAll('path[data-to="contract-service"]')).toHaveLength(2);
    // What carries the release is faded, so what still waits stands out.
    expect(Number(getComputedStyle(adopted).opacity)).toBeLessThan(0.5);
    expect(getComputedStyle(service).opacity).toBe('1');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('populated', { kind: 'DATA' });
  });

  /** Where the canvas is: vflow writes its pan and zoom on the layer the cards lie on. */
  const canvasView = (root: Element) =>
    getComputedStyle(root.querySelector('[data-canvas] .v-viewport')!).transform;

  it('keeps the graph inside its canvas on a phone, never widening the page', async () => {
    const { opened } = await render(PENDING, 390);
    const canvas = opened.page.querySelector<HTMLElement>('[data-canvas]')!;
    const last = card(opened.page, 'contract-service')!.getBoundingClientRect();
    expect(last.right).toBeGreaterThan(canvas.getBoundingClientRect().right);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    // The buttons bring the rest of it into view.
    await page
      .elementLocator(opened.page)
      .getByRole('button', { name: 'Show the whole graph' })
      .click();
    await expect
      .poll(() => card(opened.page, 'contract-service')!.getBoundingClientRect().right)
      .toBeLessThanOrEqual(canvas.getBoundingClientRect().right);
  });

  it('brings a link that takes the focus outside the canvas into view, and scrolls nothing', async () => {
    const { opened } = await render(PENDING, 390);
    const canvas = opened.page.querySelector<HTMLElement>('[data-canvas]')!;
    card(opened.page, 'contract-service')!.querySelector('a')!.focus();
    await expect
      .poll(() => card(opened.page, 'contract-service')!.getBoundingClientRect().left)
      .toBeGreaterThanOrEqual(canvas.getBoundingClientRect().left);
    const seen = card(opened.page, 'contract-service')!.getBoundingClientRect();
    const box = canvas.getBoundingClientRect();
    expect(seen.left + seen.width / 2).toBeLessThan(box.right);
    expect(seen.left + seen.width / 2).toBeGreaterThan(box.left);
  });

  it('zooms gently with the wheel, with Ctrl and without', async () => {
    const { opened } = await render(PENDING);
    const zoom = () => new DOMMatrix(canvasView(opened.page)).a;
    const over = card(opened.page, RELEASE.repository)!;
    for (const ctrlKey of [false, true]) {
      const before = zoom();
      const { left, top } = over.getBoundingClientRect();
      over.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: left + 10,
          clientY: top + 10,
          ctrlKey,
          deltaY: 100,
        }),
      );
      await expect.poll(() => zoom() / before).toBeLessThan(0.9);
      expect(zoom() / before).toBeGreaterThan(0.75);
    }
  });

  it('pans on a drag, and neither moves a card nor draws a line', async () => {
    const { opened, view } = await render(PENDING);
    const release = card(opened.page, RELEASE.repository)!;
    const service = card(opened.page, 'contract-service')!;
    const apart = () => service.getBoundingClientRect().left - release.getBoundingClientRect().left;
    const before = { view: canvasView(opened.page), apart: apart() };
    await userEvent.dragAndDrop(page.elementLocator(release), page.elementLocator(service));
    await expect.poll(() => canvasView(opened.page)).not.toBe(before.view);
    expect(apart()).toBeCloseTo(before.apart, 0);
    expect(opened.page.querySelectorAll('path[data-edge]')).toHaveLength(2);
    await expect.element(view.getByRole('button', { name: 'Zoom in' })).toBeVisible();
  });

  it('says a release nobody consumes reached no repository', async () => {
    const { opened, view } = await render(NOBODY);
    await expect.element(view.getByText('This release reached no repository.')).toBeVisible();
    expect(opened.page.querySelector('[data-chart]')).toBeNull();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it.each(['loading', 'refused'])(
    'marks the page as loading, then says a refusal needs a staff role (%s)',
    async (picture) => {
      const { opened, read } = await open();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      read().flush(null, { status: 403, statusText: 'Forbidden' });
      await opened.settled();
      await expect
        .element(view.getByRole('alert').first())
        .toMatchTextContent('needs a staff role');
      await expect.element(view.getByText(/could not be read/)).not.toBeVisible();
      if (picture === 'refused') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('refused', { kind: 'ERROR' });
      }
    },
  );

  it('says a failed read could not be read, and Retry reads it again', async () => {
    const { opened, read } = await open();
    read().flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByText(/could not be read/)).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('failed', { kind: 'ERROR' });
    await view.getByRole('button', { name: 'Retry' }).click();
    await opened.idle();
    http
      .expectOne(ADOPTION_URL)
      .flush(await goldenMaster(PENDING, 'getAdoptionByRelease', 'qits-maintenance'));
    await opened.settled();
    await expect.element(view.getByRole('link', { name: 'contract-frontend' })).toBeVisible();
  });

  /**
   * Lets the navigation an exit started finish, and answers every read the page it left for makes
   * with a 404 (an error answer is only a status): that page is its own spec's.
   */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
  }

  it('open-repository-depends-on repository: an adopter’s card opens its Depends on page', async () => {
    const { opened, view } = await render(PENDING);
    await view.getByRole('link', { name: 'contract-frontend' }).click();
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-repository-depends-on:repository',
    ]);
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/contract-frontend/depends-on`,
    );
  });

  it('names the repository’s layer in the trail, not the page: Qits › <project> › <repo> (qits-2570)', async () => {
    const { opened } = await render(PENDING);
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect.poll(trailText).toBe(`Qits›${opened.project.name}›${RELEASE.repository}`);
    await expect.element(breadcrumb).not.toMatchTextContent('Dependents');
    // The last crumb names the layer, not this page within it; the sidebar's highlight shows that.
    await expect
      .element(breadcrumb.getByText(RELEASE.repository, { exact: true }).last())
      .toHaveAttribute('aria-current', 'location');
    await expect
      .element(
        page
          .getByRole('navigation', { name: 'qits' })
          .getByRole('link', { name: 'Dependents', exact: true }),
      )
      .toHaveAttribute('aria-current', 'page');
  });
});
