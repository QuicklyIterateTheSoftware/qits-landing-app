import type { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client as artifactsClient } from '../../../../../../api/artifacts/client.gen';
import { provideHeyApiClient } from '../../../../../../api/artifacts/client/client.gen';
import { artifactsGoldenMasters as masters } from '../../../../../../../testing/golden-masters';
import {
  annotateLoadingPage,
  configureContractsPage,
  CONTRACTS,
  openContractsPage,
  REPO,
  SLUG,
  text,
  versionsAt,
} from '../../../../../../../testing/contracts-pages';
import { EntitiesPage } from './entities.page';

/**
 * The entities list against qits-artifacts' recorded entity map of `@contracts/qits-projects`.
 * The recorded map names no known gap: that case gives the recorded WorkEntity one.
 */
const MAP = masters.body<{ entities: { entity: string }[] }>(CONTRACTS, 'getDocsFile');

describe('EntitiesPage', () => {
  let http: HttpTestingController;

  const configure = () =>
    configureContractsPage(
      'projects/:slug/components/:repo/entities',
      EntitiesPage,
      provideHeyApiClient(artifactsClient),
    );
  beforeEach(() => {
    http = configure();
  });

  afterEach(() => http.verify());

  const url = `/projects/${SLUG}/components/${REPO}/entities`;

  it('groups the entities by marking, each linking to its page', async () => {
    const { element, answer } = await openContractsPage(http, url);
    await answer('entities.json', MAP);
    await answer('database/index.json', null, undefined, 404);
    const groups = [...element.querySelectorAll('section.marking')];
    expect(groups.map((g) => text(g.querySelector('h2')))).toEqual(['domain 3', 'technical 1']);
    const rows = [...groups[0].querySelectorAll('tr.entity')].map((r) => text(r));
    expect(rows).toEqual([
      'Project project 2',
      'Repository repository 1',
      'WorkEntity work_entity 2',
    ]);
    expect(groups[0].querySelector('a')?.getAttribute('href')).toBe(
      `/projects/${SLUG}/components/${REPO}/entities/eu.wohlben.qits.entities.domain.Project`,
    );
  });

  /** As services publish it: which entities a unit holds, it does not say. */
  const DATABASE = {
    formatVersion: 1,
    units: [
      { unit: 'projects', file: 'projects.md', entities: null },
      { unit: 'other', file: 'other.md', entities: null },
    ],
  };
  const DIAGRAM =
    '```mermaid\nerDiagram\n  project {\n    uuid id PK\n    uuid at FK\n  }\n' +
    '  legacy_placement {\n    uuid id PK\n  }\n  project }o--|| legacy_placement : "at"\n```\n';

  it('draws each unit’s tables, a card opening its entity, narrowed as the address says', async () => {
    const version = '2100.1.5';
    const { harness, element, update, answer } = await openContractsPage(
      http,
      url,
      versionsAt(version),
    );
    await answer('entities.json', MAP, version);
    await answer('database/index.json', DATABASE, version);
    await answer('database/projects.md', DIAGRAM, version);
    await answer('database/other.md', '```mermaid\nerDiagram\n```\n', version);
    const tables = () =>
      [...element.querySelectorAll('[data-table]')].map((card) => card.getAttribute('data-table'));
    expect(tables()).toEqual(['legacy_placement', 'project']);
    expect(element.querySelectorAll('[data-line]')).toHaveLength(1);
    expect(element.querySelector('[data-table="project"] a')?.getAttribute('href')).toBe(
      `${url}/eu.wohlben.qits.entities.domain.Project`,
    );
    expect(text(element.querySelector('.no-graph'))).toBe(
      'There is no graph for the persistence unit other : its database diagram shows no table.',
    );
    expect(element.textContent).not.toContain('erDiagram');

    await harness.navigateByUrl(`${url}?marking=technical`);
    await update();
    expect(tables()).toEqual(['legacy_placement']);
    await harness.navigateByUrl(`${url}?table=project&steps=0`);
    await update();
    expect(tables()).toEqual(['project']);
    expect(text(element.querySelector('.unit'))).toContain('1 of 2 tables');
    // The list below stays whole.
    expect(element.querySelectorAll('tr.entity')).toHaveLength(4);
  });

  it('draws the units it can read, from an older index with a list of entities too', async () => {
    const version = '2100.1.8';
    const { element, answer } = await openContractsPage(http, url, versionsAt(version));
    await answer('entities.json', MAP, version);
    const entities = [{ entity: 'eu.wohlben.qits.entities.domain.Project', table: 'project' }];
    const units = DATABASE.units.map((unit) => ({ ...unit, entities }));
    await answer('database/index.json', { ...DATABASE, units }, version);
    await answer('database/other.md', null, version, 500);
    await answer('database/projects.md', DIAGRAM, version);
    expect(text(element.querySelector('.diagram-error'))).toContain('persistence unit other');
    expect(element.querySelectorAll('[data-table] a')).toHaveLength(2);
  });

  it('says so when the version publishes no database diagram, or it cannot be read', async () => {
    for (const [version, status, sentence] of [
      ['2100.1.6', 404, 'This version publishes no database diagram'],
      ['2100.1.7', 500, 'Could not read the database diagram.'],
    ] as const) {
      const { element, answer } = await openContractsPage(http, url, versionsAt(version));
      await answer('entities.json', MAP, version);
      await answer('database/index.json', null, version, status);
      expect(text(element.querySelector('.graph'))).toContain(sentence);
      TestBed.resetTestingModule();
      http = configure();
    }
  });

  it('marks a known gap', async () => {
    const { element, answer } = await openContractsPage(http, url, versionsAt('2100.1.3'));
    const gapped = {
      ...MAP,
      entities: MAP.entities.map((e) =>
        e.entity.endsWith('.WorkEntity') ? { ...e, knownGap: 'qits-1234' } : e,
      ),
    };
    await answer('entities.json', gapped, '2100.1.3');
    await answer('database/index.json', null, '2100.1.3', 404);
    expect(text(element.querySelector('ui-chip.gap'))).toBe('Known gap qits-1234');
  });

  it('says so when the version publishes no entity map', async () => {
    const { element, answer } = await openContractsPage(http, url, versionsAt('2100.1.4'));
    await answer('entities.json', null, '2100.1.4', 404);
    await answer('database/index.json', null, '2100.1.4', 404);
    expect(text(element.querySelector('.no-map'))).toBe(
      '@contracts/qits-projects 2100.1.4 publishes no entity map.',
    );
  });

  // The server render (qits-2504).
  it('serializes for hydration while the bundle is still loading', async () => {
    await expect(annotateLoadingPage(http, url)).resolves.toBeUndefined();
  });
});
