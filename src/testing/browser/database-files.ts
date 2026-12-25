import { fromGoldenMasterTexts, recorded } from '@qits/angular/testing/browser';
import type { EntityMap } from '$core/ui-builder/entity-map';
import {
  DATABASE_DIAGRAMS,
  DATABASE_INDEXES,
  databaseDiagram,
  type DatabaseName,
} from '../database-diagrams';
import { ENTITY_MAP } from './contracts-bundles';
import { goldenMaster } from './golden-master';

/**
 * A bundle's `database/` files for the browser specs (qits-5221). No recording of qits-artifacts
 * holds one yet, so these are the files services really publish: the diagram and the index are copies
 * of the service's own (`src/testing/database/`; the index's `entities` is null, as in every
 * bundle of today), and the entity map is the recorded one with that service's entities in place of its four.
 * All three are registered as recordings of `getDocsFile` in the state whose bundle they stand in
 * for, which is where the route ledger and a freeze's calls name them. A case moves to
 * `goldenMaster(…)` once qits-artifacts records a bundle with a diagram.
 */
const SOURCE = {
  provider: 'qits-artifacts-goservice',
  state: ENTITY_MAP,
  operationId: 'getDocsFile',
};

/** The tables qits-projects' own map marks `technical`, and qits-maintenance's by their marking. */
const MARKINGS: Readonly<Record<string, string>> = {
  entity_number_sequence: 'technical',
  idea_number_sequence: 'technical',
  orphaned_work_issue: 'technical',
  runner_agent: 'technical',
  mt_adoption_generation: 'technical',
  mt_finalized_release: 'technical',
  mt_memory_limit_recheck: 'technical',
  mt_project: 'projection',
  mt_release_request: 'projection',
};

/** `database/<name>.md`, as text. */
export const databaseDiagramAnswer = fromGoldenMasterTexts(
  (name: DatabaseName) => DATABASE_DIAGRAMS[name],
  () => SOURCE,
);

/** `database/index.json`, as the service publishes it. */
export const databaseIndexAnswer = (name: DatabaseName) => recorded(DATABASE_INDEXES[name], SOURCE);

/** The same as bundles held it before: each unit with the list of its entities. */
export const databaseListIndexAnswer = (name: DatabaseName) =>
  recorded(
    {
      formatVersion: 1,
      units: [
        {
          unit: name,
          file: `${name}.md`,
          entities: databaseDiagram(name).tables.map(({ entity, name: table }) => ({
            entity,
            table,
          })),
        },
      ],
    },
    SOURCE,
  );

/** `entities.json`: the recorded map, its entities those of `name`'s tables. */
export async function databaseEntityMapAnswer(name: DatabaseName): Promise<EntityMap> {
  const map = await goldenMaster<EntityMap>(ENTITY_MAP, 'getDocsFile', 'qits-artifacts');
  const entities = databaseDiagram(name).tables.map((table) => ({
    entity: table.entity ?? table.name,
    marking: MARKINGS[table.name] ?? 'domain',
    table: table.name,
    reason: null,
    projectionOf: null,
    knownGap: null,
    dtos: [],
    operations: [],
  }));
  return recorded({ ...map, entities }, SOURCE);
}
