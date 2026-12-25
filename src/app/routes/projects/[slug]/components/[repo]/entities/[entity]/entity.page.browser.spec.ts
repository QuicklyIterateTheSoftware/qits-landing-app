import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page } from 'vitest/browser';
import { goldenMaster } from '../../../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../../testing/browser/shell-menus';
import {
  answerFile,
  answerTwoSiteCatalog,
  ENTITY_MAP,
  GITHOST,
  INDEX,
  leftFor,
  PROJECTION,
} from '../../../../../../../../testing/browser/contracts-bundles';
import {
  databaseDiagramAnswer,
  databaseEntityMapAnswer,
  databaseIndexAnswer,
  databaseListIndexAnswer,
} from '../../../../../../../../testing/browser/database-files';
import { databaseDiagram } from '../../../../../../../../testing/database-diagrams';
import { trailText } from '../../../../../../../../testing/browser/trail';

/**
 * Screenshots of an entity's page inside the shell (`openRoute`), answered with qits-artifacts'
 * recording of "a published contracts bundle with an entity map" (see
 * `entities.page.browser.spec.ts`): the domain Project, the technical LegacyPlacement, and a class
 * the map does not list; its `golden-masters/index.json` read (which states record each operation)
 * is refused, which the page names. No recording holds a bundle's
 * `database/index.json` (qits-2014), so it is answered 404, as a bundle published before the ER
 * diagrams answers it, and the page says no diagram is published. The graph of the related tables
 * (qits-5221) is shown on the diagram qits-projects publishes (`database-files.ts`).
 *
 * qits-githost-service's entities are qits-2041's (`contracts-bundles.ts`): its map from `a
 * published contracts bundle with a projection entity` (GitProject, a projection of
 * `qits-projects:Project`, and GitRepository, handed out by `getGitRepository`), its index from `a
 * published contracts bundle with a golden-master index`, and the projected application's map
 * from qits-projects' entity map. The page's links are declared exits (epic qits-2000), each
 * followed once: the projected entity (`open-entity-relation` `projectionOf`), a state recording
 * an operation (`open-entity-relation` `recordedIn`) and "← All entities" (`leave-entity`
 * `allEntities`). The page each leaves for is its own spec's (`leftFor`).
 */
const CONTRACTS = 'a published contracts bundle with an entity map';

describe('EntityPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /** The page of `entity` in qits-projects-service's bundle, every read answered. */
  async function open(entity: string) {
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/components/qits-projects-service/entities/${entity}`,
    );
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
      .flush(await goldenMaster(CONTRACTS, 'getDocsFile', 'qits-artifacts'));
    http
      .expectOne((req) => req.url.endsWith('/golden-masters%2Findex.json'))
      // A 404 is a bundle without golden masters (qits-3877); a failed read is any other error.
      .flush(null, { status: 500, statusText: 'Server Error' });
    http
      .expectOne((req) => req.url.endsWith('/database%2Findex.json'))
      .flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
    return opened;
  }

  it.each(['domain', 'shell menus'])(
    'shows a domain entity’s DTOs and operations (%s)',
    async (picture) => {
      const opened = await open('eu.wohlben.qits.entities.domain.Project');
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('heading', { name: 'Project', exact: true }))
        .toBeVisible();
      await expect.element(view).toMatchTextContent('eu.wohlben.qits.entities.dto.ProjectDto');
      await expect.element(view).toMatchTextContent('ProjectMapper.toDto(Project)');
      await expect
        .element(view)
        .toMatchTextContent('No database diagram is published for this entity.');
      if (picture === 'domain') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('domain', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'domain');
      }
    },
  );

  it('shows why a technical entity is one', async () => {
    const opened = await open('eu.wohlben.qits.entities.domain.LegacyPlacement');
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('bookkeeping of a retired layout');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('technical', { kind: 'DATA' });
  });

  /** The page of the entity stored in `table` of qits-projects' own diagram, its graph drawn. */
  async function openTable(
    table: string,
    width: number,
    height: number,
    index = databaseIndexAnswer('projects'),
  ) {
    await page.viewport(width, height);
    const { entity } = databaseDiagram('projects').tables.find(({ name }) => name === table)!;
    const opened = await openRoute(
      (project) =>
        `/projects/${project.slug}/components/qits-projects-service/entities/${encodeURIComponent(entity!)}`,
    );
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
      .flush(await databaseEntityMapAnswer('projects'));
    http
      .expectOne((req) => req.url.endsWith('/golden-masters%2Findex.json'))
      .flush(null, { status: 404, statusText: 'Not Found' });
    http.expectOne((req) => req.url.endsWith('/database%2Findex.json')).flush(index);
    await opened.settled();
    http
      .expectOne((req) => req.url.endsWith('/database%2Fprojects.md'))
      .flush(await databaseDiagramAnswer('projects'));
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('button', { name: 'Zoom in' })).toBeVisible();
    await commands.parkPointer();
    return { opened, view };
  }

  it.each([
    ['entity', 'related-many', 12, 18, 1280, 1700],
    ['pitch_version', 'related-one', 2, 1, 1280, 900],
    ['audit_entry', 'related-none', 1, 0, 1280, 900],
  ])('draws %s among its related tables (%s)', async (table, name, cards, lines, width, height) => {
    const { opened } = await openTable(table, width, height);
    expect(opened.page.querySelectorAll('[data-table]')).toHaveLength(cards);
    expect(opened.page.querySelectorAll('[data-line]')).toHaveLength(lines);
    // Every related table opens its entity's page.
    expect(opened.page.querySelectorAll('[data-table] a')).toHaveLength(cards - 1);
    expect(opened.page.textContent).not.toContain('erDiagram');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot(name, { kind: 'DATA' });
  });

  it('draws the same from an older index, which lists the unit’s entities', async () => {
    const { opened } = await openTable('entity', 1280, 1700, databaseListIndexAnswer('projects'));
    expect(opened.page.querySelectorAll('[data-table]')).toHaveLength(12);
    expect(opened.page.querySelectorAll('[data-table] a')).toHaveLength(11);
  });

  it('open-entity-relation relatedTable: a related table’s card opens its entity’s page', async () => {
    const { opened, view } = await openTable('pitch_version', 1280, 900);
    await view.getByRole('link', { name: 'pitch', exact: true }).click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(fired()).toEqual(['open-entity-relation:relatedTable']);
    expect(decodeURIComponent(TestBed.inject(Router).url)).toMatch(/\/internal\/store\.Pitch$/);
  });

  it('says so for a class the map does not list', async () => {
    const opened = await open('eu.wohlben.qits.entities.domain.Nothing');
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('No such entity in qits-projects 2100.1.0.');
    await expect
      .element(view.getByRole('link', { name: 'All entities' }))
      .not.toHaveAttribute('aria-current');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('unknown', { kind: 'NO_DATA' });
  });

  /** The page of `entity` in qits-githost-service's bundle, its diagram refused. */
  async function openGithost(entity: string): Promise<OpenedRoute> {
    const opened = await openRoute(
      (project) =>
        `/projects/${project.slug}/components/${GITHOST}/entities/eu.wohlben.qits.githost.persistence.${entity}`,
    );
    await answerTwoSiteCatalog(opened);
    await answerFile(opened, 'qits-githost', 'entities.json', PROJECTION);
    if (entity === 'GitProject') {
      await answerFile(opened, 'qits-projects', 'entities.json', ENTITY_MAP);
    }
    await answerFile(opened, 'qits-githost', 'golden-masters/index.json', INDEX);
    http
      .expectOne((req) => req.url.endsWith('/database%2Findex.json'))
      .flush(null, { status: 404, statusText: 'Not Found' });
    await opened.settled();
    return opened;
  }

  /** The outcomes recorded so far, as `interaction:outcome`. */
  const fired = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it('links the entity a projection projects', async () => {
    const opened = await openGithost('GitProject');
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('link', { name: 'qits-projects:Project' })).toBeVisible();
    await expect.element(view.getByRole('link', { name: '← All entities' })).toBeVisible();
    await expect
      .element(view.getByRole('link', { name: '← All entities' }))
      .not.toHaveAttribute('aria-current');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('projection', { kind: 'DATA' });
  });

  it('open-entity-relation projectionOf: a projection opens the entity it projects', async () => {
    const opened = await openGithost('GitProject');
    const view = page.elementLocator(opened.page);
    await view.getByRole('link', { name: 'qits-projects:Project' }).click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(fired()).toEqual(['open-entity-relation:projectionOf']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/qits-projects-service/entities/eu.wohlben.qits.entities.domain.Project`,
    );
  });

  it('leave-entity allEntities: “← All entities” goes back to the list', async () => {
    const opened = await openGithost('GitProject');
    const view = page.elementLocator(opened.page);
    await view.getByRole('link', { name: '← All entities' }).click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(fired()).toEqual(['leave-entity:allEntities']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/${GITHOST}/entities`,
    );
  });

  it('links the states recording an operation that hands the entity out', async () => {
    const opened = await openGithost('GitRepository');
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('Recorded in');
    await expect
      .element(view.getByRole('link', { name: 'a git project with a repository' }))
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('recorded-in', { kind: 'DATA' });
  });

  it('open-entity-relation recordedIn: a recording state opens its page', async () => {
    const opened = await openGithost('GitRepository');
    const view = page.elementLocator(opened.page);
    await view.getByRole('link', { name: 'a git project with a repository' }).click();
    await commands.parkPointer();
    await leftFor(opened);
    expect(fired()).toEqual(['open-entity-relation:recordedIn']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/${GITHOST}/contracts/a-git-project-with-a-repository`,
    );
  });

  it('names the repository’s layer in the trail, not the page: Qits › <project> › <repo> (qits-2570)', async () => {
    const opened = await openGithost('GitProject');
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect.poll(trailText).toBe(`Qits›${opened.project.name}›${GITHOST}`);
    await expect.element(breadcrumb).not.toMatchTextContent('Entities');
    // The last crumb names the layer, not this page within it; the sidebar's highlight shows that.
    await expect
      .element(breadcrumb.getByText(GITHOST, { exact: true }).last())
      .toHaveAttribute('aria-current', 'location');
    await expect
      .element(
        page
          .getByRole('navigation', { name: 'qits' })
          .getByRole('link', { name: 'Entities', exact: true }),
      )
      .toHaveAttribute('aria-current', 'page');
  });
});
