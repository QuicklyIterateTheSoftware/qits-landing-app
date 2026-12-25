/**
 * Where the cards of tables and the lines of their foreign keys stand (qits-5221). Nothing is
 * measured: a card is as tall as its rows, and every line is made of horizontal and vertical
 * stretches.
 *
 * **Layers.** Each group of connected tables stands in columns around one table, by the steps to it,
 * so a line only ever joins the same column or the next one (a line between two sides of the middle
 * column passes over its one card). Lines therefore run only in the channels between the columns,
 * where no card stands. Without room for three columns, a whole unit's tables beyond the second stand
 * in it too (`drawGroup`).
 *
 * **Channels.** Every line's end has a place of its own at its card's side (a multiple of `GRID`),
 * and every upright stretch a track of its own. Where one line ends on the left at the height at
 * which another ends on the right, the first gets the track further left (`tracksOf`), so no two
 * lines ever lie over each other; they only cross.
 */

/** The size of everything, in px: rows are two steps of the grid, a head three. */
export const GRID = 9;
const HEAD = 3;
const ROW = 2;
/** Free height between two cards of a column, in steps. */
const GAP = 2;
/** Between two groups, in px. */
const GROUP_GAP = 36;
/** Between two upright stretches; and between the outermost of them and the cards. */
const TRACK = 9;
const SHORE = 18;
/** Of the title over the tables that stand alone. */
const TITLE = 28;
const CORNER = 4;
/** What showing a unit at no size at all would cost, in px of height: 10 percent smaller costs 600. */
const SMALLER = 6000;

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A card to place: its rows are columns of the table; `more` are left out. */
export interface CardInput {
  readonly name: string;
  readonly rows: readonly { readonly name: string; readonly primary: boolean }[];
  readonly more: boolean;
}

/** A foreign key: a line from the table `from`, at its column's row, to the table `to`. */
export interface LineInput {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly columns: readonly string[];
}

export interface PlacedCard extends Point {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  /** How much taller its last key row is, so that every line to the table ends at its head or key. */
  readonly keyRoom: number;
}

export interface PlacedLine {
  readonly id: string;
  /** The corners, from the foreign key's row to the table it points at. */
  readonly points: readonly Point[];
  /** The same with round corners, for an SVG path. */
  readonly path: string;
  /** The arrow's head at its end. */
  readonly head: string;
}

export interface Drawing {
  readonly cards: readonly PlacedCard[];
  readonly lines: readonly PlacedLine[];
  readonly width: number;
  readonly height: number;
}

/** A whole unit: the connected groups, and below them the tables no line touches. */
export interface UnitDrawing extends Drawing {
  /** Where the title over the tables standing alone is; null without such tables or without groups. */
  readonly title: Point | null;
}

/** How wide a card is; `middle` is the one an entity's page is about. */
export interface CardWidths {
  readonly card: number;
  readonly middle: number;
}

type Side = 'L' | 'R';
/** One end of a line in a channel: at its left or right shore, at a height in steps. */
interface End {
  readonly side: Side;
  y: number;
}
/** A line's stretch in a channel: from one shore to the other, or back to the same. */
interface Stretch {
  readonly line: string;
  readonly a: End;
  readonly b: End;
}

const cardSteps = (card: CardInput) => HEAD + ROW * card.rows.length + (card.more ? ROW : 0) + 1;
/**
 * The last row of a card's key, whose rows come first. A table without one is met at its head and
 * first row.
 */
export const lastKeyRow = (rows: CardInput['rows']): number =>
  Math.max(0, rows.map(({ primary }) => primary).lastIndexOf(true));
const keyRows = ({ rows }: CardInput) => Math.min(rows.length, lastKeyRow(rows) + 1);

const neighbours = (lines: readonly LineInput[]) => {
  const next = new Map<string, Set<string>>();
  const add = (a: string, b: string) => {
    const known = next.get(a);
    if (known) known.add(b);
    else next.set(a, new Set([b]));
  };
  for (const { from, to } of lines) {
    if (from === to) continue;
    add(from, to);
    add(to, from);
  }
  return (name: string): readonly string[] => [...(next.get(name) ?? [])];
};

/** The tables reached from `start` without passing `without`, by steps. */
function reached(
  start: string,
  next: (name: string) => readonly string[],
  without?: string,
): Map<string, number> {
  const steps = new Map([[start, 0]]);
  for (const [name, step] of steps) {
    for (const other of next(name)) {
      if (other !== without && !steps.has(other)) steps.set(other, step + 1);
    }
  }
  return steps;
}

/**
 * The tops nearest to the `wanted` ones, in the same order, with no two cards closer than `GAP`:
 * cards that push each other stand together around the mean of what they want.
 */
function settle(wanted: readonly number[], heights: readonly number[]): number[] {
  interface Block {
    from: number;
    sum: number;
    count: number;
    height: number;
  }
  const blocks: Block[] = [];
  const topOf = (block: Block) => Math.round(block.sum / block.count);
  wanted.forEach((want, index) => {
    let block: Block = { from: index, sum: want, count: 1, height: heights[index] + GAP };
    for (;;) {
      const last = blocks.at(-1);
      if (!last || topOf(last) + last.height <= topOf(block)) break;
      blocks.pop();
      block = {
        from: last.from,
        sum: last.sum + block.sum - block.count * last.height,
        count: last.count + block.count,
        height: last.height + block.height,
      };
    }
    blocks.push(block);
  });
  return blocks.flatMap((block, index) => {
    const end = blocks[index + 1]?.from ?? wanted.length;
    let top = topOf(block);
    return heights.slice(block.from, end).map((height) => {
      const at = top;
      top += height + GAP;
      return at;
    });
  });
}

/** Places for ends that want to be at `wanted` (ascending), each on a `free` step of its own. */
function places(wanted: readonly number[], free: readonly number[]): number[] {
  // cost[j] of the ends so far, the last on free[j]; a straight line is worth a small detour of others.
  const from: number[][] = [];
  let cost = free.map(() => 0);
  wanted.forEach((want, index) => {
    const best: number[] = [];
    const trace: number[] = [];
    let least = index ? Infinity : 0;
    let at = -1;
    free.forEach((step, j) => {
      if (index && j > 0 && cost[j - 1] < least) {
        least = cost[j - 1];
        at = j - 1;
      }
      best.push(least + Math.abs(step - want) + (step === want ? 0 : 3));
      trace.push(at);
    });
    cost = best;
    from.push(trace);
  });
  const result: number[] = [];
  let j = cost.indexOf(Math.min(...cost));
  for (let index = wanted.length - 1; index >= 0; index--) {
    result.unshift(free[j]);
    j = from[index][j];
  }
  return result;
}

const isStraight = ({ a, b }: Stretch) => a.side !== b.side && a.y === b.y;

/**
 * The track of each upright stretch of a channel, from the left (straight lines have none).
 *
 * A line ending on the left shore at the height where another ends on the right one has its track
 * further left. Where that asks for a circle, an end on the right shore moves by half a step, at
 * which height none on the left ever ends. Among the orders left, one with few crossings is taken.
 */
function tracksOf(stretches: readonly Stretch[]): { tracks: Map<string, number>; count: number } {
  const bent = stretches.filter((stretch) => !isStraight(stretch));
  const ends = (stretch: Stretch, side: Side) =>
    [stretch.a, stretch.b].filter((end) => end.side === side);
  const before = (p: Stretch, q: Stretch) =>
    p !== q && ends(p, 'L').some((l) => ends(q, 'R').some((r) => r.y === l.y));

  const span = ({ a, b }: Stretch) => [Math.min(a.y, b.y), Math.max(a.y, b.y)] as const;
  const down = (stretch: Stretch) => {
    const [left] = ends(stretch, 'L');
    const [right] = ends(stretch, 'R');
    return !!left && !!right && left.y < right.y;
  };
  // A first guess: what goes down from the left nests from below, what goes up from above.
  // What returns to its own shore stands next to it.
  const shoreOf = ({ a, b }: Stretch) => (a.side !== b.side ? 0 : a.side === 'L' ? -1 : 1);
  const waiting = [...bent].sort((p, q) => {
    if (shoreOf(p) !== shoreOf(q)) return shoreOf(p) - shoreOf(q);
    if (down(p) !== down(q)) return down(p) ? -1 : 1;
    return down(p) ? span(q)[0] - span(p)[0] : span(p)[0] - span(q)[0];
  });
  const order: Stretch[] = [];
  while (waiting.length) {
    const at = waiting.findIndex((q) => !waiting.some((p) => before(p, q)));
    if (at >= 0) {
      order.push(...waiting.splice(at, 1));
      continue;
    }
    const blocked = waiting.find((q) =>
      ends(q, 'R').some((r) => Number.isInteger(r.y) && waiting.some((p) => before(p, q))),
    );
    const end = blocked && ends(blocked, 'R').find((r) => Number.isInteger(r.y));
    if (!end) {
      order.push(...waiting.splice(0));
      break;
    }
    end.y += 0.5;
  }

  const crossings = (p: Stretch, q: Stretch) => {
    // `p` stands left of `q`: what of q's comes from the left crosses p, and the other way round.
    const [pl, ph] = span(p);
    const [ql, qh] = span(q);
    return (
      ends(q, 'L').filter(({ y }) => y > pl && y < ph).length +
      ends(p, 'R').filter(({ y }) => y > ql && y < qh).length
    );
  };
  for (let round = 0; round < bent.length; round++) {
    let changed = false;
    for (let i = 0; i + 1 < order.length; i++) {
      const [p, q] = [order[i], order[i + 1]];
      if (!before(p, q) && crossings(q, p) < crossings(p, q)) {
        order[i] = q;
        order[i + 1] = p;
        changed = true;
      }
    }
    if (!changed) break;
  }

  const tracks = new Map<string, number>();
  const placed: { stretch: Stretch; track: number }[] = [];
  let count = 0;
  for (const stretch of order) {
    const [low, high] = span(stretch);
    let track = 0;
    for (const other of placed) {
      const [from, to] = span(other.stretch);
      const apart = high + 1 <= from || to + 1 <= low;
      if (!apart || before(other.stretch, stretch)) track = Math.max(track, other.track + 1);
    }
    placed.push({ stretch, track });
    tracks.set(stretch.line, track);
    count = Math.max(count, track + 1);
  }
  return { tracks, count };
}

/** A path through `points` with round corners. */
function rounded(points: readonly Point[]): string {
  let path = `M${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [from, at, to] = [points[i - 1], points[i], points[i + 1]];
    const toward = (other: Point) => {
      const length = Math.abs(other.x - at.x) + Math.abs(other.y - at.y);
      const r = Math.min(CORNER, length / 2);
      return {
        x: at.x + (Math.sign(other.x - at.x) * r || 0),
        y: at.y + (Math.sign(other.y - at.y) * r || 0),
      };
    };
    const a = toward(from);
    const b = toward(to);
    path += `L${a.x},${a.y}Q${at.x},${at.y} ${b.x},${b.y}`;
  }
  const end = points[points.length - 1];
  return `${path}L${end.x},${end.y}`;
}

/** An arrow's head whose point touches the card at `end`, on a line coming from `from`. */
function arrow(from: Point, end: Point): string {
  const back = Math.sign(from.x - end.x) * 7;
  return `M${end.x},${end.y}l${back},-3.5v7z`;
}

/**
 * Draws the tables of `layers`, each in the column of its layer: one card in layer 0, and lines only
 * between tables of the same layer, of neighbouring ones, or of 1 and -1.
 */
function drawLayers(
  cards: ReadonlyMap<string, CardInput>,
  lines: readonly LineInput[],
  layers: ReadonlyMap<string, number>,
  widths: CardWidths,
): Drawing {
  const layerOf = (name: string) => layers.get(name) ?? 0;
  const lowest = Math.min(...layers.values());
  const highest = Math.max(...layers.values());
  const middle = [...layers].find(([, layer]) => layer === 0)![0];
  const next = neighbours(lines);

  const rowIndex = ({ from, columns }: LineInput) =>
    Math.max(
      0,
      cards.get(from)!.rows.findIndex((row) => columns.includes(row.name)),
    );
  // A line of the middle card to itself runs down past the rows above its own: it stands where it
  // crosses the fewest lines leaving those, then where there are fewer lines at all.
  const loops = lines.filter(({ from, to }) => from === middle && to === middle);
  const inTheWay = (side: number) => {
    const there = lines.filter(
      ({ from, to }) =>
        (from === middle && layerOf(to) * side > 0) || (to === middle && layerOf(from) * side > 0),
    );
    const crossed = loops.flatMap((loop) =>
      there.filter((line) => line.from === middle && rowIndex(line) < rowIndex(loop)),
    );
    return crossed.length * (lines.length + 1) + there.length;
  };
  const loopSide: Side = inTheWay(-1) < inTheWay(1) ? 'L' : 'R';
  // Where each line leaves and arrives: a channel's number is the layer on its left.
  const routes = lines.map((line) => {
    const [from, to] = [layerOf(line.from), layerOf(line.to)];
    if (from === to) {
      const side: Side = from > 0 ? 'R' : from < 0 ? 'L' : loopSide;
      return { line, fromSide: side, toSide: side, over: false };
    }
    const over = Math.abs(from - to) > 1;
    // Over the middle column the line leaves both cards on the sides that face it.
    const right = to > from;
    return { line, fromSide: right ? 'R' : 'L', toSide: right ? 'L' : 'R', over } as const;
  });

  // Lines arrive at a card's head and key only, never at the row of another column: its last key row
  // grows until each has its place.
  const growth = new Map<string, number>();
  for (const name of layers.keys()) {
    const card = cards.get(name)!;
    const needed = (['L', 'R'] as const).map((side) => {
      const arriving = routes.filter(({ line, toSide }) => line.to === name && toSide === side);
      const rows = routes.flatMap(({ line, fromSide }) =>
        line.from === name && fromSide === side ? [rowIndex(line)] : [],
      );
      // A second foreign key on the same row leaves next to it, perhaps in the key.
      const second = rows.length - new Set(rows).size;
      return arriving.length + second + rows.filter((row) => row <= keyRows(card)).length;
    });
    growth.set(name, Math.max(0, Math.max(...needed) + 1 - HEAD - ROW * keyRows(card)));
  }
  const heightOf = (name: string) => cardSteps(cards.get(name)!) + growth.get(name)!;
  /** Where a card's head and key end, in steps from its top. */
  const keyEnd = (name: string) => HEAD + ROW * keyRows(cards.get(name)!) + growth.get(name)!;
  /** The middle of the row a line leaves, in steps from its card's top. */
  const rowOf = (line: LineInput) => {
    const index = rowIndex(line);
    const below = index >= keyRows(cards.get(line.from)!);
    return HEAD + ROW * index + 1 + (below ? growth.get(line.from)! : 0);
  };

  // The columns' order: next to the middle, connected tables stand together; a table the middle one
  // points at near the row that does. Further out, near what it is connected to.
  const columns = new Map<number, string[]>([[0, [middle]]]);
  const tall = heightOf(middle);
  for (const side of [-1, 1]) {
    const near = [...layers].filter(([, layer]) => layer === side).map(([name]) => name);
    const pieces: string[][] = [];
    const seen = new Set<string>();
    for (const name of [...near].sort()) {
      if (seen.has(name)) continue;
      const piece = [...reached(name, next, middle).keys()].filter(
        (other) => layerOf(other) === side,
      );
      piece.forEach((other) => seen.add(other));
      pieces.push(piece);
    }
    const pointed = (piece: readonly string[]) => {
      const rows = lines.filter((line) => line.from === middle && piece.includes(line.to));
      return rows.length ? Math.min(...rows.map(rowOf)) : undefined;
    };
    const free = pieces.filter((piece) => pointed(piece) === undefined);
    const keyed = pieces.map((piece) => ({
      piece,
      at: pointed(piece) ?? ((free.indexOf(piece) + 0.5) / free.length) * tall,
    }));
    columns.set(
      side,
      keyed.sort((a, b) => a.at - b.at).flatMap(({ piece }) => piece),
    );
    for (let layer = 2 * side; layer >= lowest && layer <= highest; layer += side) {
      const inner = columns.get(layer - side)!;
      const rank = (name: string) => {
        const at = next(name).flatMap((other) => {
          const index = inner.indexOf(other);
          return index < 0 ? [] : [index];
        });
        return at.reduce((sum, index) => sum + index, 0) / Math.max(at.length, 1);
      };
      columns.set(
        layer,
        [...layers]
          .flatMap(([name, own]) => (own === layer ? [name] : []))
          .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)),
      );
    }
  }

  // The heights: outward from the middle, back inward, and outward again.
  const top = new Map<string, number>([[middle, 0]]);
  const mean = (values: readonly number[]) =>
    values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : undefined;
  // With cards on both sides, several on one have their middle at the middle card's. A single one, or
  // the only side, stands around its key, but along the card where one is longer.
  const both = [-1, 1].every((side) => columns.get(side)?.length);
  const pivot = new Map<number, number>();
  for (const side of [-1, 1]) {
    const names = columns.get(side) ?? [];
    const stack = names.reduce((sum, name) => sum + heightOf(name) + GAP, -GAP);
    const atKey = Math.max(Math.min(0, tall - stack), (keyEnd(middle) - stack) / 2) + stack / 2;
    pivot.set(
      side,
      both && names.length > 1 ? tall / 2 : Math.min(atKey, Math.max(tall, stack) - stack / 2),
    );
  }
  const settleLayer = (layer: number, toward: number) => {
    const names = columns.get(layer) ?? [];
    const wanted = names.map((name) => {
      const at = mean(
        lines.flatMap((line) => {
          const other = line.from === name ? line.to : line.to === name ? line.from : '';
          if (!other || layerOf(other) !== toward) return [];
          // Its foreign key's row faces the key of what it points at, and the other way round.
          if (line.to === name) return [top.get(other)! + rowOf(line) - keyEnd(name) / 2];
          return toward === 0
            ? [pivot.get(layer)! - heightOf(name) / 2]
            : [top.get(other)! + keyEnd(other) / 2 - rowOf(line)];
        }),
      );
      return at ?? top.get(name) ?? pivot.get(Math.sign(layer))! - heightOf(name) / 2;
    });
    const tops = settle(wanted, names.map(heightOf));
    // Cards with none behind them reach no further than the middle one, or as far above as below it.
    if (both && toward === 0 && !columns.has(2 * layer) && names.length > 1) {
      const stack = names.reduce((sum, name) => sum + heightOf(name) + GAP, -GAP);
      let low = Math.min(0, Math.round((tall - stack) / 2));
      let high = Math.max(tall, low + stack);
      names.forEach((name, index) => {
        tops[index] = Math.max(tops[index], low);
        low = tops[index] + heightOf(name) + GAP;
      });
      for (let index = names.length - 1; index >= 0; index--) {
        tops[index] = Math.min(tops[index], high - heightOf(names[index]));
        high = tops[index] - GAP;
      }
    }
    tops.forEach((at, index) => top.set(names[index], at));
  };
  for (const side of [-1, 1]) {
    const last = side < 0 ? lowest : highest;
    for (let layer = side; layer * side <= last * side; layer += side) {
      settleLayer(layer, layer - side);
    }
    for (let layer = last - side; layer * side > 0; layer -= side) settleLayer(layer, layer + side);
    for (let layer = 2 * side; layer * side <= last * side; layer += side) {
      settleLayer(layer, layer - side);
    }
  }

  // The places at the cards' sides: a foreign key at its row, what arrives where it is straightest.
  const taken = new Map<string, Set<number>>();
  const takenAt = (name: string, side: Side) => {
    const key = `${name} ${side}`;
    if (!taken.has(key)) taken.set(key, new Set());
    return taken.get(key)!;
  };
  const free = (name: string, side: Side) =>
    Array.from({ length: heightOf(name) - 1 }, (_, index) => index + 1).filter(
      (step) => !takenAt(name, side).has(step),
    );
  const leaves = new Map<string, number>();
  for (const { line, fromSide } of routes) {
    const row = rowOf(line);
    const step = free(line.from, fromSide).reduce((best, at) =>
      Math.abs(at - row) < Math.abs(best - row) ? at : best,
    );
    takenAt(line.from, fromSide).add(step);
    leaves.set(line.id, top.get(line.from)! + step);
  }
  // Over the middle column, each line has a height of its own above the card.
  const passes = new Map<string, number>();
  for (const { line, over } of routes) {
    if (over) passes.set(line.id, top.get(middle)! - GAP - passes.size);
  }
  const arrives = new Map<string, number>();
  for (const name of layers.keys()) {
    for (const side of ['L', 'R'] as const) {
      const wanted = routes
        .filter(({ line, toSide }) => line.to === name && toSide === side)
        .map(({ line }) => {
          const from = (passes.get(line.id) ?? leaves.get(line.id)!) - top.get(name)!;
          // A line from the card itself ends below all others, the one from the highest row lowest,
          // so that it runs inside of what comes from other cards.
          return line.from === name
            ? { id: line.id, at: keyEnd(name) - 1, last: 1, then: -from }
            : { id: line.id, at: from, last: 0, then: from };
        })
        .sort((a, b) => a.last - b.last || a.then - b.then);
      if (!wanted.length) continue;
      const steps = places(
        wanted.map(({ at }) => at),
        free(name, side).filter((step) => step < keyEnd(name)),
      );
      wanted.forEach(({ id }, index) => arrives.set(id, top.get(name)! + steps[index]));
    }
  }

  // The channels, and the widths they need.
  const stretches = new Map<number, Stretch[]>();
  const add = (channel: number, stretch: Stretch) =>
    stretches.set(channel, [...(stretches.get(channel) ?? []), stretch]);
  const parts = routes.map(({ line, fromSide, toSide, over }) => {
    const channelAt = (layer: number, side: Side) => (side === 'R' ? layer : layer - 1);
    // A card's right side is its channel's left shore.
    const shore = (side: Side): Side => (side === 'R' ? 'L' : 'R');
    const a: End = { side: shore(fromSide), y: leaves.get(line.id)! };
    const b: End = { side: shore(toSide), y: arrives.get(line.id)! };
    const first = channelAt(layerOf(line.from), fromSide);
    if (!over) {
      const only: Stretch = { line: line.id, a, b };
      add(first, only);
      return [{ channel: first, stretch: only }];
    }
    const y = passes.get(line.id)!;
    const second = channelAt(layerOf(line.to), toSide);
    const up: Stretch = { line: line.id, a, b: { side: shore(a.side), y } };
    const down: Stretch = { line: line.id, a: { side: shore(b.side), y }, b };
    add(first, up);
    add(second, down);
    return [
      { channel: first, stretch: up },
      { channel: second, stretch: down },
    ];
  });
  const tracks = new Map([...stretches].map(([channel, all]) => [channel, tracksOf(all)]));
  const channelWidth = (channel: number) => {
    const count = tracks.get(channel)?.count ?? 0;
    const inside = channel >= lowest && channel < highest;
    if (!inside) return count ? SHORE + (count - 1) * TRACK + 2 : 0;
    return Math.max(2 * SHORE, 2 * SHORE + (count - 1) * TRACK);
  };
  const left = new Map<number, number>();
  const start = new Map<number, number>();
  const widthOf = (layer: number) => (layer === 0 ? widths.middle : widths.card);
  let x = channelWidth(lowest - 1);
  for (let layer = lowest; layer <= highest; layer++) {
    left.set(layer, x);
    x += widthOf(layer);
    start.set(layer, x);
    x += channelWidth(layer);
  }
  const width = x;
  const shoreX = (channel: number, side: Side) =>
    side === 'L' ? start.get(channel)! : left.get(channel + 1)!;
  const trackX = (channel: number, track: number) => {
    // Left of all columns the tracks lie against the first one.
    const from =
      channel < lowest
        ? left.get(lowest)! - SHORE - (tracks.get(channel)!.count - 1) * TRACK
        : start.get(channel)! + SHORE;
    return from + track * TRACK;
  };

  const highestTop = Math.min(...top.values(), ...passes.values());
  const px = (step: number) => (step - highestTop) * GRID;
  const drawn = routes.map(({ line }, index): PlacedLine => {
    const points: Point[] = [];
    for (const { channel, stretch } of parts[index]) {
      const { a, b } = stretch;
      points.push({ x: shoreX(channel, a.side), y: px(a.y) });
      if (!isStraight(stretch)) {
        const at = trackX(channel, tracks.get(channel)!.tracks.get(line.id)!);
        points.push({ x: at, y: px(a.y) }, { x: at, y: px(b.y) });
      }
      points.push({ x: shoreX(channel, b.side), y: px(b.y) });
    }
    const corners = points.filter((point, at) => {
      const [last, following] = [points[at - 1], points[at + 1]];
      return !last || !following || !(last.y === point.y && point.y === following.y);
    });
    return {
      id: line.id,
      points: corners,
      path: rounded(corners),
      head: arrow(corners[corners.length - 2], corners[corners.length - 1]),
    };
  });
  const placed = [...layers].map(([name, layer]) => ({
    name,
    x: left.get(layer)!,
    y: px(top.get(name)!),
    width: widthOf(layer),
    height: heightOf(name) * GRID,
    keyRoom: growth.get(name)! * GRID,
  }));
  return {
    cards: placed,
    lines: drawn,
    width,
    height: Math.max(...placed.map((card) => card.y + card.height)),
  };
}

/** A line whose two tables are among `cards`. */
const between = (cards: ReadonlyMap<string, CardInput>, lines: readonly LineInput[]) =>
  lines.filter(({ from, to }) => cards.has(from) && cards.has(to));

/**
 * Which side of `middle` each table stands on, as the layer of its steps to it: below zero on the
 * left. The one rule for an entity's page and for a unit's groups: whichever way the foreign keys
 * point, the sides are filled to the same height, the largest first. What stays connected without the
 * middle table stays on one side; null where that is all of it.
 */
function sharedSides(
  middle: string,
  names: readonly string[],
  cards: ReadonlyMap<string, CardInput>,
  lines: readonly LineInput[],
): Map<string, number> | null {
  const next = neighbours(lines);
  const steps = reached(middle, next);
  const pieces: { names: string[]; depth: number; near: number }[] = [];
  const seen = new Set([middle]);
  for (const name of names) {
    if (seen.has(name)) continue;
    const piece = [...reached(name, next, middle).keys()];
    piece.forEach((other) => seen.add(other));
    const near = piece
      .filter((other) => steps.get(other) === 1)
      .reduce((sum, other) => sum + cardSteps(cards.get(other)!) + GAP, 0);
    const depth = Math.max(...piece.map((other) => steps.get(other)!));
    pieces.push({ names: piece, depth, near });
  }
  if (pieces.length < 2) return null;
  // The deep ones on the right, the others where there is more room.
  const deep = Math.max(...pieces.map(({ depth }) => depth));
  const height = { left: 0, right: 0 };
  const layers = new Map([[middle, 0]]);
  for (const piece of pieces.sort((a, b) => b.depth - a.depth || b.near - a.near)) {
    const right =
      deep > 1 && piece.depth > 1
        ? height.right <= 2 * height.left || !height.right
        : height.right <= height.left;
    height[right ? 'right' : 'left'] += piece.near;
    for (const name of piece.names) {
      layers.set(name, (right ? 1 : -1) * steps.get(name)!);
    }
  }
  return layers;
}

/**
 * The sides of the tables around `middle`, each related to it: shared (`sharedSides`), or all on the
 * right without `room` for three columns. A single one stands left when it points at the middle one.
 */
export function sidesAround(
  middle: string,
  cards: readonly CardInput[],
  lines: readonly LineInput[],
  widths: CardWidths,
  room: number,
): ReadonlyMap<string, number> {
  const byName = new Map(cards.map((card) => [card.name, card]));
  const own = between(byName, lines);
  const names = cards.flatMap(({ name }) => (name === middle ? [] : [name]));
  const wide = hasThree(widths, room);
  const shared = wide ? sharedSides(middle, names, byName, own) : null;
  if (shared) return shared;
  const pointsAt = (name: string) => own.some(({ from, to }) => from === name && to === middle);
  const side = wide && names.every(pointsAt) ? -1 : 1;
  return new Map([[middle, 0], ...names.map((name) => [name, side] as const)]);
}

/** One table in the middle, and the tables it is related to around it (`sidesAround`). */
export function drawAround(
  middle: string,
  cards: readonly CardInput[],
  lines: readonly LineInput[],
  widths: CardWidths,
  room: number,
): Drawing {
  const byName = new Map(cards.map((card) => [card.name, card]));
  const layers = sidesAround(middle, cards, lines, widths, room);
  return drawLayers(byName, between(byName, lines), layers, widths);
}

/** Whether three columns stand next to each other in `room`: a phone has none for them. */
const hasThree = (widths: CardWidths, room: number) =>
  room >= widths.middle + 2 * widths.card + 4 * SHORE;

/**
 * The ways to draw one connected group: around `middle`, on both of its sides or on one. Without
 * room for three columns there are only two: whatever is further out stands in the second as well,
 * next to what it is connected to, with the lines between them on its outer side.
 */
function drawGroup(
  names: readonly string[],
  cards: ReadonlyMap<string, CardInput>,
  lines: readonly LineInput[],
  widths: CardWidths,
  middle: string,
  room: number,
): Drawing[] {
  const steps = reached(middle, neighbours(lines));
  if (!hasThree(widths, room)) {
    const layers = new Map([...steps].map(([name, step]) => [name, Math.min(step, 1)]));
    return [drawLayers(cards, lines, layers, widths)];
  }
  const oneSided = drawLayers(cards, lines, steps, widths);
  const shared = sharedSides(middle, names, cards, lines);
  return shared ? [drawLayers(cards, lines, shared, widths), oneSided] : [oneSided];
}

/** Puts drawings next to and below each other, none over another, in `room`. */
function pack(drawings: readonly Drawing[], room: number): { at: Point[]; height: number } {
  const at: Point[] = [];
  drawings.forEach((drawing, index) => {
    const xs = [0];
    const ys = [0];
    at.forEach((point, other) => {
      xs.push(point.x + drawings[other].width + GROUP_GAP);
      ys.push(point.y + drawings[other].height + GROUP_GAP);
    });
    const free = (x: number, y: number) =>
      at.every(
        (point, other) =>
          x + drawing.width + GROUP_GAP <= point.x ||
          point.x + drawings[other].width + GROUP_GAP <= x ||
          y + drawing.height + GROUP_GAP <= point.y ||
          point.y + drawings[other].height + GROUP_GAP <= y,
      );
    const spots = xs
      .filter((x) => x === 0 || x + drawing.width <= room)
      .flatMap((x) => ys.filter((y) => free(x, y)).map((y) => ({ x, y })))
      .sort((a, b) => a.y - b.y || a.x - b.x);
    at[index] = spots[0];
  });
  return {
    at,
    height: Math.max(0, ...at.map((point, index) => point.y + drawings[index].height)),
  };
}

/**
 * A whole unit, or what is left of it: each group of connected tables around the table with the most
 * others at it (or around `centre`), the groups packed into `room`, and the tables without a
 * line in a grid below them.
 */
export function drawUnit(
  cards: readonly CardInput[],
  lines: readonly LineInput[],
  widths: CardWidths,
  room: number,
  centre?: string,
): UnitDrawing {
  const byName = new Map(cards.map((card) => [card.name, card]));
  const own = between(byName, lines);
  const next = neighbours(own);
  const touched = new Set(own.flatMap(({ from, to }) => [from, to]));

  const groups: Drawing[][] = [];
  const seen = new Set<string>();
  for (const { name } of cards) {
    if (seen.has(name) || !touched.has(name)) continue;
    const names = [...reached(name, next).keys()].sort();
    names.forEach((other) => seen.add(other));
    const inside = new Set(names);
    const middle =
      centre && inside.has(centre)
        ? centre
        : names.reduce((best, other) => (next(other).length > next(best).length ? other : best));
    const ways = drawGroup(
      names,
      byName,
      own.filter((line) => inside.has(line.from)),
      widths,
      middle,
      room,
    );
    groups.push(ways);
  }
  groups.sort((a, b) => b[0].height * b[0].width - a[0].height * a[0].width);

  // Every choice of ways for the largest groups, the rest on both sides: the lowest on the page is
  // taken, where a drawing wider than the room is shown smaller, which counts against it.
  const chosen = Math.min(groups.length, 6);
  let best: { drawings: Drawing[]; at: Point[]; height: number; cost: number } | undefined;
  for (let choice = 0; choice < 2 ** chosen; choice++) {
    if (groups.some((ways, index) => (choice >> index) & 1 && ways.length < 2)) continue;
    const drawings = groups.map((ways, index) => ways[index < chosen ? (choice >> index) & 1 : 0]);
    const packed = pack(drawings, Math.max(room, ...drawings.map((drawing) => drawing.width)));
    const zoom = Math.min(1, room / Math.max(...drawings.map((drawing) => drawing.width)));
    const cost = packed.height * zoom + (1 - zoom) * SMALLER;
    if (!best || cost < best.cost) best = { drawings, cost, ...packed };
  }

  const placed: PlacedCard[] = [];
  const drawn: PlacedLine[] = [];
  let width = 0;
  best?.drawings.forEach((drawing, index) => {
    const by = best.at[index];
    width = Math.max(width, by.x + drawing.width);
    placed.push(...drawing.cards.map((card) => ({ ...card, x: card.x + by.x, y: card.y + by.y })));
    drawn.push(...drawing.lines.map((line) => moved(line, by)));
  });
  let height = best?.height ?? 0;

  const alone = cards.filter(({ name }) => !touched.has(name));
  let title: Point | null = null;
  if (alone.length) {
    let y = 0;
    if (height) {
      title = { x: 0, y: height + GROUP_GAP };
      y = title.y + TITLE;
    }
    const step = widths.card + 2 * GRID;
    const across = Math.max(1, Math.floor((Math.max(room, width) + 2 * GRID) / step));
    // Columns filled from the shortest, so cards of different heights leave no holes.
    const columns = Array.from({ length: Math.min(across, alone.length) }, () => y);
    for (const card of alone) {
      const at = columns.indexOf(Math.min(...columns));
      const tall = cardSteps(card) * GRID;
      placed.push({
        name: card.name,
        x: at * step,
        y: columns[at],
        width: widths.card,
        height: tall,
        keyRoom: 0,
      });
      columns[at] += tall + GAP * GRID;
    }
    height = Math.max(...columns) - GAP * GRID;
    width = Math.max(width, columns.length * step - 2 * GRID);
  }
  return { cards: placed, lines: drawn, width, height, title };
}

function moved(line: PlacedLine, by: Point): PlacedLine {
  const points = line.points.map(({ x, y }) => ({ x: x + by.x, y: y + by.y }));
  return {
    id: line.id,
    points,
    path: rounded(points),
    head: arrow(points[points.length - 2], points[points.length - 1]),
  };
}
