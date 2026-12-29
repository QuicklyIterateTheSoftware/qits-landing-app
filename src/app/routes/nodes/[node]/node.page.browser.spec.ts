import { HttpTestingController, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';

const PROVIDER = 'nodes-control';
const NODES = 'nodes, asked by an admin';
const NONE = 'no nodes, asked by an admin';
const NOT_JOINED = 'a target that has not joined, asked by an admin';
const UNKNOWN = 'no such target, asked by an admin';
const RESOURCES = 'the resources of nodes, asked by an agent of the platform';
const NO_SWARM = 'a node without a subnet for a swarm, asked by an admin';
const TWO_SWARMS = 'two swarms whose subnets conflict, asked by an admin';
const WITH_SUBNET = 'a node with a subnet for a swarm, asked by an admin';
const CONFLICTING = 'a node whose subnet for a swarm conflicts, asked by an admin';
const SWITCH_FAILED = 'a node whose switch to a swarm failed, asked by an admin';
const UNREPORTED = 'a node beside one whose agent does not report its subnets, asked by an admin';
const IN_SWARM = 'a node with allotments, asked by an admin';
const MAINTAINED = 'a node in maintenance, asked by an admin';
const API = '/nodes/api';

/**
 * Screenshots of a node's page inside the shell ("Nodes › laptop"), from nodes-control's golden
 * masters: laptop, whose direct connection to the gateway fails, and spare, which has an unused
 * invite (the node of the recorded join token's answer). Its subnets are those of a node without a
 * swarm, or as each test names them.
 */
describe('NodePage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /** Opens the node's page; `answer` answers the read of the node itself. */
  async function render(
    name: string,
    answer: (read: TestRequest) => Promise<void>,
    subnets = NO_SWARM,
    // The answer of ending a window by hand is that of a node that is not in maintenance.
    maintenance = 'endNodeMaintenance',
  ): Promise<OpenedRoute> {
    // Higher than the page: one that scrolls is no stable picture.
    await page.viewport(1280, name === 'laptop' ? 2800 : 2200);
    const opened = await openRoute(`/nodes/${name}`);
    await answer(http.expectOne(`${API}/nodes/${name}`));
    http
      .expectOne(`${API}/nodes/${name}/paths`)
      .flush(
        name === 'laptop'
          ? await goldenMaster(NODES, 'listNodePaths', PROVIDER)
          : await goldenMaster(NONE, 'listDirectConnections', PROVIDER),
      );
    http.expectOne(`${API}/nodes`).flush(await goldenMaster(NODES, 'listNodes', PROVIDER));
    http
      .expectOne(`${API}/resources`)
      .flush(await goldenMaster(RESOURCES, 'listNodeResources', PROVIDER));
    http.expectOne(`${API}/subnets`).flush(await goldenMaster(subnets, 'listSubnets', PROVIDER));
    http
      .expectOne(`${API}/direct-connections`)
      .flush(await goldenMaster(NODES, 'listDirectConnections', PROVIDER));
    http
      .expectOne(`${API}/suggestions`)
      .flush(await goldenMaster(NONE, 'listSuggestions', PROVIDER));
    if (name === 'laptop') {
      await opened.idle();
      http
        .expectOne(`${API}/nodes/${name}/maintenance`)
        .flush(await goldenMaster(MAINTAINED, maintenance, PROVIDER));
    }
    await opened.settled();
    return opened;
  }
  const laptop = async (read: TestRequest) =>
    read.flush(await goldenMaster(NODES, 'getNode', PROVIDER));

  /** Follows `link` and leaves the page it opens unanswered. */
  async function follow(opened: OpenedRoute, link: string, to: string) {
    await userEvent.click(page.elementLocator(opened.page).getByRole('link', { name: link }));
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe(to));
    await opened.idle();
    http.match(() => true).forEach((read) => read.flush(null, { status: 404, statusText: '' }));
  }

  it.each(['loaded', 'shell menus'])(
    'shows how a node is connected, its machine and its settings (%s)',
    async (picture) => {
      const opened = await render('laptop', laptop);
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('heading', { name: 'laptop' })).toBeVisible();
      await expect.element(view.getByText('tcp/22')).toBeVisible();
      await expect.element(view.getByText('not measurable: its agent')).toBeVisible();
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

  it('is no wider than a phone: a wide table scrolls in its own box (qits-5547)', async () => {
    const opened = await render('laptop', laptop);
    await page.viewport(390, 844);
    expect(opened.page.querySelector('table')).not.toBeNull();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
  });

  it('leave-node services: a machine of a swarm leads to the services (qits-5769)', async () => {
    // The one recorded node in a swarm is the answer of the switch of its allotments.
    const opened = await render(
      'laptop',
      async (read) => read.flush(await goldenMaster(IN_SWARM, 'putAllotmentsState', PROVIDER)),
      TWO_SWARMS,
    );
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('in-swarm', { kind: 'DATA' });
    await follow(opened, 'See the services of the swarms', '/nodes/-/services');
  });

  /** The maintenance windows (qits-5349); `maintenance-form.browser.spec.ts` has the lists of containers. */
  it('shows the maintenance that holds, and changes it only after a question', async () => {
    // The node as recorded without one, so nothing under its name says it: the one with a maintenance
    // has Docker, and no recording lists the containers of one node.
    const opened = await render('laptop', laptop, NO_SWARM, 'getNodeMaintenance');
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByText('In maintenance since')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('in-maintenance', { kind: 'DATA' });
    await page.viewport(390, 844);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    // Beside the wide table, not at its end (qits-5915).
    const remove = opened.page.querySelector('[data-recurring] button')!.getBoundingClientRect();
    expect(remove.right).toBeLessThanOrEqual(390);
    await page.viewport(1280, 2800);
    await userEvent.click(view.getByRole('button', { name: 'Change…' }));
    await userEvent.fill(view.getByLabelText('Ends at'), '');
    await userEvent.click(view.getByRole('button', { name: 'Save window' }));
    await opened.idle();
    http
      .expectOne(`${API}/nodes/laptop/maintenance`)
      .flush(await goldenMaster(MAINTAINED, 'getNodeMaintenance', PROVIDER));
    await opened.settled();
    await expect.element(view.getByText('No container runs there now.')).toBeVisible();
    await expect
      .element(view.getByRole('button', { name: 'Save window and stop containers' }))
      .toBeEnabled();
  });

  it('plans a maintenance, and offers no stop where a workspace runs', async () => {
    const opened = await render('laptop', laptop);
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Start or plan maintenance…' }));
    await userEvent.click(view.getByRole('button', { name: 'Start maintenance' }));
    await opened.idle();
    http
      .expectOne(`${API}/nodes/laptop/maintenance`)
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.idle();
    http
      .expectOne(`${API}/nodes/laptop/maintenance`)
      .flush(await goldenMaster(MAINTAINED, 'endNodeMaintenance', PROVIDER));
    await opened.settled();
    await expect.element(view.getByText('Stopping them is not offered')).toBeVisible();
    await expect
      .element(view.getByText('Only an administrator may change the maintenance'))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('maintenance-refused', { kind: 'ERROR' });
  });

  it('edits a setting in place, and says what Remove does before it does it', async () => {
    const opened = await render('laptop', laptop);
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Edit allowed ports' }));
    const field = view.getByRole('textbox', { name: 'Allowed ports' });
    await expect.element(field).toHaveFocus();
    await userEvent.fill(field, 'icmp/1');
    await userEvent.click(view.getByRole('button', { name: 'Save', exact: true }));
    await expect.element(view.getByText('“icmp/1” is no port.')).toBeVisible();
    await userEvent.click(view.getByRole('button', { name: 'Remove…' }));
    await expect.element(view.getByRole('alertdialog')).toMatchTextContent('It loses its key');
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('editing', { kind: 'DATA' });
  });

  it('shows the conflict of the subnets of its swarm', async () => {
    const opened = await render('laptop', laptop, TWO_SWARMS);
    const view = page.elementLocator(opened.page);
    await expect
      .element(view.getByRole('list', { name: 'Subnet conflicts' }))
      .toMatchTextContent('10.0.0.0/8 of the swarm of laptop overlaps with');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('subnet-conflict', { kind: 'DATA' });
  });

  it('saves a subnet that conflicts, and says why the switch is not possible', async () => {
    const opened = await render('laptop', laptop);
    const view = page.elementLocator(opened.page);
    await userEvent.fill(view.getByRole('textbox', { name: 'Subnet' }), '172.17.0.0/20');
    await expect.element(view.getByText('Save a subnet first.')).toBeVisible();
    await userEvent.click(view.getByRole('button', { name: 'Save subnet' }));
    await opened.idle();
    http
      .expectOne(`${API}/nodes/laptop/swarm-subnet`)
      .flush(await goldenMaster(CONFLICTING, 'putSwarmSubnet', PROVIDER));
    await opened.idle();
    http
      .expectOne(`${API}/subnets`)
      .flush(await goldenMaster(CONFLICTING, 'listSubnets', PROVIDER));
    await opened.settled();
    await expect.element(view.getByRole('button', { name: 'Switch to swarm…' })).toBeDisabled();
    await expect
      .element(view.getByRole('list', { name: 'What the saved subnet overlaps with' }))
      .toMatchTextContent('the Docker network bridge of platform');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('swarm-subnet-conflicts', { kind: 'DATA' });
  });

  it.each(['asked', 'refused'])(
    'asks before it switches the node to a swarm, and says a refusal (%s)',
    async (picture) => {
      const opened = await render('laptop', laptop, WITH_SUBNET);
      const view = page.elementLocator(opened.page);
      await userEvent.click(view.getByRole('button', { name: 'Switch to swarm…' }));
      await expect
        .element(view.getByRole('alertdialog', { name: 'Switch to swarm' }))
        .toMatchTextContent('172.16.0.0/20');
      if (picture === 'asked') {
        await opened.settled();
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('switch-asked', { kind: 'DATA' });
        return;
      }
      await userEvent.click(view.getByRole('button', { name: 'Switch laptop to swarm' }));
      await opened.idle();
      const refusal = (await goldenMaster(UNREPORTED, 'createNodeSwarm', PROVIDER)) as object;
      http
        .expectOne(`${API}/nodes/laptop/swarm`)
        .flush(refusal, { status: 409, statusText: 'Conflict' });
      await opened.idle();
      http
        .expectOne(`${API}/subnets`)
        .flush(await goldenMaster(WITH_SUBNET, 'listSubnets', PROVIDER));
      await opened.settled();
      await expect.element(view.getByText('it is not known whether')).toBeVisible();
      await expect
        .element(page.elementLocator(opened.frame))
        .toMatchScreenshot('switch-refused', { kind: 'ERROR' });
    },
  );

  it('shows why the last switch to a swarm failed', async () => {
    const opened = await render('laptop', laptop, SWITCH_FAILED);
    const view = page.elementLocator(opened.page);
    await expect
      .element(view.getByText('Failed: Docker cannot make the ingress network'))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('switch-failed', { kind: 'DATA' });
  });

  it('shows a target that has not joined, with its unused invite', async () => {
    const opened = await render('spare', async (read) => {
      const made = await goldenMaster<{ node: object }>(NOT_JOINED, 'createJoinToken', PROVIDER);
      read.flush(made.node);
    });
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('button', { name: 'Take the invite back' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('invited', { kind: 'DATA' });
    await follow(opened, 'Invite it', '/nodes/-/add?target=spare');
  });

  it('says that there is no such node, and leads back', async () => {
    await page.viewport(1280, 900);
    const opened = await openRoute('/nodes/nowhere');
    const missing = (await goldenMaster(UNKNOWN, 'getNode', PROVIDER)) as object;
    http.expectOne(`${API}/nodes/nowhere`).flush(missing, { status: 404, statusText: 'Not Found' });
    http
      .expectOne(`${API}/nodes/nowhere/paths`)
      .flush((await goldenMaster(UNKNOWN, 'listNodePaths', PROVIDER)) as object, {
        status: 404,
        statusText: 'Not Found',
      });
    http.expectOne(`${API}/nodes`).flush(await goldenMaster(NODES, 'listNodes', PROVIDER));
    http
      .expectOne(`${API}/resources`)
      .flush(await goldenMaster(RESOURCES, 'listNodeResources', PROVIDER));
    http.expectOne(`${API}/subnets`).flush(await goldenMaster(NO_SWARM, 'listSubnets', PROVIDER));
    http
      .expectOne(`${API}/direct-connections`)
      .flush(await goldenMaster(NODES, 'listDirectConnections', PROVIDER));
    http
      .expectOne(`${API}/suggestions`)
      .flush(await goldenMaster(NONE, 'listSuggestions', PROVIDER));
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('missing', { kind: 'ERROR' });
    await follow(opened, 'See all nodes', '/nodes');
  });
});
