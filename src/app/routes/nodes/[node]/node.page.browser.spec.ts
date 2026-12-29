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
const DOCKER = 'a node with Docker, asked by an admin';
const ALLOTMENTS = 'a node with allotments, asked by an admin';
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
  ): Promise<OpenedRoute> {
    await page.viewport(1280, 2200);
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

  it('shows the containers and the memory for each service of a node with Docker', async () => {
    const opened = await render('laptop', async (read) =>
      read.flush(await goldenMaster(DOCKER, 'getNode', PROVIDER)),
    );
    http
      .expectOne(`${API}/containers?node=laptop`)
      .flush(await goldenMaster(DOCKER, 'listContainers', PROVIDER));
    http
      .expectOne(`${API}/orphans?node=laptop`)
      .flush(await goldenMaster(DOCKER, 'listOrphans', PROVIDER));
    http
      .expectOne(`${API}/allotments?node=laptop`)
      .flush(await goldenMaster(ALLOTMENTS, 'listAllotments', PROVIDER));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect
      .element(view.getByRole('heading', { name: 'Memory for each service' }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('docker', { kind: 'DATA' });
  });

  it('is no wider than a phone: a wide table scrolls in its own box (qits-5547)', async () => {
    const opened = await render('laptop', laptop);
    await page.viewport(390, 844);
    expect(opened.page.querySelector('table')).not.toBeNull();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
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
