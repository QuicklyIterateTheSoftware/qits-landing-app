import type { ErDiagram } from '$core/contracts/er-diagram';
import { narrowTables, STEPS } from '$core/contracts/narrowed-tables';
import {
  DATABASE_NAMES,
  databaseDiagram,
  type DatabaseName,
} from '../../../../testing/database-diagrams';
import { keyCards, linesOf, relatedCards } from './entity-cards';
import {
  type CardInput,
  type CardWidths,
  drawAround,
  type Drawing,
  drawUnit,
  GRID,
  type LineInput,
  type PlacedLine,
  type Point,
} from './entity-layout';

const WIDE: CardWidths = { card: 184, middle: 232 };
const EVEN: CardWidths = { card: 184, middle: 184 };
const NARROW: CardWidths = { card: 148, middle: 148 };
/** The room for a drawing on a page 390 px wide, and the least size a real one is first shown at there. */
const PHONE = 316;
const READABLE = 0.6;

interface Straight {
  readonly line: string;
  readonly from: Point;
  readonly to: Point;
}

const stretches = ({ id, points }: PlacedLine): Straight[] =>
  points.slice(1).map((to, index) => ({ line: id, from: points[index], to }));

const range = (a: number, b: number) => [Math.min(a, b), Math.max(a, b)] as const;

/** Every way the drawing breaks a rule; none is what the page needs. */
function faults(drawing: Drawing, lines: readonly LineInput[]): string[] {
  const { cards, width, height } = drawing;
  const found: string[] = [];
  cards.forEach((a, index) => {
    if (a.x < 0 || a.y < 0 || a.x + a.width > width || a.y + a.height > height) {
      found.push(`${a.name} is outside the drawing`);
    }
    for (const b of cards.slice(index + 1)) {
      const apart =
        a.x + a.width + GRID <= b.x ||
        b.x + b.width + GRID <= a.x ||
        a.y + a.height + GRID <= b.y ||
        b.y + b.height + GRID <= a.y;
      if (!apart) found.push(`${a.name} overlaps ${b.name}`);
    }
  });

  const all = drawing.lines.flatMap(stretches);
  for (const { line, from, to } of all) {
    if (from.x !== to.x && from.y !== to.y) found.push(`${line} is not upright or level`);
    const [left, right] = range(from.x, to.x);
    const [top, bottom] = range(from.y, to.y);
    if (left < 0 || top < 0 || right > width || bottom > height) found.push(`${line} is cut off`);
    for (const card of cards) {
      // Its own two cards as well: it may touch their side and no more.
      const over =
        left < card.x + card.width &&
        right > card.x &&
        top < card.y + card.height &&
        bottom > card.y;
      if (over) found.push(`${line} runs over ${card.name}`);
    }
  }
  all.forEach((a, index) => {
    for (const b of all.slice(index + 1)) {
      if (a.line === b.line) continue;
      const upright = a.from.x === a.to.x;
      if (upright !== (b.from.x === b.to.x)) continue;
      const [across, along] = upright ? (['x', 'y'] as const) : (['y', 'x'] as const);
      if (Math.abs(a.from[across] - b.from[across]) >= GRID / 2) continue;
      const [aLow, aHigh] = range(a.from[along], a.to[along]);
      const [bLow, bHigh] = range(b.from[along], b.to[along]);
      if (Math.min(aHigh, bHigh) > Math.max(aLow, bLow)) {
        found.push(`${a.line} lies over ${b.line}`);
      }
    }
  });

  // Each line joins the sides of the two cards it is about.
  const cardOf = new Map(cards.map((card) => [card.name, card]));
  const inputs = new Map(lines.map((line) => [line.id, line]));
  for (const { id, points } of drawing.lines) {
    const { from, to } = inputs.get(id)!;
    for (const [name, at] of [
      [from, points[0]],
      [to, points[points.length - 1]],
    ] as const) {
      const card = cardOf.get(name)!;
      const beside = at.x === card.x || at.x === card.x + card.width;
      if (!beside || at.y <= card.y || at.y >= card.y + card.height) {
        found.push(`${id} does not end at ${name}`);
      }
    }
  }
  return found;
}

/** The lines that cross one of `ids` at a right angle, those among `ids` left out. */
function crossed({ lines }: Drawing, ids: ReadonlySet<string>): string[] {
  const upright = ({ from, to }: Straight) => from.x === to.x;
  const inside = (at: number, a: number, b: number) => at > Math.min(a, b) && at < Math.max(a, b);
  const cross = (a: Straight, b: Straight) =>
    upright(a) &&
    !upright(b) &&
    inside(a.from.x, b.from.x, b.to.x) &&
    inside(b.from.y, a.from.y, a.to.y);
  const own = lines.filter(({ id }) => ids.has(id)).flatMap(stretches);
  return lines
    .filter(({ id }) => !ids.has(id))
    .filter((line) => stretches(line).some((a) => own.some((b) => cross(a, b) || cross(b, a))))
    .map(({ id }) => id);
}

const drawnAround = (diagram: ErDiagram, about: string, widths: CardWidths, room: number) => {
  const cards = relatedCards(about, diagram.tables, diagram.relations, widths, room);
  const lines = linesOf(diagram.relations);
  return { cards, lines, drawing: drawAround(about, cards, lines, widths, room) };
};

describe.each(DATABASE_NAMES)('the tables of qits-%s', (name: DatabaseName) => {
  const diagram = databaseDiagram(name);

  it.each([
    [1040, WIDE],
    [720, WIDE],
    [PHONE, NARROW],
  ])('draws every table among its own in %i px', (room, widths) => {
    for (const { name: about } of diagram.tables) {
      const { lines, drawing } = drawnAround(diagram, about, widths, room);
      expect(faults(drawing, lines), about).toEqual([]);
      const own = diagram.relations.filter(({ from, to }) => from === about || to === about);
      const at = drawing.lines.filter(({ id }) => {
        const line = lines.find((each) => each.id === id)!;
        return line.from === about || line.to === about;
      });
      expect(at, about).toHaveLength(own.length);
      if (room === PHONE) expect(room / drawing.width, about).toBeGreaterThan(READABLE);
    }
  });

  it.each([
    [1040, EVEN],
    [720, EVEN],
    [PHONE, NARROW],
  ])('draws the whole unit, and all it can be narrowed to, in %i px', (room, widths) => {
    const searches = ['', ...diagram.tables.map((table) => table.name), '_', 'nothing like it'];
    // Half of the tables have another marking, as entities.json may say.
    const markings = new Map(diagram.tables.map((table, i) => [table.name, i % 2 ? 'a' : 'b']));
    for (const search of searches) {
      for (const steps of STEPS) {
        for (const marking of ['', 'a']) {
          const narrowed = narrowTables(diagram, { search, steps, marking }, (table) =>
            markings.get(table.name)!,
          );
          const lines = linesOf(narrowed.relations);
          const [centre] = narrowed.found;
          const cards = keyCards(narrowed.tables, narrowed.relations);
          const drawing = drawUnit(cards, lines, widths, room, centre);
          expect(faults(drawing, lines), `${search} ${steps} ${marking}`).toEqual([]);
          expect(drawing.cards).toHaveLength(narrowed.tables.length);
          expect(drawing.lines).toHaveLength(narrowed.relations.length);
          if (room === PHONE) {
            expect(room / drawing.width, `${search} ${steps}`).toBeGreaterThan(READABLE);
          }
        }
      }
    }
  });
});

describe('drawAround', () => {
  const { tables, relations } = databaseDiagram('projects');

  it('shares the related tables between both sides of a table, no taller than its own card', () => {
    const wide: CardWidths = { card: 208, middle: 232 };
    const { lines, drawing } = drawnAround({ tables, relations }, 'entity', wide, 1078);
    const middle = drawing.cards.find(({ name }) => name === 'entity')!;
    const left = drawing.cards.filter(({ x }) => x < middle.x);
    const right = drawing.cards.filter(({ x }) => x > middle.x);
    expect([left.length, right.length].sort()).toEqual([5, 6]);
    expect(drawing.height).toBe(middle.height);
    expect(drawing.height).toBeLessThan(800);
    for (const side of [left, right]) {
      const top = Math.min(...side.map(({ y }) => y));
      const bottom = Math.max(...side.map(({ y, height }) => y + height));
      const off = (top + bottom) / 2 - (middle.y + middle.height / 2);
      expect(Math.abs(off)).toBeLessThanOrEqual(3 * GRID);
    }

    // The foreign keys to itself run on the side that `idea` is not on, and cross nothing there.
    const loops = lines.filter(({ from, to }) => from === 'entity' && to === 'entity');
    expect(loops).toHaveLength(2);
    expect(crossed(drawing, new Set(loops.map(({ id }) => id)))).toEqual([]);
  });

  it('shares the tables on an entity’s page as on the page of the whole unit', () => {
    const { cards, lines, drawing } = drawnAround({ tables, relations }, 'entity', WIDE, 1040);
    const own = lines.filter(({ from, to }) => from === 'entity' || to === 'entity');
    const sides = (each: Drawing) => {
      const { x } = each.cards.find(({ name }) => name === 'entity')!;
      return new Map(each.cards.map((card) => [card.name, Math.sign(card.x - x)]));
    };
    expect(sides(drawUnit(cards, own, WIDE, 1040, 'entity'))).toEqual(sides(drawing));
  });

  it('puts a single table left when it points at the other, else right', () => {
    const xs = (about: string) =>
      drawnAround({ tables, relations }, about, WIDE, 1040).drawing.cards.map(({ x }) => x);
    const [idea, entity] = xs('idea');
    expect(entity).toBeLessThan(idea);
    const [version, pitch] = xs('pitch_version');
    expect(pitch).toBeGreaterThan(version);
  });

  it('starts lines at their rows, and ends them at a head or key', () => {
    const { cards, lines, drawing } = drawnAround({ tables, relations }, 'entity', WIDE, 1040);
    const at = new Map(drawing.cards.map((card) => [card.name, card]));
    const middle = at.get('entity')!;
    expect(at.size).toBe(12);

    const row = cards[0].rows.findIndex((column) => column.name === 'inspired_by');
    const toIdea = lines.find((line) => line.from === 'entity' && line.to === 'idea')!;
    const { points } = drawing.lines.find((line) => line.id === toIdea.id)!;
    expect(points[0].y).toBe(middle.y + 27 + middle.keyRoom + row * 18 + 9);

    // Both foreign keys to itself are drawn, and all lines to it end at its head or key.
    const loops = lines.filter((line) => line.from === 'entity' && line.to === 'entity');
    expect(loops).toHaveLength(2);
    for (const { id, points: corners } of drawing.lines) {
      if (lines.find((line) => line.id === id)!.to !== 'entity') continue;
      expect(corners[corners.length - 1].y).toBeLessThan(middle.y + 27 + 18 + middle.keyRoom);
    }
  });

  it('puts all on one side without room for three columns', () => {
    const { drawing } = drawnAround({ tables, relations }, 'entity', NARROW, 330);
    expect(new Set(drawing.cards.map(({ x }) => x)).size).toBe(2);
  });

  it('draws a table without a relation alone', () => {
    const { drawing } = drawnAround({ tables, relations }, 'audit_entry', WIDE, 1040);
    expect(drawing.cards.map(({ name }) => name)).toEqual(['audit_entry']);
    expect(drawing.lines).toEqual([]);
  });
});

describe('drawUnit', () => {
  const { tables, relations } = databaseDiagram('projects');
  const cards = keyCards(tables, relations);

  it('fits qits-projects into a page’s width, the tables without a relation under a title', () => {
    const { width, title, cards: placed } = drawUnit(cards, linesOf(relations), EVEN, 960);
    expect(width).toBeLessThanOrEqual(960);
    const below = placed.filter(({ y }) => y > title!.y).map(({ name }) => name);
    expect(below).toEqual([
      'agent_harness_capability',
      'agent_mcp_catalog_entry',
      'agent_mcp_credential',
      'agent_surface_configuration_revision',
      'audit_entry',
      'entity_number_sequence',
      'idea_number_sequence',
    ]);
  });

  it('stands a group in two columns on a phone, however far its tables are from the middle', () => {
    const own = ['entity', 'dossier_page', 'dossier_asset', 'dossier_page_asset', 'idea'];
    const lines = linesOf(relations).filter(
      ({ from, to }) => own.includes(from) && own.includes(to),
    );
    const group = cards.filter(({ name }) => own.includes(name));
    const columns = (widths: CardWidths, room: number) =>
      new Set(drawUnit(group, lines, widths, room).cards.map(({ x }) => x)).size;
    expect(columns(NARROW, PHONE)).toBe(2);
    expect(columns(EVEN, 960)).toBeGreaterThan(2);
  });

  it('draws nothing for no table', () => {
    expect(drawUnit([], [], EVEN, 960)).toMatchObject({ cards: [], lines: [], height: 0 });
  });

  /** Diagrams no service has yet: circles, mutual foreign keys, and a table everything points at. */
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('keeps its rules on made-up tables (%i)', (seed) => {
    let state = seed * 7919;
    const random = (most: number) => (state = (state * 48271) % 2147483647) % most;
    for (let round = 0; round < 40; round++) {
      const count = 2 + random(14);
      const made: CardInput[] = Array.from({ length: count }, (_, index) => ({
        name: `t${index}`,
        more: random(2) === 1,
        rows: Array.from({ length: random(7) }, (_row, at) => ({
          name: `c${at}`,
          primary: at < 1 + (index % 2),
        })),
      }));
      const lines: LineInput[] = Array.from({ length: random(26) }, (_, index) => ({
        id: `${index}`,
        from: `t${random(count)}`,
        to: `t${random(3) ? random(count) : 0}`,
        columns: [`c${random(7)}`],
      }));
      for (const room of [330, 960]) {
        expect(faults(drawUnit(made, lines, EVEN, room), lines), `${round}`).toEqual([]);
      }
      const near = made.filter(
        ({ name }) =>
          name === 't0' ||
          lines.some(
            (l) => (l.from === name && l.to === 't0') || (l.to === name && l.from === 't0'),
          ),
      );
      for (const room of [330, 960]) {
        expect(faults(drawAround('t0', near, lines, WIDE, room), lines), `${round}`).toEqual([]);
      }
    }
  });
});
