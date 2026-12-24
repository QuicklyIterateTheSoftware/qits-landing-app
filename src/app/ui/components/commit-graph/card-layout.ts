import type { CommitGraph, GraphRow } from '$core/release-requests/commit-graph';

/**
 * Where `ui-commit-graph` puts its cards and lines, in the graph's own px. Every card has one size,
 * so the whole drawing follows from the commits' lanes and levels: nothing is measured.
 */

/** A card's size, and the free space between two cards. */
export const CARD = { width: 256, height: 76 } as const;
export const GAP = { x: 32, y: 36 } as const;
/** The room over the first level for a lane's header; the header sits at its bottom. */
export const HEADER_HEIGHT = 148;

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The top left corner of the card at a lane and level. */
export function cardAt({ lane, level }: Pick<GraphRow, 'lane' | 'level'>): Point {
  return { x: lane * (CARD.width + GAP.x), y: level * (CARD.height + GAP.y) };
}

/** The size of the drawing: its cards, and the headers over them when there are any. */
export function graphSize(graph: CommitGraph, lanes: number, headed: boolean) {
  const columns = Math.max(1, graph.width, lanes);
  const levels = graph.rows.reduce((most, row) => Math.max(most, row.level + 1), 0);
  return {
    width: columns * (CARD.width + GAP.x) - GAP.x,
    height: levels * (CARD.height + GAP.y) - GAP.y + (headed ? HEADER_HEIGHT : 0),
  };
}

/** A line of the graph: the commits it joins, its corners from the child down to the parent. */
export interface GraphLine {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** The parent's lane, which colours the line. */
  readonly lane: number;
  readonly path: string;
}

/**
 * The line of each link, from the middle of the child's bottom to the middle of the parent's top.
 * It changes lanes in the space under the child and runs down the parent's lane; where a card of
 * that lane is in between, it passes it in the space left of the lane. The lines that reach
 * furthest come first, so a shorter one is drawn over them.
 */
export function graphLines(graph: CommitGraph): readonly GraphLine[] {
  const rows = new Map(graph.rows.map((row) => [row.hash, row]));
  const taken = new Set(graph.rows.map((row) => `${row.lane}:${row.level}`));
  const reach = (line: GraphLine) => Math.abs(rows.get(line.from)!.lane - line.lane);
  return graph.links
    .map(({ from, to }): GraphLine => {
      const child = rows.get(from)!;
      const parent = rows.get(to)!;
      const top = cardAt(child);
      const end = cardAt(parent);
      const start = { x: top.x + CARD.width / 2, y: top.y + CARD.height };
      const stop = { x: end.x + CARD.width / 2, y: end.y };
      const turn = start.y + GAP.y / 2;
      let blocked = false;
      for (let level = child.level + 1; level < parent.level; level++) {
        blocked ||= taken.has(`${parent.lane}:${level}`);
      }
      const side = end.x - GAP.x / 2;
      const last = stop.y - GAP.y / 2;
      const corners = blocked
        ? [
            { x: start.x, y: turn },
            { x: side, y: turn },
            { x: side, y: last },
            { x: stop.x, y: last },
          ]
        : [
            { x: start.x, y: turn },
            { x: stop.x, y: turn },
          ];
      return {
        id: `${from}>${to}`,
        from,
        to,
        lane: parent.lane,
        path: rounded([start, ...corners, stop]),
      };
    })
    .sort((a, b) => reach(b) - reach(a));
}

/** A path through `points`, straight between them, each corner rounded off. */
export function rounded(points: readonly Point[], radius = 10): string {
  const [first, ...rest] = points;
  let path = `M${first.x} ${first.y}`;
  rest.forEach((point, index) => {
    const before = points[index];
    const after = rest[index + 1];
    if (!after) {
      path += `L${point.x} ${point.y}`;
      return;
    }
    const into = Math.hypot(point.x - before.x, point.y - before.y);
    const out = Math.hypot(after.x - point.x, after.y - point.y);
    const r = Math.min(radius, into / 2, out / 2);
    if (r === 0) return;
    const enter = towards(point, before, r / into);
    const leave = towards(point, after, r / out);
    path += `L${enter.x} ${enter.y}Q${point.x} ${point.y} ${leave.x} ${leave.y}`;
  });
  return path;
}

function towards(from: Point, to: Point, share: number): Point {
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
}
