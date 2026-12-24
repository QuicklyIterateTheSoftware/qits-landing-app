import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../testing/browser/shell-menus';
import { provideTestPlatformOrigins } from '../../../../../testing/platform-origins';

const PROVIDER = 'nodes-control';
const NODES = 'nodes, asked by an admin';
const NOT_JOINED = 'a target that has not joined, asked by an admin';

/**
 * Screenshots of adding a node, inside the shell, from nodes-control's golden masters. The token in
 * them is the recording's, which joins nothing.
 */
describe('NodeAddPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideAppRoute(),
        // The join command names nodes-control's own address.
        provideTestPlatformOrigins({ nodes: 'https://nodes.example.test' }),
      ],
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

  it('asks for the target, the lifetime and the memory limit', async () => {
    const opened = await render('/nodes/-/add?target=laptop');
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('combobox', { name: 'Target' })).toHaveValue('laptop');
    await expect.element(view.getByText('This target is a node already.')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('form', { kind: 'DATA' });
    await shootShellMenus(opened, 'form');
    await userEvent.click(view.getByRole('link', { name: 'Back to the overview' }));
    await leftForOverview(opened);
  });

  it('shows the command and the token once', async () => {
    const opened = await render('/nodes/-/add?target=spare');
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Make the invite' }));
    await opened.settled();
    reads('/nodes/api/join-tokens').flush(
      await goldenMaster(NOT_JOINED, 'createJoinToken', PROVIDER),
      { status: 201, statusText: 'Created' },
    );
    await opened.settled();
    await expect
      .element(view.getByText('curl -fsSL https://nodes.example.test/join/sh | sudo sh'))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('invited', { kind: 'DATA' });
    await userEvent.click(view.getByRole('button', { name: 'Done' }));
    await leftForOverview(opened);
  });
});
