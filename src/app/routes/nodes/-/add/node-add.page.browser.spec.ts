import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { freezeDocument, freezeElement } from '@qits/angular';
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
const NONE = 'no nodes, asked by an admin';
const NOT_JOINED = 'a target that has not joined, asked by an admin';
const TAKEN = 'a node to create or rename whose name another has, asked by an admin';
const NO_OUTSIDE = 'a service without a public address, asked by an admin for a machine outside';

/**
 * Screenshots of adding a node, inside the shell, from nodes-control's golden masters. The token in
 * them is the recording's, which joins nothing.
 */
describe('NodeAddPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideAppRoute()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  const reads = (path: string) => http.expectOne((request) => request.url.endsWith(path));

  async function render(url: string): Promise<OpenedRoute> {
    await page.viewport(1280, 900);
    const opened = await openRoute(url);
    reads('/nodes/api/nodes').flush(await goldenMaster(NODES, 'listNodes', PROVIDER));
    await opened.settled();
    return opened;
  }

  /** Lets the overview it left for go unanswered. */
  async function leftForOverview(opened: OpenedRoute) {
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/nodes'));
    await opened.idle();
    http.match(() => true).forEach((read) => read.flush(null, { status: 404, statusText: '' }));
  }

  it.each(['form', 'shell menus'])(
    'asks for the machine, the lifetime and the memory limit (%s)',
    async (picture) => {
      const opened = await render('/nodes/-/add?target=laptop');
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('combobox', { name: 'Machine' })).toHaveValue('laptop');
      await expect.element(view.getByText('This node has a machine already.')).toBeVisible();
      if (picture === 'form') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('form', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'form');
      }
      await userEvent.click(view.getByRole('link', { name: 'Back to the overview' }));
      await leftForOverview(opened);
    },
  );

  it('asks for the name of a new machine, and says at it that it is taken (nodes-143)', async () => {
    const opened = await render('/nodes/-/add');
    const view = page.elementLocator(opened.page);
    const name = view.getByRole('textbox', { name: 'Name of the machine' });
    await userEvent.fill(name, 'laptop');
    await userEvent.click(view.getByRole('button', { name: 'Make the invite' }));
    await opened.settled();
    reads('/nodes/api/join-tokens').flush(await goldenMaster(TAKEN, 'createJoinToken', PROVIDER), {
      status: 409,
      statusText: 'Conflict',
    });
    await opened.settled();
    await expect.element(view.getByText('There is a node of this name already.')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('name-taken', { kind: 'DATA' });
    await userEvent.click(view.getByRole('link', { name: 'Back to the overview' }));
    await leftForOverview(opened);
  });

  it('says beside the checkbox why no machine outside can join', async () => {
    const opened = await render('/nodes/-/add?target=spare');
    const view = page.elementLocator(opened.page);
    const outside = view.getByRole('checkbox', { name: 'This machine is outside' });
    await userEvent.click(outside);
    await userEvent.click(view.getByRole('button', { name: 'Make the invite' }));
    await opened.settled();
    reads('/nodes/api/join-tokens').flush(
      await goldenMaster(NO_OUTSIDE, 'createJoinToken', PROVIDER),
      { status: 409, statusText: 'Conflict' },
    );
    await opened.settled();
    await expect.element(outside).toBeChecked();
    await expect.element(view.getByText('a machine outside cannot join yet')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('outside', { kind: 'DATA' });
    await userEvent.click(view.getByRole('link', { name: 'Back to the overview' }));
    await leftForOverview(opened);
  });

  it('shows the line with the token once', async () => {
    const opened = await render('/nodes/-/add?target=spare');
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Make the invite' }));
    await opened.settled();
    const invited = (await goldenMaster(NOT_JOINED, 'createJoinToken', PROVIDER)) as {
      token: string;
      line: string;
    };
    reads('/nodes/api/join-tokens').flush(invited, { status: 201, statusText: 'Created' });
    await opened.settled();
    await expect.element(view.getByRole('button', { name: 'Copy' })).toBeVisible();
    await expect.element(view.getByRole('code')).toBeVisible();
    const code = opened.page.querySelector('[data-join-line] code');
    expect(code).not.toBeNull();
    for (const frozen of [
      freezeDocument(document, { maxBytes: Infinity }),
      freezeDocument(document, { picked: code! }),
      freezeElement(code!),
    ]) {
      expect(frozen?.html).toBeDefined();
      expect(frozen!.html).not.toContain(invited.token);
      expect(frozen!.html).not.toContain(invited.line);
      expect(frozen!.html).toContain('[redacted]');
    }
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('invited', { kind: 'DATA' });
    await userEvent.click(view.getByRole('button', { name: 'Done' }));
    await leftForOverview(opened);
  });

  it('offers to remove an unjoined node after taking its invite back (qits-6013)', async () => {
    const opened = await render('/nodes/-/add?target=spare');
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Make the invite' }));
    await opened.settled();
    reads('/nodes/api/join-tokens').flush(
      await goldenMaster(NOT_JOINED, 'createJoinToken', PROVIDER),
      { status: 201, statusText: 'Created' },
    );
    await opened.settled();
    await userEvent.click(view.getByRole('button', { name: 'Take the invite back' }));
    await opened.idle();
    reads('/nodes/api/nodes/spare/join-token').flush(
      await goldenMaster(NODES, 'revokeJoinToken', PROVIDER),
    );
    await opened.idle();
    reads('/nodes/api/nodes').flush(await goldenMaster(NODES, 'listNodes', PROVIDER));
    await opened.settled();
    await expect.element(view.getByText('The invite of spare is taken back.')).toBeVisible();
    await userEvent.click(view.getByRole('button', { name: 'Remove spare from the list' }));
    await opened.idle();
    // `NODE_DELETE` is status-only; the 200 golden master writes `?leaveBehind=true` into `path`
    // and is not in the pact, so answer with 204.
    reads('/nodes/api/nodes/spare/entry').flush(null, { status: 204, statusText: 'No Content' });
    await opened.idle();
    reads('/nodes/api/nodes').flush(await goldenMaster(NONE, 'listNodes', PROVIDER));
    await opened.settled();
    await expect.element(view.getByText('spare is removed from the list.')).toBeVisible();
    await expect.element(view.getByRole('combobox', { name: 'Machine' })).toHaveValue('');
  });

  it('adds a public-endpoint node and shows its redacted install line (qits-5995)', async () => {
    const opened = await render('/nodes/-/add?kind=public-endpoint');
    const view = page.elementLocator(opened.page);
    await userEvent.fill(
      view.getByRole('textbox', { name: 'Name of the public endpoint' }),
      'edge-eu',
    );
    await userEvent.fill(
      view.getByRole('textbox', { name: 'Public IPv4 addresses' }),
      '203.0.113.10',
    );
    await userEvent.click(view.getByRole('button', { name: 'Add public endpoint' }));
    await opened.settled();
    const invited = (await goldenMaster(
      'a signed public-ingress release, asked by an admin',
      'createPublicEndpoint',
      PROVIDER,
    )) as { enrollToken: string; line: string };
    reads('/nodes/api/public-endpoints').flush(invited, { status: 201, statusText: 'Created' });
    await opened.settled();
    await expect.element(view.getByRole('button', { name: 'Copy' })).toBeVisible();
    const code = opened.page.querySelector('[data-public-endpoint-line] code');
    expect(code).not.toBeNull();
    for (const frozen of [
      freezeDocument(document, { maxBytes: Infinity }),
      freezeDocument(document, { picked: code! }),
      freezeElement(code!),
    ]) {
      expect(frozen?.html).toBeDefined();
      expect(frozen!.html).not.toContain(invited.enrollToken);
      expect(frozen!.html).not.toContain(invited.line);
      expect(frozen!.html).toContain('[redacted]');
    }
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('public-endpoint-invited', { kind: 'DATA' });
    await userEvent.click(view.getByRole('button', { name: 'Done' }));
    await leftForOverview(opened);
  });
});
