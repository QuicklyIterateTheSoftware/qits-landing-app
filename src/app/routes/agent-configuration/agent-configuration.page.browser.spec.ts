import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { page } from 'vitest/browser';
import { goldenMaster } from '../../../testing/browser/golden-master';
import { openRoute, provideAppRoute, type OpenedRoute } from '../../../testing/browser/app-route';
import { shootShellMenus } from '../../../testing/browser/shell-menus';
import { signedInAs, signOut } from '../../../testing/browser/signed-in-as';

const SURFACES = '/projects/api/agent-surfaces';
const LOGINS = '/workspaces/api/logins';
const CAPABILITIES = '/projects/api/agent-capabilities';
const CATALOG = '/projects/api/agent-mcp-catalog';
const FORBIDDEN = { status: 403, statusText: 'Forbidden' } as const;

/**
 * Screenshots of the agent configuration (qits-3054) inside the shell (`openRoute`), with no
 * project open. qits-projects records no answer of `listAgentSurfaces` yet, so every case is a
 * status only: the read refused (403, the visitor is no administrator: the notice, and the
 * surfaces this build names, by name), failed (500, Retry) or still open. The loaded list is the
 * plain spec's.
 *
 * A surface's name opens its page (`open-agent-surface`), and External MCP servers the catalog
 * (`open-agent-mcp-catalog`); each next page's reads are refused too, and the surface page's
 * capabilities answered with the recording "a container reported its harness capabilities".
 */
describe('AgentConfigurationPage (screenshots)', () => {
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

  async function refused(): Promise<OpenedRoute> {
    await page.viewport(1140, 900);
    const opened = await openRoute('/agent-configuration');
    http.expectOne(SURFACES).flush(null, FORBIDDEN);
    http
      .expectOne(LOGINS)
      .flush(await goldenMaster('a configured workspace image', 'listLogins', 'qits-workspaces'));
    await opened.settled();
    return opened;
  }

  it.each(['refused', 'shell menus'])(
    'says the settings are for administrators, and lists the known surfaces by name (%s)',
    async (picture) => {
      const opened = await refused();
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { level: 1 }))
        .toHaveTextContent('Agent configuration');
      await expect.element(view.getByRole('status')).toMatchTextContent('qits:admin');
      const list = view.getByRole('list', { name: 'Session surfaces' });
      await expect.element(list.getByRole('link', { name: 'Front desk agent' })).toBeVisible();
      await expect.element(list.getByRole('link', { name: 'Delivery desk' })).toBeVisible();
      await expect.element(list.getByRole('link', { name: 'UI builder agent' })).toBeVisible();
      await expect.element(list.getByRole('link', { name: 'Worker agent' })).toBeVisible();
      await expect
        .element(view)
        .not.toMatchTextContent('This build has no sentence for this surface yet');
      await expect.element(view).not.toMatchTextContent('Edited');
      // The root sidebar's Agent configuration is current on its page.
      const navigation = page
        .elementLocator(opened.frame)
        .getByRole('navigation', { name: 'qits' });
      await expect
        .element(navigation.getByRole('link', { name: 'Agent configuration' }))
        .toHaveAttribute('aria-current', 'page');
      if (picture === 'refused') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('refused', { kind: 'ERROR' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'refused');
      }
    },
  );

  it.each(['loading', 'unavailable'])(
    'marks the page as loading, then offers Retry when the read fails (%s)',
    async (picture) => {
      await page.viewport(1140, 900);
      const opened = await openRoute('/agent-configuration');
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      http.expectOne(SURFACES).flush(null, { status: 500, statusText: 'Error' });
      http.expectOne(LOGINS).flush(null, { status: 500, statusText: 'Error' });
      await opened.settled();
      await expect.element(view).toMatchTextContent('The session surfaces could not be read.');
      await expect.element(view).toMatchTextContent('The harness logins could not be read.');
      await expect.element(view.getByRole('button', { name: 'Retry' }).first()).toBeVisible();
      if (picture === 'unavailable') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('unavailable', { kind: 'ERROR' });
      }
    },
  );

  it('shows the Harness logins sign-in controls for an admin', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [...signedInAs('admin', ['qits:admin']), provideAppRoute()],
    });
    http = TestBed.inject(HttpTestingController);
    await page.viewport(1140, 900);
    const opened = await openRoute('/agent-configuration');
    http.expectOne(SURFACES).flush(null, FORBIDDEN);
    http
      .expectOne(LOGINS)
      .flush(await goldenMaster('a configured workspace image', 'listLogins', 'qits-workspaces'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect
      .element(view.getByRole('button', { name: 'Sign in to Claude Code' }))
      .toBeVisible();
    await expect
      .element(view.getByRole('button', { name: 'Sign in to Antigravity' }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('admin', { kind: 'DATA' });
  });

  it('open-agent-surface surface: a surface’s name opens its page', async () => {
    const opened = await refused();
    const link = page.elementLocator(opened.page).getByRole('link', { name: 'Front desk agent' });
    await expect
      .element(link)
      .toHaveAttribute('href', '/agent-configuration/surfaces/project.work');
    await link.click();
    await opened.idle();
    http.expectOne(SURFACES).flush(null, FORBIDDEN);
    http
      .expectOne(CAPABILITIES)
      .flush(
        await goldenMaster('a container reported its harness capabilities', 'getAgentCapabilities'),
      );
    await opened.settled();
    expect(TestBed.inject(Router).url).toBe('/agent-configuration/surfaces/project.work');
  });

  it('open-agent-mcp-catalog open: External MCP servers opens the catalog', async () => {
    const opened = await refused();
    const link = page
      .elementLocator(opened.page)
      .getByRole('link', { name: 'External MCP servers' });
    await expect.element(link).toHaveAttribute('href', '/agent-configuration/mcp-catalog');
    await link.click();
    await opened.idle();
    http.expectOne(CATALOG).flush(null, FORBIDDEN);
    await opened.settled();
    expect(TestBed.inject(Router).url).toBe('/agent-configuration/mcp-catalog');
  });
});
