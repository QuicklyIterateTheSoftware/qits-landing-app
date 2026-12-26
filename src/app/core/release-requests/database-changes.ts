import { mermaidOf } from '$core/contracts/database-diagram';
import {
  parseErDiagram,
  type DiagramRelation,
  type DiagramTable,
  type ErDiagram,
} from '$core/contracts/er-diagram';
import { countsText } from './contract-changes';
import type { ChangedFile } from './changes.consumes';

/**
 * The tables a release request changes (qits-5227): `docs/database/*.md` of its repository, as
 * `qits database diagram` writes it, before and after. The files are the repository's own text: a
 * line that is of no known form is named, never dropped in silence.
 */

export const DATABASE_DOCS = 'docs/database';
const DESCRIPTION = /^docs\/database\/[^/]+\.md$/;
const MIGRATION = /(?:^|\/)migrations?\/(?:.*\/)?[^/]+\.sql$/i;

/** Whether the file at `path` describes a database: directly in `docs/database`, as the release takes them. */
export const isDescription = (path: string | null | undefined): boolean =>
  DESCRIPTION.test(path ?? '');

/** A changed description, by its path on each side; null where the side has none. */
export interface DescriptionFile {
  /** Its path in the list of changed files. */
  readonly path: string;
  readonly before: string | null;
  readonly after: string | null;
}

/** The changed files that describe a database, a renamed one with both its names. */
export function descriptionFiles(files: readonly ChangedFile[]): readonly DescriptionFile[] {
  return files.flatMap(({ path, oldPath, changeType }) => {
    if (!path || (!isDescription(path) && !isDescription(oldPath))) return [];
    const added = changeType === 'ADDED' || changeType === 'COPIED';
    return [
      {
        path,
        before: added ? null : oldPath || path,
        after: changeType === 'DELETED' ? null : path,
      },
    ];
  });
}

/** A changed migration: its path, its file name, and what became of it. */
export interface Migration {
  readonly path: string;
  readonly name: string;
  readonly change: string;
}

const CHANGED_AS: Readonly<Record<string, string>> = {
  ADDED: 'new',
  COPIED: 'new',
  DELETED: 'removed',
  RENAMED: 'renamed',
};

/** The changed `.sql` files below a `migration` or `migrations` directory. */
export const migrationsOf = (files: readonly ChangedFile[]): readonly Migration[] =>
  files.flatMap(({ path, changeType }) =>
    path && MIGRATION.test(path)
      ? [
          {
            path,
            name: path.slice(path.lastIndexOf('/') + 1),
            change: CHANGED_AS[changeType ?? ''] ?? 'changed',
          },
        ]
      : [],
  );

export type TableChangeKind = 'REMOVED' | 'CHANGED' | 'ADDED';

/** One column, and in words what it is or what became of it: `uuid → varchar(64)`. */
export interface ColumnChange {
  readonly name: string;
  readonly change: TableChangeKind;
  readonly text: string;
}

export interface TableChange {
  readonly name: string;
  readonly change: TableChangeKind;
  /** The changed file that says so. */
  readonly path: string;
  /** All columns of a new or removed table, else the changed ones; what is gone first. */
  readonly columns: readonly ColumnChange[];
}

/** The changed tables of one file among those a foreign key joins them to. */
export interface TableDrawing extends ErDiagram {
  readonly path: string;
  readonly changes: ReadonlyMap<string, TableChangeKind>;
}

/** What could not be compared, in words. */
export interface NotCompared {
  readonly path: string;
  readonly reason: string;
}

export interface DatabaseChanges {
  /** What is gone first, then by name. */
  readonly tables: readonly TableChange[];
  readonly drawings: readonly TableDrawing[];
  readonly leftOut: readonly NotCompared[];
  /** How many files were compared. */
  readonly compared: number;
  /** The descriptions that are gone as a whole: their tables may still be there. */
  readonly gone: readonly string[];
}

/** One side of a file: its text, why there is none to compare, or null where it has no such side. */
export type DescriptionSide = { readonly text: string } | { readonly problem: string } | null;

export interface ReadDescription extends DescriptionFile {
  readonly sides: { readonly before: DescriptionSide; readonly after: DescriptionSide };
}

const NO_TABLES: ErDiagram = { tables: [], relations: [] };
const ORDER: readonly TableChangeKind[] = ['REMOVED', 'CHANGED', 'ADDED'];
const inOrder = <T extends { readonly name: string; readonly change: TableChangeKind }>(
  changes: readonly T[],
): T[] =>
  [...changes].sort(
    (a, b) =>
      ORDER.indexOf(a.change) - ORDER.indexOf(b.change) ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );

/** Compares both sides of each file. */
export function compareDatabases(files: readonly ReadDescription[]): DatabaseChanges {
  const leftOut: NotCompared[] = [];
  const tables: TableChange[] = [];
  const read: { file: ReadDescription; before: ErDiagram; after: ErDiagram }[] = [];
  /** The tables on one side only, with the file each is in. */
  const lost: { table: Described; path: string }[] = [];
  const found: { table: Described; path: string }[] = [];

  for (const file of files) {
    const notes: NotCompared[] = [];
    const before = diagramOf(file.path, 'before', file.sides.before, notes);
    const after = diagramOf(file.path, 'now', file.sides.after, notes);
    leftOut.push(...notes);
    if (!before || !after) continue;
    read.push({ file, before, after });
    const [old, now] = [describedOf(before), describedOf(after)];
    for (const [name, table] of old) {
      const kept = now.get(name);
      if (kept) tables.push(...changedTable(table, kept, file.path));
      else lost.push({ table, path: file.path });
    }
    for (const [name, table] of now) if (!old.has(name)) found.push({ table, path: file.path });
  }

  // A table that only moved to another file is the same table.
  const foundAt = new Map(found.map((entry) => [entry.table.name, entry]));
  for (const { table, path } of lost) {
    const moved = foundAt.get(table.name);
    if (moved) {
      foundAt.delete(table.name);
      tables.push(...changedTable(table, moved.table, moved.path));
    } else tables.push(wholeTable(table, 'REMOVED', path));
  }
  for (const { table, path } of foundAt.values()) tables.push(wholeTable(table, 'ADDED', path));

  return {
    tables: inOrder(tables),
    drawings: read.flatMap(({ file: { path }, before, after }) =>
      drawingOf(path, before, after, tables),
    ),
    leftOut,
    compared: read.length,
    gone: read.flatMap(({ file }) => (file.after ? [] : [file.path])),
  };
}

/** The tables of one side; none, with a note, when they cannot be told. */
function diagramOf(
  path: string,
  when: string,
  side: DescriptionSide,
  notes: NotCompared[],
): ErDiagram | null {
  if (!side) return NO_TABLES;
  if ('problem' in side) {
    notes.push({ path, reason: `${when}: ${side.problem}` });
    return null;
  }
  const skipped: string[] = [];
  const diagram = parseErDiagram(mermaidOf(side.text) ?? '', (line) => skipped.push(line));
  if (!diagram.tables.length) {
    notes.push({ path, reason: `${when}: it describes no table in a form that is read here` });
    return null;
  }
  if (skipped.length) {
    const lines =
      skipped.length === 1 ? '1 line is' : `${skipped.length} lines are, the first of them,`;
    notes.push({
      path,
      reason: `${when}: ${lines} not in a form that is read here: ${skipped[0].slice(0, 80)}`,
    });
  }
  const more = (side.text.match(/^```mermaid/gm)?.length ?? 1) - 1;
  if (more > 0) {
    notes.push({ path, reason: `${when}: only the first of its ${more + 1} diagrams is read` });
  }
  return diagram;
}

/** A column as it is compared: what it is, each part in words. */
interface DescribedColumn {
  readonly type: string;
  readonly empty: string;
  readonly more: readonly string[];
}

interface Described {
  readonly name: string;
  readonly columns: ReadonlyMap<string, DescribedColumn>;
}

function describedOf({ tables, relations }: ErDiagram): ReadonlyMap<string, Described> {
  const from = new Map<string, DiagramRelation[]>();
  for (const relation of relations) {
    const own = from.get(relation.from);
    if (own) own.push(relation);
    else from.set(relation.from, [relation]);
  }
  return new Map(tables.map((table) => [table.name, described(table, from.get(table.name) ?? [])]));
}

function described(table: DiagramTable, relations: readonly DiagramRelation[]): Described {
  const pointing = new Map<string, string[]>();
  for (const { to, columns } of relations) {
    const text = `points at ${to}${columns.length > 1 ? ` with ${columns.join(', ')}` : ''}`;
    for (const column of columns) {
      pointing.set(column, [...(pointing.get(column) ?? []), text]);
    }
  }
  const columns = new Map<string, DescribedColumn>();
  for (const { name, type, primary, foreign, unique, note } of table.columns) {
    const notes = note.split(',').flatMap((part) => part.trim() || []);
    const length = notes.map((part) => /^length (\d+)$/.exec(part)?.[1]).find((n) => n);
    const points = pointing.get(name) ?? [];
    columns.set(name, {
      type: length ? `${type}(${length})` : type,
      empty: notes.includes('not null') ? 'not null' : 'may be empty',
      more: [
        ...(primary ? ['in the primary key'] : []),
        ...(unique ? ['unique'] : []),
        ...points,
        ...(foreign && !points.length ? ['a foreign key'] : []),
        ...notes.filter((part) => part !== 'not null' && part !== `length ${length}`),
      ],
    });
  }
  // A foreign key of a column the file does not describe.
  for (const [name, points] of pointing) {
    if (!columns.has(name)) {
      columns.set(name, { type: 'not described', empty: '', more: points });
    }
  }
  return { name: table.name, columns };
}

const columnText = ({ type, empty, more }: DescribedColumn) =>
  [type, empty, ...more].filter(Boolean).join(', ');

const wholeTable = (table: Described, change: 'REMOVED' | 'ADDED', path: string): TableChange => ({
  name: table.name,
  change,
  path,
  columns: [...table.columns].map(([name, column]) => ({ name, change, text: columnText(column) })),
});

/** What became of a table both sides have; nothing when all of it stayed. */
function changedTable(before: Described, after: Described, path: string): TableChange[] {
  const columns: ColumnChange[] = [];
  for (const [name, old] of before.columns) {
    const now = after.columns.get(name);
    if (!now) {
      columns.push({ name, change: 'REMOVED', text: `was ${columnText(old)}` });
      continue;
    }
    const text = columnChange(old, now);
    if (text) columns.push({ name, change: 'CHANGED', text });
  }
  for (const [name, now] of after.columns) {
    if (!before.columns.has(name)) columns.push({ name, change: 'ADDED', text: columnText(now) });
  }
  return columns.length
    ? [{ name: after.name, change: 'CHANGED', path, columns: inOrder(columns) }]
    : [];
}

const columnChange = (old: DescribedColumn, now: DescribedColumn) =>
  [
    ...(old.type === now.type ? [] : [`${old.type} → ${now.type}`]),
    ...(old.empty === now.empty ? [] : [`${old.empty} → ${now.empty}`]),
    ...old.more.flatMap((part) => (now.more.includes(part) ? [] : [`no longer ${part}`])),
    ...now.more.flatMap((part) => (old.more.includes(part) ? [] : [`now ${part}`])),
  ].join(', ');

/**
 * The changed tables of one file with their direct neighbours: those of now, and the removed ones
 * with the foreign keys they had. None when no foreign key joins any of them.
 */
function drawingOf(
  path: string,
  before: ErDiagram,
  after: ErDiagram,
  changed: readonly TableChange[],
): TableDrawing[] {
  const here = new Set([...before.tables, ...after.tables].map(({ name }) => name));
  const changes = new Map(
    changed.flatMap((table) =>
      table.path === path && here.has(table.name) ? [[table.name, table.change] as const] : [],
    ),
  );
  const gone = (name: string) => changes.get(name) === 'REMOVED';
  const relations = [
    ...after.relations,
    ...before.relations.filter(({ from, to }) => gone(from) || gone(to)),
  ].filter(({ from, to }) => changes.has(from) || changes.has(to));
  if (!relations.length) return [];
  const drawn = new Set([...changes.keys(), ...relations.flatMap(({ from, to }) => [from, to])]);
  const known = new Map([...before.tables, ...after.tables].map((table) => [table.name, table]));
  return [
    { path, changes, relations, tables: [...known.values()].filter(({ name }) => drawn.has(name)) },
  ];
}

/** `1 table removed, 2 changed; 3 columns removed`, the columns being those of tables that stay. */
export function databaseCounts(tables: readonly TableChange[]): string {
  const counts = (noun: string, of: readonly { readonly change: TableChangeKind }[]) => {
    const count = (kind: TableChangeKind) => of.filter(({ change }) => change === kind).length;
    return countsText(noun, [
      [count('REMOVED'), 'removed'],
      [count('CHANGED'), 'changed'],
      [count('ADDED'), 'new'],
    ]);
  };
  const columns = tables.flatMap((table) => (table.change === 'CHANGED' ? table.columns : []));
  return [counts('table', tables), counts('column', columns)].filter(Boolean).join('; ');
}

/** What the compared files say, as a sentence; `whole` when nothing was left out. */
export function databaseText(
  { tables, compared }: Pick<DatabaseChanges, 'tables' | 'compared'>,
  whole: boolean,
): string {
  if (tables.length) {
    const counts = databaseCounts(tables);
    return whole ? `${counts}.` : `As far as it could be compared: ${counts}.`;
  }
  if (!compared) return 'The tables could not be compared.';
  return whole
    ? `The files in ${DATABASE_DOCS} changed, but no table, column or foreign key did.`
    : 'No change was found in what could be compared, but not everything could be.';
}

/** What is known when no description changed: whether there is one, and whether migrations changed. */
export function undescribedText(described: boolean, migrations: number): string {
  if (!described) {
    return migrations
      ? `This repository has no description of its tables in ${DATABASE_DOCS}, so only its migrations say what changed.`
      : `This repository describes no database: it has no file in ${DATABASE_DOCS}.`;
  }
  return migrations
    ? `Migrations changed, but ${DATABASE_DOCS} did not. Either they change no table or column, or the description is behind them.`
    : `No table changed: ${DATABASE_DOCS} is as it was.`;
}
