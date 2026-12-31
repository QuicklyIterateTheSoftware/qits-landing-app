import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../testing/browser/shell-menus';

const PROVIDER = 'nodes-control';
const NODES = 'nodes, asked by an admin';
const MAINTAINED = 'a node in maintenance, asked by an admin';
const DOCKER = 'a node with Docker, asked by an admin';
const NO_SERVICES = 'a swarm without services, asked by an admin';
const NO_SWARM = 'no such swarm, asked by an admin';
const UPDATING = 'a service that is being updated, asked by an admin';
const ROLLED_BACK = 'a service that was rolled back, asked by an admin';
const TAKEN_OVER = 'a service that was taken over, asked by an admin';
const UNMANAGED = 'a service that nobody has taken over, asked by an admin';
const AWAY = 'a healthy service in a swarm that is away, asked by an admin';
const SERVICE_ORPHAN = 'a service that nobody requested, asked by an admin';
const ID = '00000000-0000-4000-8000-000000000001';
const API = '/nodes/api';

/** The states whose recordings answer the page's reads. */
interface States {
  readonly url?: string;
  readonly nodeList?: string;
  readonly swarms?: string;
  readonly services?: string;
  readonly orphans?: string;
}

/**
 * Screenshots of the Services page inside the shell ("Nodes", Services), from nodes-control's golden
 * masters: a service whose last version was rolled back (red, although it runs), one that is being
 * updated, one that is not taken over beside an orphaned one, a swarm that is away, no swarm, and a
 * viewer without a reading role. No recorded node is in a swarm that nobody reports, so the plain
 * spec shows that line.
 */
describe('NodeServicesPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  async function render({
    url = '/nodes/-/services',
    nodeList = NODES,
    swarms = NO_SERVICES,
    services = NO_SERVICES,
    orphans = DOCKER,
  }: States): Promise<OpenedRoute> {
    await page.viewport(1280, 900);
    const opened = await openRoute(url, { nodeList });
    http.expectOne(`${API}/swarms`).flush(await goldenMaster(swarms, 'listSwarms', PROVIDER));
    http.expectOne(`${API}/services`).flush(await goldenMaster(services, 'listServices', PROVIDER));
    http.expectOne(`${API}/orphans`).flush(await goldenMaster(orphans, 'listOrphans', PROVIDER));
    await opened.settled();
    return opened;
  }

  /** Follows `link` and leaves the page it opens unanswered. */
  async function follow(opened: OpenedRoute, link: string, to: string, outcome: string) {
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('link', { name: link, exact: true }).first());
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe(to));
    expect(outcomeRecords().map((each) => `${each.interaction}:${each.outcome}`)).toEqual([
      outcome,
    ]);
    await opened.idle();
    http.match(() => true).forEach((read) => read.flush(null, { status: 404, statusText: '' }));
  }

  it.each(['rolled-back', 'shell menus'])(
    'lists a service whose last version was rolled back (%s)',
    async (picture) => {
      const opened = await render({ services: ROLLED_BACK });
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('heading', { name: 'Swarm of laptop' })).toBeVisible();
      await expect.element(view.getByRole('link', { name: 'dev-example' })).toBeVisible();
      await expect.element(view.getByText('10.231.0.7')).toBeVisible();
      await expect
        .element(page.elementLocator(opened.page.querySelector('[data-addresses]')!))
        .toHaveAttribute('title', 'example-net: 10.231.0.7');
      await expect.element(view.getByText('rolled back')).toBeVisible();
      if (picture === 'rolled-back') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('rolled-back', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'rolled-back');
      }
    },
  );

  it.each([
    ['updating', { services: UPDATING }, 'under way'],
    ['taken-over', { services: TAKEN_OVER }, 'Takeover'],
    [
      'not-taken-over',
      { swarms: UNMANAGED, orphans: SERVICE_ORPHAN },
      '1 service is left that nobody requests any more',
    ],
    ['away', { swarms: AWAY, services: AWAY }, 'swarm away (was running)'],
  ] as const)('shows the services of a swarm: %s', async (picture, states, text) => {
    const opened = await render(states);
    await expect.element(page.elementLocator(opened.page)).toMatchTextContent(text);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot(picture, { kind: 'DATA' });
  });

  it.each([
    ['dev-example', { services: ROLLED_BACK }, `/nodes/-/services/${ID}`, 'service'],
    ['platform', {}, '/nodes/platform', 'node'],
    ['see Orphans', { orphans: SERVICE_ORPHAN }, '/nodes/-/orphans', 'orphans'],
  ] as const)('open-node-service: %s with %o opens %s', async (link, states, to, outcome) => {
    await follow(await render(states), link, to, `open-node-service:${outcome}`);
  });

  it('is no wider than a phone: its tables scroll in their own box, name and state first', async () => {
    const opened = await render({ swarms: UNMANAGED, services: ROLLED_BACK });
    await page.viewport(390, 844);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    const main = opened.page.closest('main')!;
    expect(main.scrollWidth).toBeLessThanOrEqual(main.clientWidth);
    const tables = [...opened.page.querySelectorAll('table')];
    expect(tables).toHaveLength(2);
    for (const table of tables) {
      expect(table.parentElement!.getBoundingClientRect().right).toBeLessThanOrEqual(390);
    }
    const state = opened.page.querySelector('[data-service] [data-state]')!;
    expect(state.getBoundingClientRect().right).toBeLessThanOrEqual(390);
  });

  it('keeps what it has and says so when nodes-control does not answer', async () => {
    const opened = await render({ services: ROLLED_BACK });
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Refresh' }));
    for (const path of ['swarms', 'services', 'orphans', 'nodes']) {
      http.expectOne(`${API}/${path}`).flush(null, { status: 503, statusText: 'Away' });
    }
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.frame).getByText('Could not refresh.'))
      .toBeVisible();
    await expect.element(view.getByRole('link', { name: 'dev-example' })).toBeVisible();
  });

  it('says so without a swarm', async () => {
    const opened = await render({ swarms: NO_SWARM });
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByText('No swarm of the nodes is known here')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it('names the roles a read needs', async () => {
    await page.viewport(1280, 900);
    const opened = await openRoute('/nodes/-/services', { nodeList: 'unanswered' });
    for (const path of ['swarms', 'services', 'orphans', 'nodes']) {
      http.expectOne(`${API}/${path}`).flush(null, { status: 403, statusText: 'Forbidden' });
    }
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.page).getByRole('alert'))
      .toMatchTextContent('Reading the nodes needs');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('forbidden', { kind: 'ERROR' });
  });

  it('filters to an active-swarm node with deployed services via ?node= (qits-6098)', async () => {
    const opened = await render({
      url: '/nodes/-/services?node=laptop',
      nodeList: MAINTAINED,
      services: ROLLED_BACK,
    });
    const view = page.elementLocator(opened.page);
    const sidebar = page.getByRole('navigation', { name: 'qits' });
    await expect.element(view.getByRole('heading', { name: 'Services on laptop' })).toBeVisible();
    await expect.element(view.getByRole('link', { name: 'dev-example' })).toBeVisible();
    await expect
      .element(sidebar.getByRole('link', { name: 'laptop', exact: true }))
      .toHaveAttribute('aria-current', 'page');
    await expect
      .element(sidebar.getByRole('link', { name: 'Services', exact: true }))
      .toHaveAttribute('aria-current', 'true');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('node-filtered', { kind: 'DATA' });
  });

  it('shows the swarm empty state for an active-swarm node with zero services (qits-6098)', async () => {
    const opened = await render({
      url: '/nodes/-/services?node=laptop',
      nodeList: MAINTAINED,
      services: NO_SERVICES,
    });
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { name: 'Services on laptop' })).toBeVisible();
    await expect
      .element(view.getByText('The control service runs no service in this swarm.'))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('node-filtered-empty', { kind: 'DATA' });
  });

  it('clear-node-services-filter all: shows an empty state for a non-swarm node and clears the filter (qits-6098)', async () => {
    const opened = await render({
      url: '/nodes/-/services?node=spare',
      nodeList: MAINTAINED,
      services: ROLLED_BACK,
    });
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { name: 'Services on spare' })).toBeVisible();
    await expect
      .element(view.getByText('No active Docker swarm is known for spare.'))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('node-unknown', { kind: 'NO_DATA' });

    await userEvent.click(view.getByRole('link', { name: 'See all services', exact: true }));
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/nodes/-/services'));
    expect(outcomeRecords().map((each) => `${each.interaction}:${each.outcome}`)).toEqual([
      'clear-node-services-filter:all',
    ]);
    await opened.settled();
    await expect
      .element(view.getByRole('heading', { name: 'Services', exact: true }))
      .toBeVisible();
  });
});
