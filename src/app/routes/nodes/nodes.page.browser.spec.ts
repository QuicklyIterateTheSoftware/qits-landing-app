import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { commands, page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../testing/browser/golden-master';
import { openRoute, provideAppRoute, type OpenedRoute } from '../../../testing/browser/app-route';
import { shootShellMenus } from '../../../testing/browser/shell-menus';

const PROVIDER = 'nodes-control';
const NODES = 'nodes, asked by an admin';
const NONE = 'no nodes, asked by an admin';
const SUGGESTED = 'a suggested direct connection, asked by an admin';
const RESOURCES = 'the resources of nodes, asked by an agent of the platform';
const NO_SWARM = 'a node without a subnet for a swarm, asked by an admin';
const TWO_SWARMS = 'two swarms whose subnets conflict, asked by an admin';
const MIRROR_AGENT = 'a node whose mirror its agent has, asked by an admin';
const API = '/nodes/api';

/**
 * Screenshots of the Nodes overview inside the shell, with the heading's "Nodes" and that UI's own
 * sidebar. Every answer is nodes-control's golden master: laptop and the gateway platform, whose
 * direct connection fails, and spare, which has not joined. No recording lists the gateway's own
 * paths, so that read gets the recorded empty list; one side's report is enough for the pair. The
 * recorded memory, CPU and storage are current for laptop, and out of date for platform. platform is
 * in a swarm; laptop is in none, or in one whose subnet conflicts with platform's.
 */
describe('NodesPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /** Answers one round of the page's reads. */
  async function answer(opened: OpenedRoute, suggestions = NONE, subnets = NO_SWARM) {
    http.expectOne(`${API}/nodes`).flush(await goldenMaster(NODES, 'listNodes', PROVIDER));
    // A test may have answered this one itself.
    for (const read of http.match(`${API}/resources`)) {
      read.flush(await goldenMaster(RESOURCES, 'listNodeResources', PROVIDER));
    }
    for (const read of http.match(`${API}/subnets`)) {
      read.flush(await goldenMaster(subnets, 'listSubnets', PROVIDER));
    }
    for (const read of http.match(`${API}/mirrors`)) {
      read.flush(await goldenMaster(MIRROR_AGENT, 'listMirrors', PROVIDER));
    }
    http
      .expectOne(`${API}/direct-connections`)
      .flush(await goldenMaster(NODES, 'listDirectConnections', PROVIDER));
    http
      .expectOne(`${API}/suggestions`)
      .flush(await goldenMaster(suggestions, 'listSuggestions', PROVIDER));
    await opened.settled();
    http
      .expectOne(`${API}/nodes/laptop/paths`)
      .flush(await goldenMaster(NODES, 'listNodePaths', PROVIDER));
    http
      .expectOne(`${API}/nodes/platform/paths`)
      .flush(await goldenMaster(NONE, 'listDirectConnections', PROVIDER));
    await opened.settled();
  }

  async function render(suggestions?: string, subnets?: string) {
    await page.viewport(1280, 900);
    const opened = await openRoute('/nodes');
    await answer(opened, suggestions, subnets);
    return opened;
  }

  it.each(['loaded', 'shell menus'])(
    'shows the nodes and their connections as a graph and as a list (%s)',
    async (picture) => {
      const opened = await render();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByText('It is not in use:')).toBeVisible();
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

  it('says that the memory, CPU and storage could not be read, and shows the rest', async () => {
    await page.viewport(1280, 900);
    const opened = await openRoute('/nodes');
    http
      .expectOne(`${API}/resources`)
      .flush(null, { status: 503, statusText: 'Service Unavailable' });
    await answer(opened);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByText('It is not in use:')).toBeVisible();
    await expect
      .element(view.getByText('Memory, CPU and storage could not be read.'))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('resources-unread', { kind: 'ERROR' });
  });

  it('marks the two nodes whose swarms have overlapping subnets', async () => {
    const opened = await render(NONE, TWO_SWARMS);
    const view = page.elementLocator(opened.page);
    const words =
      '10.0.0.0/8 of the swarm of laptop overlaps with 10.0.0.0/8 of the swarm of platform';
    await expect.element(view.getByText(words).first()).toBeVisible();
    const graph = view.getByRole('region', { name: 'Graph' });
    await expect
      .element(graph.getByRole('img', { name: `Subnet conflict: ${words}` }).first())
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('subnet-conflict', { kind: 'DATA' });
  });

  it('says that the subnets could not be read, and shows the rest', async () => {
    await page.viewport(1280, 900);
    const opened = await openRoute('/nodes');
    http.expectOne(`${API}/subnets`).flush(null, { status: 503, statusText: 'Unavailable' });
    await answer(opened);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByText('The subnets could not be read.')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('subnets-unread', { kind: 'ERROR' });
  });

  it('marks the pair of the line pressed in the graph', async () => {
    const opened = await render();
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: /^laptop – platform: broken/ }));
    await opened.settled();
    expect(opened.page.querySelector('[data-picked]')?.getAttribute('data-link')).toBe(
      'laptop platform',
    );
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('picked', { kind: 'DATA' });
  });

  it('offers a suggested direct connection', async () => {
    const opened = await render(SUGGESTED);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('button', { name: 'Accept' })).toBeVisible();
    await expect.element(view.getByRole('button', { name: 'Dismiss' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('suggested', { kind: 'DATA' });
  });

  it('opens the dialog for a line drawn from one card to another', async () => {
    const opened = await render();
    const middle = (selector: string) => {
      const box = opened.page.querySelector(selector)!.getBoundingClientRect();
      return [box.x + box.width / 2, box.y + box.height / 2] as const;
    };
    await commands.mouse('down', ...middle('[data-node="platform"] [data-draw]'));
    await commands.mouse('move', ...middle('[data-node="laptop"]'), 6);
    await commands.mouse('up', ...middle('[data-node="laptop"]'));
    await opened.settled();
    const dialog = page.getByRole('dialog', { name: 'Connect directly' });
    await expect
      .element(dialog.getByRole('combobox', { name: 'This node calls' }))
      .toHaveValue('platform');
    await expect
      .element(dialog.getByRole('combobox', { name: 'at the address' }))
      .toHaveValue('192.168.1.20');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('connect', { kind: 'DATA' });
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog).not.toBeInTheDocument();
  });

  it('says how to add the first node', async () => {
    await page.viewport(1280, 900);
    const opened = await openRoute('/nodes');
    http.expectOne(`${API}/nodes`).flush(await goldenMaster(NONE, 'listNodes', PROVIDER));
    http
      .expectOne(`${API}/resources`)
      .flush(await goldenMaster(RESOURCES, 'listNodeResources', PROVIDER));
    http.expectOne(`${API}/subnets`).flush(await goldenMaster(NONE, 'listSubnets', PROVIDER));
    http.expectOne(`${API}/mirrors`).flush(await goldenMaster(NONE, 'listMirrors', PROVIDER));
    http
      .expectOne(`${API}/direct-connections`)
      .flush(await goldenMaster(NONE, 'listDirectConnections', PROVIDER));
    http
      .expectOne(`${API}/suggestions`)
      .flush(await goldenMaster(NONE, 'listSuggestions', PROVIDER));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByText('No node has joined yet')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('empty', { kind: 'NO_DATA' });
    await userEvent.click(view.getByRole('link', { name: 'Add the first node' }));
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/nodes/-/add'));
    await opened.idle();
    http.match(() => true).forEach((read) => read.flush(null, { status: 404, statusText: '' }));
  });

  it('opens the orphans of every node from its Orphans button (qits-5341)', async () => {
    const opened = await render();
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Orphans' }));
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/nodes/-/orphans'));
    await opened.idle();
    http.match(() => true).forEach((read) => read.flush(null, { status: 404, statusText: '' }));
  });

  it('says who may read the nodes', async () => {
    await page.viewport(1280, 900);
    const opened = await openRoute('/nodes');
    for (const read of [
      'nodes',
      'resources',
      'subnets',
      'mirrors',
      'direct-connections',
      'suggestions',
    ]) {
      http.expectOne(`${API}/${read}`).flush(null, { status: 403, statusText: 'Forbidden' });
    }
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.page).getByRole('alert'))
      .toMatchTextContent('Reading the nodes needs');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('forbidden', { kind: 'ERROR' });
  });

  it.each([
    ['a node in the graph', 'Graph'],
    ['a node in the list', 'In the network'],
  ])('opens the page of %s', async (_, region) => {
    const opened = await render();
    const view = page.elementLocator(opened.page);
    await userEvent.click(
      view.getByRole('region', { name: region }).getByRole('link', { name: 'laptop' }),
    );
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/nodes/laptop'));
    await opened.idle();
    http.match(() => true).forEach((read) => read.flush(null, { status: 404, statusText: '' }));
  });
});
