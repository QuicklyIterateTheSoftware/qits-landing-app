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
const API = '/nodes/api';

/**
 * Screenshots of a node's page inside the shell ("Nodes › laptop"), from nodes-control's golden
 * masters: laptop, whose direct connection to the gateway fails, and spare, which has an unused
 * invite (the node of the recorded join token's answer).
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
  ): Promise<OpenedRoute> {
    await page.viewport(1280, 1600);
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

  it('edits a setting in place, and says what Remove does before it does it', async () => {
    const opened = await render('laptop', laptop);
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Edit allowed ports' }));
    const field = view.getByRole('textbox', { name: 'Allowed ports' });
    await expect.element(field).toHaveFocus();
    await userEvent.fill(field, 'icmp/1');
    await userEvent.click(view.getByRole('button', { name: 'Save' }));
    await expect.element(view.getByText('“icmp/1” is no port.')).toBeVisible();
    await userEvent.click(view.getByRole('button', { name: 'Remove…' }));
    await expect.element(view.getByRole('alertdialog')).toMatchTextContent('It loses its key');
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('editing', { kind: 'DATA' });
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
