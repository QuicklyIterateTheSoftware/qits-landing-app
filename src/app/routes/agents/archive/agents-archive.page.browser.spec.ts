import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords, visibleDataMarks } from '@qits/angular/testing/browser';
import { page } from 'vitest/browser';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';
import { ARCHIVE_PAGE_SIZE } from './agents-archive.page';

const ARCHIVED = 'a project with archived agents';
const ARCHIVED_URL = `/workspaces/api/agents?state=ARCHIVED&limit=${ARCHIVE_PAGE_SIZE}&offset=0`;
const NOW = new Date('2026-01-01T00:04:00Z');

describe('AgentsArchivePage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    vi.useRealTimers();
    await page.viewport(800, 600);
  });

  async function render(height = 900) {
    await page.viewport(1140, height);
    return openRoute('/agents/archive');
  }

  async function answerArchive(opened: OpenedRoute) {
    const projects = await goldenMaster('a project exists', 'listProjects');
    const archived = await goldenMaster(ARCHIVED, 'listAgents', 'qits-workspaces');
    for (const req of http.match('/projects/api/projects')) req.flush(projects);
    http.expectOne(ARCHIVED_URL).flush(archived);
    await opened.settled();
    return archived;
  }

  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
  }

  it.each(['archived-agents', 'shell menus'])(
    'lists archived agents newest-first with filters and data marks (%s)',
    async (picture) => {
      const opened = await render();
      await answerArchive(opened);

      const view = page.elementLocator(opened.page);
      await expect.element(view).toMatchTextContent('Invoice totals are off by one cent');
      await expect.element(view).toMatchTextContent('Export invoices for the accountants');
      await expect.element(view).toMatchTextContent('1 branch');

      const marks = visibleDataMarks(opened.page, document);
      expect(
        marks.some(
          (m) =>
            m.source === 'qits-workspaces-goservice#listAgents' &&
            m.item === 'agentId=00000000-0000-4000-8000-0000000000a3',
        ),
      ).toBe(true);

      if (picture === 'archived-agents') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('archived-agents', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'archived-agents');
      }
    },
  );

  it('open-archived-agent open: an archived agent row opens that agent’s page', async () => {
    const opened = await render();
    await answerArchive(opened);
    const view = page.elementLocator(opened.page);
    await view.getByRole('link', { name: /Invoice totals are off by one cent/ }).click();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-archived-agent:open',
    ]);
    expect(TestBed.inject(Router).url).toBe('/agents/00000000-0000-4000-8000-0000000000a3');
  });

  it.each(['loading', 'error'])(
    'marks the page as loading, then as failed to load (%s)',
    async (picture) => {
      const opened = await render();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      const projects = await goldenMaster('a project exists', 'listProjects');
      for (const req of http.match('/projects/api/projects')) {
        req.flush(projects);
      }
      http.expectOne(ARCHIVED_URL).flush(null, { status: 500, statusText: 'Server Error' });
      await opened.settled();
      await expect.element(view).toMatchTextContent('Archived agents could not be read.');
      if (picture === 'error') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('error', { kind: 'ERROR' });
      }
    },
  );
});
