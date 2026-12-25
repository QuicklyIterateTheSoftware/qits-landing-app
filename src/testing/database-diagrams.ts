/// <reference path="./database/markdown.d.ts" />
import { mermaidOf } from '$core/contracts/database-diagram';
import { type ErDiagram, parseErDiagram } from '$core/contracts/er-diagram';
import maintenance from './database/maintenance.md' with { loader: 'text' };
import observability from './database/observability.md' with { loader: 'text' };
import projects from './database/projects.md' with { loader: 'text' };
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
