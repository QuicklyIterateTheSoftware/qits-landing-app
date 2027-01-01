import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { page } from 'vitest/browser';
import { goldenMaster } from '../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../testing/browser/shell-menus';

const SURFACES = '/projects/api/agent-surfaces';
const LOGINS = '/workspaces/api/logins';
const CAPABILITIES = '/projects/api/agent-capabilities';
const CATALOG = '/projects/api/agent-mcp-catalog';
const FORBIDDEN = { status: 403, statusText: 'Forbidden' } as const;
const REPORTED = 'a container reported its harness capabilities';

/**
 * Screenshots of one session surface's read-only page (qits-3054, qits-6154),
 * `/agent-configuration/surfaces/project.work`, inside the shell with no project open.
 * qits-projects records no answer of `listAgentSurfaces` yet, so the surface is shown refused
 * (403: the administrators' notice), failed (500, Retry) or still loading; its capabilities read is
 * answered with the recording "a container reported its harness capabilities". The loaded read-only
 * fields are covered by the plain spec.
 *
 * Its links (back to the list, Skills and subagents, External MCP servers) show in every state,
 * and each is followed once.
 */
describe('AgentSurfacePage (screenshots)', () => {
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
    return openRoute('/agent-configuration/surfaces/project.work');
  }

  async function answer(opened: OpenedRoute, surfaces: { status: number; statusText: string }) {
    http.expectOne(SURFACES).flush(null, surfaces);
    http.expectOne(CAPABILITIES).flush(await goldenMaster(REPORTED, 'getAgentCapabilities'));
    await opened.settled();
  }

  async function refused(): Promise<OpenedRoute> {
    const opened = await open();
    await answer(opened, FORBIDDEN);
    return opened;
  }

  it.each(['refused', 'shell menus'])(
    'names the surface and says its settings are for administrators (%s)',
    async (picture) => {
      const opened = await refused();
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { level: 1 }))
        .toHaveTextContent('Front desk agent');
      await expect.element(view.getByRole('status')).toMatchTextContent('qits:admin');
      await expect.element(view).toMatchTextContent('project.work');
      await expect.element(view).toMatchTextContent('defined in code and read-only here');
      await expect.element(view).not.toMatchTextContent('Edited');
      expect(opened.page.querySelector('form')).toBeNull();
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
      await answer(opened, { status: 500, statusText: 'Error' });
      await expect.element(view).toMatchTextContent('This surface could not be read.');
      if (picture === 'unavailable') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('unavailable', { kind: 'ERROR' });
      }
    },
  );

  it('leave-agent-surface list: the back link opens the agent configuration', async () => {
    const opened = await refused();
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

  it('open-agent-surface-skills open: Skills and subagents opens the surface’s skills page', async () => {
    const opened = await refused();
    const link = page
      .elementLocator(opened.page)
      .getByRole('link', { name: 'Skills and subagents' });
    await expect
      .element(link)
      .toHaveAttribute('href', '/agent-configuration/surfaces/project.work/skills');
    await link.click();
    await opened.settled();
    expect(TestBed.inject(Router).url).toBe('/agent-configuration/surfaces/project.work/skills');
  });

  it('open-agent-surface-catalog open: External MCP servers opens the catalog', async () => {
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
