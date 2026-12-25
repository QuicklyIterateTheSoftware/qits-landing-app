import type { DiagramColumn, DiagramRelation, DiagramTable } from '$core/contracts/er-diagram';
import { type CardInput, type CardWidths, type LineInput, sidesAround } from './entity-layout';

/** A table's card: the columns it shows, and those it leaves out. */
export interface EntityCard extends CardInput {
  readonly rows: readonly DiagramColumn[];
  readonly left: readonly DiagramColumn[];
}

/** How many columns a card next to the middle one may show at most, the most first; then only keys. */
const CAPS = [Infinity, 16, 12, 9, 7, 5];

/** The relations as lines; two foreign keys on the same columns stay two lines. */
export function linesOf(relations: readonly DiagramRelation[]): LineInput[] {
  return relations.map(({ from, to, columns }, index) => ({
    id: `${index} ${from}.${columns.join('+')} ${to}`,
    from,
    to,
    columns,
  }));
}

/** The names of the columns that identify a row of `table` or point at another table. */
function keysOf(table: DiagramTable, relations: readonly DiagramRelation[]): ReadonlySet<string> {
  const pointing = relations.flatMap(({ from, columns }) => (from === table.name ? columns : []));
  return new Set([
    ...table.columns.flatMap(({ name, primary, foreign }) => (primary || foreign ? [name] : [])),
    ...pointing,
  ]);
}

/** The card with `table`'s keys, and its other columns while there are fewer than `cap`. */
function cardOf(
  table: DiagramTable,
  relations: readonly DiagramRelation[],
  cap: number,
): EntityCard {
  const keys = keysOf(table, relations);
  let spare = cap - keys.size;
  const rows = table.columns.filter(({ name }) => keys.has(name) || spare-- > 0);
  const left = table.columns.filter((column) => !rows.includes(column));
  return { name: table.name, rows, left, more: left.length > 0 };
}

/** Every table of a unit with its keys only. What a card leaves out is not said on each. */
export const keyCards = (
  tables: readonly DiagramTable[],
  relations: readonly DiagramRelation[],
): EntityCard[] => tables.map((table) => ({ ...cardOf(table, relations, 0), more: false }));

/**
 * The table `about` with all its columns, then the tables it is related to, each with its keys and
 * as many other columns as keep the ones on a side (`sidesAround`) no taller than the middle one.
 */
export function relatedCards(
  about: string,
  tables: readonly DiagramTable[],
  relations: readonly DiagramRelation[],
  widths: CardWidths,
  room: number,
): EntityCard[] {
  const middle = tables.find(({ name }) => name === about);
  if (!middle) return [];
  const related = new Set(
    relations.flatMap(({ from, to }) => (to === about ? [from] : from === about ? [to] : [])),
  );
  const others = tables.filter(({ name }) => name !== about && related.has(name));
  const lines = linesOf(relations);
  const own = cardOf(middle, relations, Infinity);
  const near = (cap: number) => others.map((table) => cardOf(table, relations, cap));
  /** The rows of one side's cards, a card's head and the gap below it counting as three. */
  const tall = (cards: readonly EntityCard[]) =>
    cards.reduce((sum, { rows, more }) => sum + rows.length + (more ? 1 : 0) + 3, 0);
  const fits = (cards: readonly EntityCard[]) => {
    const sides = sidesAround(about, [own, ...cards], lines, widths, room);
    return [-1, 1].every(
      (side) =>
        tall(cards.filter(({ name }) => sides.get(name) === side)) <=
        Math.max(own.rows.length, 12) + 3,
    );
  };
  const cap = CAPS.find((most) => fits(near(most))) ?? 0;
  return [own, ...near(cap)];
}
