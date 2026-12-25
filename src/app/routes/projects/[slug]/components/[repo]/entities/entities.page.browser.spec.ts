import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { goldenMaster } from '../../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../testing/browser/shell-menus';
import { leftFor } from '../../../../../../../testing/browser/contracts-bundles';
import {
  databaseDiagramAnswer,
  databaseEntityMapAnswer,
  databaseIndexAnswer,
} from '../../../../../../../testing/browser/database-files';
import type { DatabaseName } from '../../../../../../../testing/database-diagrams';

/**
 * Screenshots of a repository's entity map inside the shell (`openRoute`), answered with
 * qits-artifacts' recording of "a published contracts bundle with an entity map":
 * `@contracts/qits-projects` at 2100.1.0, naming qits-projects-service, whose `entities.json`
 * holds Project, Repository and WorkEntity (domain) and LegacyPlacement (technical). The case
 * without a bundle is "a published docs site", whose catalog has no `@contracts/` site.
 *
 * That recording holds no database diagram (its `database/index.json` is answered 404). The graph is
 * shown on the diagrams qits-projects and qits-maintenance publish (`database-files.ts`).
 *
 * An entity's name is a declared exit (`open-listed-entity` `entity`, epic qits-2000), shown by
 * `loaded` and followed once; the page it leaves for is its own spec's (`leftFor`).
 */
const CONTRACTS = 'a published contracts bundle with an entity map';

/** Higher than the longest page with a graph is on a phone. */
const PHONE_HEIGHT = 3600;

const WIDTHS = ['PHONE', 'TABLET', 'DESKTOP'] as const;

describe('EntitiesPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  const open = (repo: string, query = '') =>
    openRoute((project) => `/projects/${project.slug}/components/${repo}/entities${query}`);

  /** Answers the catalog, the contracts site's versions and its `entities.json`. */
  async function answerBundle(opened: OpenedRoute, database?: DatabaseName) {
    http
      .expectOne('/artifacts/docs/docs')
      .flush(await goldenMaster(CONTRACTS, 'listDocsSites', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne((req) => req.url.endsWith('/artifacts/docs/docs/%40contracts%2Fqits-projects'))
      .flush(await goldenMaster(CONTRACTS, 'listDocsVersions', 'qits-artifacts'));
    await opened.settled();
    http
      .expectOne((req) => req.url.endsWith('/entities.json'))
      .flush(
        database
          ? await databaseEntityMapAnswer(database)
          : await goldenMaster(CONTRACTS, 'getDocsFile', 'qits-artifacts'),
      );
    const index = http.expectOne((req) => req.url.endsWith('/database%2Findex.json'));
    if (!database) {
      index.flush(null, { status: 404, statusText: 'Not Found' });
      await opened.settled();
      return;
    }
    index.flush(databaseIndexAnswer(database));
    await opened.settled();
    http
      .expectOne((req) => req.url.endsWith(`/database%2F${database}.md`))
      .flush(await databaseDiagramAnswer(database));
    await opened.settled();
  }

  /** The page of `database`'s tables at `width`, its graph drawn. */
  async function openGraph(database: DatabaseName, query: string, width: number, height: number) {
    await page.viewport(width, height);
    const opened = await open('qits-projects-service', query);
    await answerBundle(opened, database);
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('button', { name: 'Zoom in' })).toBeVisible();
    await commands.parkPointer();
    return { opened, view };
  }

  /**
   * The page in one width: these are the largest pictures of the app, and all widths in one test left
   * it too little time on a slow node (qits-5351). A picture is drawn only as far down as the window
   * reaches, and on a phone the page is longer and the canvas at most 80 percent of the window high:
   * so the phone's window is `PHONE_HEIGHT` high.
   */
  async function shoot(opened: OpenedRoute, name: string, width: (typeof WIDTHS)[number]) {
    const frame = expect.element(page.elementLocator(opened.frame));
    if (width === 'PHONE') {
      await page.viewport(window.innerWidth, PHONE_HEIGHT);
      await frame.toMatchScreenshot(name, {
        kind: 'DATA',
        viewports: ['PHONE'],
        reason: 'the other widths are shot by tests of their own',
      });
    } else if (width === 'TABLET') {
      await frame.toMatchScreenshot(name, {
        kind: 'DATA',
        viewports: ['TABLET'],
        reason: 'the other widths are shot by tests of their own',
      });
    } else {
      await frame.toMatchScreenshot(name, {
        kind: 'DATA',
        viewports: ['DESKTOP'],
        reason: 'the other widths are shot by tests of their own',
      });
    }
  }

  it.each(WIDTHS)('draws the largest unit whole, a card per table (%s)', async (width) => {
    const { opened, view } = await openGraph('projects', '', 1280, 1800);
    await expect.element(view.getByText('Persistence unit projects: 35 tables.')).toBeVisible();
    expect(opened.page.querySelectorAll('[data-table]')).toHaveLength(35);
    expect(opened.page.querySelectorAll('[data-table] a')).toHaveLength(35);
    expect(opened.page.querySelectorAll('[data-line]')).toHaveLength(33);
    expect(opened.page.textContent).not.toContain('erDiagram');
    await shoot(opened, 'graph', width);
  });

  it.each(WIDTHS)('draws a unit of many tables with few foreign keys (%s)', async (width) => {
    const { opened } = await openGraph('maintenance', '', 1280, 1300);
    expect(opened.page.querySelectorAll('[data-line]')).toHaveLength(3);
    await shoot(opened, 'graph-few-lines', width);
  });

  it.each(WIDTHS)('narrows the graph by marking (%s)', async (width) => {
    const { opened, view } = await openGraph('projects', '', 1280, 1500);
    await view.getByRole('combobox', { name: 'Marking' }).selectOptions('domain');
    await opened.settled();
    await expect.element(view.getByText('projects: 31 of 35 tables.')).toBeVisible();
    expect(TestBed.inject(Router).url).toContain('marking=domain');
    await commands.parkPointer();
    await shoot(opened, 'graph-marking', width);
  });

  it.each(WIDTHS)(
    'narrows the graph to a table and what is around it, and shows all again (%s)',
    async (width) => {
      const { opened, view } = await openGraph('projects', '', 1280, 1000);
      await view.getByRole('combobox', { name: 'Table' }).fill('pitch');
      await opened.settled();
      await expect.element(view.getByText('projects: 3 of 35 tables.')).toBeVisible();
      await view
        .getByRole('combobox', { name: 'And what is related to it' })
        .selectOptions('up to 2 foreign keys away');
      await opened.settled();
      await expect.element(view.getByText('projects: 8 of 35 tables.')).toBeVisible();
      expect(TestBed.inject(Router).url).toMatch(/table=pitch&steps=2$/);
      await commands.parkPointer();
      await shoot(opened, 'graph-steps', width);
      await view.getByRole('button', { name: 'Show all' }).click();
      await opened.settled();
      await expect.element(view.getByText('projects: 35 tables.')).toBeVisible();
      expect(TestBed.inject(Router).url).not.toContain('?');
    },
  );

  it.each(WIDTHS)('shows the graph as narrowed as the address says (%s)', async (width) => {
    const { opened } = await openGraph('projects', '?table=entity&steps=1', 1280, 1000);
    expect(opened.page.querySelectorAll('[data-table]')).toHaveLength(12);
    await shoot(opened, 'graph-around', width);
  });

  it('open-listed-entity entity: a table’s card opens its entity’s page', async () => {
    const { opened, view } = await openGraph('projects', '?table=pitch', 1280, 1000);
    // The card, not its name: the whole of it is the link.
    await view.getByText('pitch_id', { exact: true }).click({ force: true });
    await commands.parkPointer();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-listed-entity:entity',
    ]);
    expect(decodeURIComponent(TestBed.inject(Router).url)).toContain(
      '/internal/store.PitchVersion',
    );
  });

  it.each(['loaded', 'shell menus'])(
    'lists the entities grouped by marking (%s)',
    async (picture) => {
      const opened = await open('qits-projects-service');
      await answerBundle(opened);
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('heading', { name: 'domain 3' })).toBeVisible();
      await expect.element(view.getByRole('heading', { name: 'technical 1' })).toBeVisible();
      await expect.element(view.getByRole('link', { name: 'LegacyPlacement' })).toBeVisible();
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

  it('open-listed-entity entity: an entity’s name opens its page', async () => {
    const opened = await open('qits-projects-service');
    await answerBundle(opened);
    const view = page.elementLocator(opened.page);
    await view.getByRole('link', { name: 'LegacyPlacement' }).click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-listed-entity:entity',
    ]);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/qits-projects-service/entities/eu.wohlben.qits.entities.domain.LegacyPlacement`,
    );
  });

  it('says so when no contracts bundle is published for the repository', async () => {
    const opened = await open('qits-projects-service');
    http
      .expectOne('/artifacts/docs/docs')
      .flush(await goldenMaster('a published docs site', 'listDocsSites', 'qits-artifacts'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect
      .element(view)
      .toMatchTextContent('No contracts bundle is published for qits-projects-service.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('none', { kind: 'NO_DATA' });
  });
});
