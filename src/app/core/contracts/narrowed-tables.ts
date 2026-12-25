import type { DiagramRelation, DiagramTable, ErDiagram } from './er-diagram';

/** How far from the tables found the others are shown: only those found, 1 or 2 steps, or all. */
export const STEPS = ['0', '1', '2', 'all'] as const;
export type Steps = (typeof STEPS)[number];

/** What a unit's tables are narrowed to (qits-5221); an empty text narrows nothing. */
export interface Narrowing {
  readonly marking: string;
  /** A table's whole name, or a part of the names of some. */
  readonly search: string;
  /** Only with a search. */
  readonly steps: Steps;
}

export interface NarrowedTables extends ErDiagram {
  /** The tables the search found; empty without a search. */
  readonly found: ReadonlySet<string>;
}

/**
 * The tables of `diagram` that `narrowing` leaves, and the foreign keys between them: those with the
 * marking (`markingOf` a table), and of them the ones whose name holds the search, or only the one
 * whose name it is, with what is within so many foreign keys of them, in either direction.
 */
export function narrowTables(
  diagram: ErDiagram,
  { marking, search, steps }: Narrowing,
  markingOf: (table: DiagramTable) => string | null,
): NarrowedTables {
  const wanted = search.trim().toLowerCase();
  const tables = diagram.tables.filter((table) => !marking || markingOf(table) === marking);
  const kept = new Set(tables.map(({ name }) => name));
  if (!wanted) return { tables, relations: within(diagram.relations, kept), found: new Set() };

  const names = [...kept];
  const exact = names.filter((name) => name.toLowerCase() === wanted);
  const found = exact.length ? exact : names.filter((name) => name.toLowerCase().includes(wanted));
  const reached = new Set(found);
  const most = steps === 'all' ? names.length : Number(steps);
  for (let step = 0; step < most; step++) {
    const before = new Set(reached);
    for (const { from, to } of within(diagram.relations, kept)) {
      if (before.has(from)) reached.add(to);
      if (before.has(to)) reached.add(from);
    }
    if (reached.size === before.size) break;
  }
  return {
    tables: tables.filter(({ name }) => reached.has(name)),
    relations: within(diagram.relations, reached),
    found: new Set(found),
  };
}

const within = (relations: readonly DiagramRelation[], names: ReadonlySet<string>) =>
  relations.filter(({ from, to }) => names.has(from) && names.has(to));
