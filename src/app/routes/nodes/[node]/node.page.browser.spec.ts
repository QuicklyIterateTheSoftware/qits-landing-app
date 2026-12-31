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
import { signedInAs, signOut } from '../../../../testing/browser/signed-in-as';

const PROVIDER = 'nodes-control';
const NODES = 'nodes, asked by an admin';
const NONE = 'no nodes, asked by an admin';
const NOT_JOINED = 'a target that has not joined, asked by an admin';
const UNKNOWN = 'no such target, asked by an admin';
const NO_SWARM = 'a node without a subnet for a swarm, asked by an admin';
const TWO_SWARMS = 'two swarms whose subnets conflict, asked by an admin';
const WITH_SUBNET = 'a node with a subnet for a swarm, asked by an admin';
const CONFLICTING = 'a node whose subnet for a swarm conflicts, asked by an admin';
const SWITCH_FAILED = 'a node whose switch to a swarm failed, asked by an admin';
const UNREPORTED = 'a node beside one whose agent does not report its subnets, asked by an admin';
const IN_SWARM = 'a node with allotments, asked by an admin';
const MAINTAINED = 'a node in maintenance, asked by an admin';
const DOCKER = 'a node with Docker, asked by an admin';
const CLEANED = 'a node with unused images, asked by an admin';
const MIRROR_AGENT = 'a node whose mirror its agent has, asked by an admin';
const MIRROR_RUNNER = 'a node whose mirror the runner of qits-system has, asked by an admin';
const MANAGED = 'a node with managed platform objects, asked by an admin';
const TERMINAL_GLANCES = 'a node with a live glances terminal, asked by an admin';
const BACKUP_CONFIGURED =
  'a Docker node configured as backup host and restore-test node, asked by an admin';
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
    signOut();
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
    await opened.idle();
    for (const read of http.match(`${API}/backup`)) {
      read.flush(await goldenMaster(BACKUP_CONFIGURED, 'getBackup', PROVIDER));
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

  it('plans a maintenance, and offers a stop where a workspace runs', async () => {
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
    await expect.element(view.getByRole('radio', { name: 'Stop them' })).toBeEnabled();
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

  it('offers to remove an unjoined node after taking its invite back (qits-6013)', async () => {
    const opened = await render('spare', async (read) => {
      const made = await goldenMaster<{ node: object }>(NOT_JOINED, 'createJoinToken', PROVIDER);
      read.flush(made.node);
    });
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Take the invite back' }));
    await opened.idle();
    http
      .expectOne(`${API}/nodes/spare/join-token`)
      .flush(await goldenMaster(NODES, 'revokeJoinToken', PROVIDER));
    await opened.idle();
    http.expectOne(`${API}/nodes/spare`).flush(await goldenMaster(NOT_JOINED, 'getNode', PROVIDER));
    http
      .expectOne(`${API}/nodes/spare/paths`)
      .flush(await goldenMaster(NONE, 'listDirectConnections', PROVIDER));
    http.expectOne(`${API}/nodes`).flush(await goldenMaster(NODES, 'listNodes', PROVIDER));
    http.expectOne(`${API}/subnets`).flush(await goldenMaster(NO_SWARM, 'listSubnets', PROVIDER));
    http
      .expectOne(`${API}/direct-connections`)
      .flush(await goldenMaster(NODES, 'listDirectConnections', PROVIDER));
    http
      .expectOne(`${API}/suggestions`)
      .flush(await goldenMaster(NONE, 'listSuggestions', PROVIDER));
    for (const read of http.match(`${API}/backup`)) {
      read.flush(await goldenMaster(BACKUP_CONFIGURED, 'getBackup', PROVIDER));
    }
    await opened.settled();
    await expect.element(view.getByText('The invite is taken back.')).toBeVisible();
    await userEvent.click(view.getByRole('button', { name: 'Remove spare from the list' }));
    await opened.idle();
    // `NODE_DELETE` is status-only; the 200 golden master writes `?leaveBehind=true` into `path`
    // and is not in the pact, so answer with 204.
    http
      .expectOne(`${API}/nodes/spare/entry`)
      .flush(null, { status: 204, statusText: 'No Content' });
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/nodes'));
    await opened.idle();
    http.match(() => true).forEach((read) => read.flush(null, { status: 404, statusText: '' }));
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

  /**
   * Opens a Docker-enabled node with `groups` in the viewer's JWT and `mirrorState` as its mirror.
   */
  async function renderWithMirror(
    groups: readonly string[],
    mirrorState: string,
  ): Promise<OpenedRoute> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [...signedInAs('alice', groups), provideAppRoute()],
    });
    http = TestBed.inject(HttpTestingController);
    await page.viewport(1280, 2800);
    const opened = await openRoute('/nodes/laptop');
    http.expectOne(`${API}/nodes/laptop`).flush(await goldenMaster(DOCKER, 'getNode', PROVIDER));
    http
      .expectOne(`${API}/nodes/laptop/paths`)
      .flush(await goldenMaster(NODES, 'listNodePaths', PROVIDER));
    http.expectOne(`${API}/nodes`).flush(await goldenMaster(NODES, 'listNodes', PROVIDER));
    http.expectOne(`${API}/subnets`).flush(await goldenMaster(NO_SWARM, 'listSubnets', PROVIDER));
    http
      .expectOne(`${API}/direct-connections`)
      .flush(await goldenMaster(NODES, 'listDirectConnections', PROVIDER));
    http
      .expectOne(`${API}/suggestions`)
      .flush(await goldenMaster(NONE, 'listSuggestions', PROVIDER));
    await opened.idle();
    http
      .expectOne(`${API}/nodes/laptop/maintenance`)
      .flush(await goldenMaster(MAINTAINED, 'endNodeMaintenance', PROVIDER));
    for (const read of http.match((r) => r.url.includes(`${API}/allotments`))) {
      read.flush(await goldenMaster(IN_SWARM, 'listAllotments', PROVIDER));
    }
    http
      .expectOne(`${API}/nodes/laptop/mirror`)
      .flush(await goldenMaster(mirrorState, 'getNodeMirror', PROVIDER));
    for (const read of http.match((r) => r.url.includes(`${API}/containers`))) {
      read.flush(await goldenMaster(NONE, 'listDirectConnections', PROVIDER));
    }
    http
      .expectOne(`${API}/nodes/laptop/images`)
      .flush(await goldenMaster(MANAGED, 'listNodeImages', PROVIDER));
    http
      .expectOne(`${API}/nodes/laptop/volumes`)
      .flush(await goldenMaster(MANAGED, 'listNodeVolumes', PROVIDER));
    http
      .expectOne(`${API}/nodes/laptop/configs`)
      .flush(await goldenMaster(MANAGED, 'listNodeConfigs', PROVIDER));
    http
      .expectOne(`${API}/nodes/laptop/secrets`)
      .flush(await goldenMaster(MANAGED, 'listNodeSecrets', PROVIDER));
    http
      .expectOne(`${API}/nodes/laptop/cleanup`)
      .flush(await goldenMaster(CLEANED, 'getNodeCleanup', PROVIDER));
    for (const read of http.match(`${API}/backup`)) {
      read.flush(await goldenMaster(BACKUP_CONFIGURED, 'getBackup', PROVIDER));
    }
    await opened.settled();
    return opened;
  }

  it('lets an admin switch a mirror from runner to agent, reset git and cancel the reset (qits-5792)', async () => {
    const opened = await renderWithMirror(['qits:admin'], MIRROR_RUNNER);
    const view = page.elementLocator(opened.page);
    const section = view.getByRole('region', { name: 'Mirror' });
    await expect
      .element(section.getByText('http://172.20.0.1:47380/artifacts/registry/'))
      .toBeVisible();
    expect(opened.page.querySelector('[data-mirror-address="git"]')).toBeNull();

    await userEvent.click(section.getByRole('button', { name: 'Switch to agent…' }));
    const switchDialog = section.getByRole('alertdialog', { name: 'Switch mirror to agent' });
    await expect.element(switchDialog).toMatchTextContent('Running release steps finish first');
    await expect.element(switchDialog).toMatchTextContent('about 2 hours');

    await userEvent.click(switchDialog.getByRole('button', { name: 'Switch to agent' }));
    await opened.idle();
    const put = http.expectOne(`${API}/nodes/laptop/mirror`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ manager: 'agent' });
    put.flush(await goldenMaster(MIRROR_RUNNER, 'putNodeMirror', PROVIDER));
    await opened.idle();
    http
      .expectOne(`${API}/nodes/laptop/mirror`)
      .flush(await goldenMaster(MIRROR_AGENT, 'getNodeMirror', PROVIDER));
    await opened.settled();

    await userEvent.click(section.getByRole('button', { name: 'Reset git…' }));
    const resetDialog = section.getByRole('alertdialog', { name: 'Reset git mirror' });
    await expect.element(resetDialog).toMatchTextContent('emptied and refilled from the platform');
    await userEvent.click(resetDialog.getByRole('button', { name: 'Reset git' }));
    await opened.idle();
    const post = http.expectOne(`${API}/nodes/laptop/mirror/resets`);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ part: 'git' });
    const withReset = await goldenMaster(MIRROR_AGENT, 'resetNodeMirror', PROVIDER);
    post.flush(withReset);
    await opened.idle();
    http.expectOne(`${API}/nodes/laptop/mirror`).flush(withReset);
    await opened.settled();

    await userEvent.click(section.getByRole('button', { name: 'Cancel git reset' }));
    await opened.idle();
    const del = http.expectOne(`${API}/nodes/laptop/mirror/resets/git`);
    expect(del.request.method).toBe('DELETE');
    const cancelled = await goldenMaster(MIRROR_AGENT, 'deleteMirrorReset', PROVIDER);
    del.flush(cancelled);
    await opened.idle();
    http.expectOne(`${API}/nodes/laptop/mirror`).flush(cancelled);
    await opened.settled();
    await expect.element(section.getByRole('button', { name: 'Reset git…' })).toBeVisible();
  });

  it('shows the mirror state read-only without action buttons for a non-admin viewer (qits-5792)', async () => {
    const opened = await renderWithMirror(['qits:desk'], MIRROR_AGENT);
    const view = page.elementLocator(opened.page);
    const section = view.getByRole('region', { name: 'Mirror' });
    await expect
      .element(section.getByText('http://172.20.0.1:47380/artifacts/registry/'))
      .toBeVisible();
    expect(opened.page.querySelector('[data-mirror-address="git"]')).toBeNull();
    expect(opened.page.querySelector('[data-mirror-actions]')).toBeNull();
    const actionButtons = [
      ...opened.page.querySelectorAll('[data-node-mirror-section] button'),
    ].filter((b) => !b.closest('ui-load-failure'));
    expect(actionButtons).toEqual([]);
  });

  it('opens glances from Load (glances) and shows managed resources without overflow at 390 px (qits-5352)', async () => {
    const opened = await renderWithMirror(['qits:admin'], MIRROR_AGENT);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { name: 'Platform resources' })).toBeVisible();
    await expect.element(view.getByText('swarm-api-key')).toBeVisible();

    await page.viewport(390, 844);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    const main = opened.page.closest('main')!;
    expect(main.scrollWidth).toBeLessThanOrEqual(main.clientWidth);

    await page.viewport(1280, 2800);
    await userEvent.click(view.getByRole('button', { name: 'Load (glances)' }));
    const refused = http.expectOne(`${API}/nodes/laptop/terminals`);
    refused.flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    await expect.element(view.getByText(/Opening a terminal needs/)).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('terminal-refused', { kind: 'ERROR' });

    await userEvent.click(view.getByRole('button', { name: 'Load (glances)' }));
    const post = http.expectOne(`${API}/nodes/laptop/terminals`);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ kind: 'GLANCES' });
    const term = await goldenMaster<{ id: string }>(TERMINAL_GLANCES, 'openTerminal', PROVIDER);
    post.flush(term);
    await vi.waitFor(() =>
      expect(TestBed.inject(Router).url).toBe(`/nodes/-/terminals/${term.id}?node=laptop`),
    );
    await opened.idle();
    http.match(() => true).forEach((read) => read.flush(null, { status: 404, statusText: '' }));
  });

  it('shows a filtered detail view for a public-endpoint node (qits-5995)', async () => {
    const peInvite = (await goldenMaster(
      'a signed public-ingress release, asked by an admin',
      'createPublicEndpoint',
      PROVIDER,
    )) as { node: object };
    const opened = await render('edge-eu', async (read) => read.flush(peInvite.node));
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { name: 'edge-eu' })).toBeVisible();
    await expect.element(view.getByText('public-endpoint')).toBeVisible();
    await expect.element(view.getByText('203.0.113.10')).toBeVisible();
    await expect.element(view.getByText('8443')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('public-endpoint', { kind: 'DATA' });
  });
});
