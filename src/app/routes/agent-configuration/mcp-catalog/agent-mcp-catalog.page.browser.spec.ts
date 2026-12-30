import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { page } from 'vitest/browser';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';

const SURFACES = '/projects/api/agent-surfaces';
const LOGINS = '/workspaces/api/logins';
const CATALOG = '/projects/api/agent-mcp-catalog';
const FORBIDDEN = { status: 403, statusText: 'Forbidden' } as const;

/**
 * Screenshots of the external MCP server catalog (qits-3054) inside the shell with no project
 * open. qits-projects records no answer of `listAgentMcpCatalog` yet, so the catalog is shown
 * refused (403: the administrators' notice), failed (500, Retry) or still loading. Its entries,
 * the form's add, edit and remove are the plain spec's.
 */
describe('AgentMcpCatalogPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  async function open(): Promise<OpenedRoute> {
    await page.viewport(1140, 900);
    return openRoute('/agent-configuration/mcp-catalog');
  }

  it.each(['refused', 'shell menus'])(
    'says the catalog is for administrators (%s)',
    async (picture) => {
      const opened = await open();
      http.expectOne(CATALOG).flush(null, FORBIDDEN);
      await opened.settled();
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { level: 1 }))
        .toHaveTextContent('External MCP servers');
      await expect.element(view.getByRole('status')).toMatchTextContent('qits:admin');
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
      const opened = await open();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      http.expectOne(CATALOG).flush(null, { status: 500, statusText: 'Error' });
      await opened.settled();
      await expect.element(view).toMatchTextContent('The catalog could not be read.');
      if (picture === 'unavailable') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('unavailable', { kind: 'ERROR' });
      }
    },
  );

  it('leave-agent-mcp-catalog list: the back link opens the agent configuration', async () => {
    const opened = await open();
    http.expectOne(CATALOG).flush(null, FORBIDDEN);
    await opened.settled();
    const link = page
      .elementLocator(opened.page)
      .getByRole('link', { name: '← All session surfaces' });
    await expect.element(link).toHaveAttribute('href', '/agent-configuration');
    await link.click();
    await opened.idle();
    http.expectOne(SURFACES).flush(null, FORBIDDEN);
    http.expectOne(LOGINS).flush(null, FORBIDDEN);
    await opened.settled();
    expect(TestBed.inject(Router).url).toBe('/agent-configuration');
  });
});
