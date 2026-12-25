import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { page } from 'vitest/browser';
import { goldenMaster } from '../../../../../../testing/browser/golden-master';
import { openRoute, provideAppRoute } from '../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../testing/browser/shell-menus';

const FORBIDDEN = { status: 403, statusText: 'Forbidden' } as const;

/**
 * Screenshots of a surface's skills page (qits-3054), reserved and empty: it reads nothing. Its
 * back link opens the surface again (`leave-agent-surface-skills`), whose reads are refused but for
 * the capabilities, answered with the recording "a container reported its harness capabilities".
 */
describe('AgentSurfaceSkillsPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  it.each(['reserved', 'shell menus'])(
    'says skills and subagents are not built yet (%s)',
    async (picture) => {
      await page.viewport(1140, 900);
      const opened = await openRoute('/agent-configuration/surfaces/project.work/skills');
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { level: 1 }))
        .toHaveTextContent('Skills and subagents');
      await expect.element(view).toMatchTextContent('Not built yet.');
      if (picture === 'reserved') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('reserved', { kind: 'NO_DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'reserved');
      }
    },
  );

  it('leave-agent-surface-skills surface: the back link opens the surface', async () => {
    await page.viewport(1140, 900);
    const opened = await openRoute('/agent-configuration/surfaces/project.work/skills');
    const link = page.elementLocator(opened.page).getByRole('link', { name: '← Front desk agent' });
    await expect
      .element(link)
      .toHaveAttribute('href', '/agent-configuration/surfaces/project.work');
    await link.click();
    await opened.idle();
    http.expectOne('/projects/api/agent-surfaces').flush(null, FORBIDDEN);
    http
      .expectOne('/projects/api/agent-capabilities')
      .flush(
        await goldenMaster('a container reported its harness capabilities', 'getAgentCapabilities'),
      );
    http.expectOne('/projects/api/agent-mcp-catalog').flush(null, FORBIDDEN);
    await opened.settled();
    expect(TestBed.inject(Router).url).toBe('/agent-configuration/surfaces/project.work');
  });
});
