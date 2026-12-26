/// <reference path="./database/markdown.d.ts" />
import { mermaidOf } from '$core/contracts/database-diagram';
import { type ErDiagram, parseErDiagram } from '$core/contracts/er-diagram';
import maintenanceAfter from './database/changes/maintenance.after.md' with { loader: 'text' };
import maintenanceBefore from './database/changes/maintenance.before.md' with { loader: 'text' };
import projectsAfter from './database/changes/projects.after.md' with { loader: 'text' };
import projectsBefore from './database/changes/projects.before.md' with { loader: 'text' };
import egressEntities from './database/egress.entities.json';
import egressIndex from './database/egress.index.json';
import egressListIndex from './database/egress.index.list.json';
import egressDiagram from './database/egress.md' with { loader: 'text' };
import maintenanceIndex from './database/maintenance.index.json';
import maintenance from './database/maintenance.md' with { loader: 'text' };
import observabilityIndex from './database/observability.index.json';
import observability from './database/observability.md' with { loader: 'text' };
import projectsIndex from './database/projects.index.json';
import projects from './database/projects.md' with { loader: 'text' };
import workspacesIndex from './database/workspaces.index.json';
import workspaces from './database/workspaces.md' with { loader: 'text' };

/**
 * The database diagrams of four services, as `qits database diagram` wrote them into their
 * `docs/database/` (qits-5221): copies, never edited by hand. qits-projects' is the largest of the
 * platform with the most foreign keys; qits-maintenance's has many tables and few foreign keys;
 * qits-observability's a foreign key of two columns; qits-workspaces' chains of three tables.
 */
export const DATABASE_DIAGRAMS = { projects, maintenance, observability, workspaces } as const;
export type DatabaseName = keyof typeof DATABASE_DIAGRAMS;
export const DATABASE_NAMES = Object.keys(DATABASE_DIAGRAMS) as DatabaseName[];

/** The tables and foreign keys of the service's file, read as the pages read it. */
export const databaseDiagram = (name: DatabaseName): ErDiagram =>
  parseErDiagram(mermaidOf(DATABASE_DIAGRAMS[name]) ?? '');

/** Each service's `database/index.json` as its newest bundle publishes it: `entities` is null. */
export const DATABASE_INDEXES: Readonly<Record<DatabaseName, object>> = {
  projects: projectsIndex,
  maintenance: maintenanceIndex,
  observability: observabilityIndex,
  workspaces: workspacesIndex,
};

/**
 * The smallest bundle in full, as qits-egress publishes it. `listIndex` is the index of
 * `@contracts/qits-egress-goservice` 2026.1211.21301, from when a unit still listed entities (not
 * even then all of them).
 */
export const EGRESS_BUNDLE = {
  entities: egressEntities,
  index: egressIndex,
  listIndex: egressListIndex,
  diagram: egressDiagram,
} as const;

/**
 * Two descriptions before and after real changes (qits-5227), cut to a few tables: qits-projects'
 * around d92d85b (the leased desks dropped) to 6702d80 (`image` added), and qits-maintenance's at
 * 2e637d3 (`ticket_id` from `uuid` to `varchar`).
 */
export const DATABASE_CHANGES = {
  projects: { before: projectsBefore, after: projectsAfter },
  maintenance: { before: maintenanceBefore, after: maintenanceAfter },
} as const;
