/**
 * Where `ui-branch-boxes` puts its boxes and lines, in the canvas's own px: the first box, the
 * release's, in the middle, and the others around it. With room for three columns the lightest
 * stands above it, from four on the next lightest below it, and the rest on its left and right; with
 * room for two, all stand on its right; with less, all below it. A box merged into another one
 * stands next to that one.
 *
 * Each box has a line of its own to the middle one, which it meets at a place of its own. The lines
 * of a side run through the gap between two columns, in the order of their boxes, so none crosses or
 * covers another, or a box. Boxes share a width; their heights are what they measure. Which side a
 * box stands on goes by `weight`, which does not change as a box is opened, so no box changes sides.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

export const BOX_WIDTH = 304;
export const BOX_GAP = { x: 72, y: 40 } as const;
/** Three columns are drawn a little smaller rather than given up. */
const SMALLEST = 0.85;
/** How near a box's corner a line may meet its side. */
const CORNER = 24;
/** The room beside a single column that its lines share, and the first one's distance. */
const LANES = { first: 6, room: 14 } as const;

/** A box: its height, how much it holds, and the box it was merged into, if another than the first. */
export interface Box {
  readonly height: number;
  readonly weight: number;
  readonly under?: number;
}

export interface BoxLayout {
  /** The top left corner of each box. */
  readonly points: readonly Point[];
  /** The line from each box to the one it belongs to; none for the first. */
  readonly paths: readonly string[];
  readonly width: number;
  readonly height: number;
}

/** A box and all that was merged into it, the outermost first. */
type Group = readonly number[];

export function placeBoxes(boxes: readonly Box[], room: number): BoxLayout {
  if (boxes.length === 0) return { points: [], paths: [], width: BOX_WIDTH, height: 0 };
  const step = BOX_WIDTH + BOX_GAP.x;
  const parentOf = (index: number) => boxes[index].under ?? 0;
  const groupOf = (index: number): Group => [
    index,
    ...boxes.flatMap((_, at) =>
      at > 0 && at !== index && parentOf(at) === index ? groupOf(at) : [],
    ),
  ];
  const groups = boxes.flatMap((_, at) => (at > 0 && parentOf(at) === 0 ? [groupOf(at)] : []));
  const heightOf = (group: Group) =>
    group.reduce((sum, at) => sum + boxes[at].height + BOX_GAP.y, -BOX_GAP.y);

  const columns =
    groups.length > 1 && room >= SMALLEST * (3 * step - BOX_GAP.x)
      ? 3
      : groups.length > 0 && room >= SMALLEST * (2 * step - BOX_GAP.x)
        ? 2
        : 1;
  const { above, below, left, right } = sidesOf(boxes, groups, columns);

  const ys: number[] = [];
  const xs: number[] = [];
  const stack = (indexes: readonly number[], x: number, top: number) => {
    for (const index of indexes) {
      xs[index] = x;
      ys[index] = top;
      top += boxes[index].height + BOX_GAP.y;
    }
  };
  const middle = columns === 3 ? step : 0;
  // What was merged into the box above stands above that one, so its own line stays free.
  const over = [...above].reverse();
  stack(over, middle, -heightOf(over) - BOX_GAP.y);
  stack([0, ...below.flat()], middle, 0);
  const centre = boxes[0].height / 2;
  for (const [side, x] of [
    [left, 0],
    [right, middle + step],
  ] as const) {
    const all = side.flat();
    if (all.length > 0) stack(all, x, centre - heightOf(all) / 2);
  }

  const top = Math.min(...ys);
  const points = ys.map((y, index) => ({ x: xs[index], y: y - top }));
  const paths = boxes.map(() => '');
  const boxAt = (index: number) => ({ ...points[index], height: boxes[index].height });
  const first = boxAt(0);

  for (const [side, from, to] of [
    [left, BOX_WIDTH, middle],
    [right, middle + step, middle + BOX_WIDTH],
  ] as const) {
    side.forEach(([index], at) => {
      const end = { x: to, y: first.y + (first.height * (at + 1)) / (side.length + 1) };
      paths[index] = curve({ x: from, y: nearest(boxAt(index), end.y) }, end);
    });
  }
  if (above.length > 0) paths[above[0]] = upright(boxAt(above[0]), first);
  below.forEach(([index], at) => {
    // Alone, the box is joined straight down; of several, each goes round those before it.
    paths[index] =
      below.length === 1
        ? upright(boxAt(index), first)
        : around(boxAt(index), first, 'left', at, below.length);
  });
  for (const group of [above, ...below, ...left, ...right]) {
    const outside = left.includes(group) ? 'left' : 'right';
    for (const index of group.slice(1)) {
      const parent = boxAt(parentOf(index));
      const own = boxAt(index);
      const joined = group.filter((at) => at !== group[0] && parentOf(at) === parentOf(index));
      paths[index] =
        gapOf(own, parent) <= BOX_GAP.y
          ? upright(own, parent)
          : around(own, parent, outside, joined.indexOf(index), joined.length);
    }
  }
  return {
    points,
    paths,
    width: columns * step - BOX_GAP.x,
    height: Math.max(...points.map(({ y }, index) => y + boxes[index].height)),
  };
}

/** Which groups stand on which side of the first box. */
function sidesOf(boxes: readonly Box[], groups: readonly Group[], columns: number) {
  const none: { above: Group; below: Group[]; left: Group[]; right: Group[] } = {
    above: [],
    below: [],
    left: [],
    right: [],
  };
  if (columns === 1) return { ...none, below: [...groups] };
  if (columns === 2) return { ...none, right: [...groups] };
  const weightOf = (group: Group) => group.reduce((sum, at) => sum + boxes[at].weight + 1, 0);
  // Of equally light ones the last: main, when it brought nothing.
  const light = [...groups].reverse().sort((a, b) => weightOf(a) - weightOf(b));
  const above = groups.length > 2 ? light[0] : [];
  const below = groups.length > 3 ? [light[1]] : [];
  const left: Group[] = [];
  const right: Group[] = [];
  const total = (side: readonly Group[]) => side.reduce((sum, group) => sum + weightOf(group), 0);
  for (const group of [...light].reverse()) {
    if (group === above || below.includes(group)) continue;
    (total(left) <= total(right) ? left : right).push(group);
  }
  const inOrder = (side: Group[]) => side.sort(([a], [b]) => a - b);
  return { above, below, left: inOrder(left), right: inOrder(right) };
}

type Placed = Point & { readonly height: number };

/** The place on a box's side nearest to `y`, clear of its corners. */
function nearest({ y: top, height }: Placed, y: number): number {
  const corner = Math.min(CORNER, height / 2);
  return Math.min(Math.max(y, top + corner), top + height - corner);
}

/** The free height between two boxes, one over the other. */
function gapOf(a: Placed, b: Placed): number {
  return a.y > b.y ? a.y - b.y - b.height : b.y - a.y - a.height;
}

/** From a box to the next one over or under it, straight. */
function upright(from: Placed, to: Placed): string {
  const x = from.x + BOX_WIDTH / 2;
  return from.y > to.y
    ? `M${x} ${from.y}L${x} ${to.y + to.height}`
    : `M${x} ${from.y + from.height}L${x} ${to.y}`;
}

/** Across the gap between two columns. Curves from one x to another keep their order all along. */
function curve(from: Point, to: Point): string {
  const x = (from.x + to.x) / 2;
  return `M${from.x} ${from.y}C${x} ${from.y} ${x} ${to.y} ${to.x} ${to.y}`;
}

/**
 * From a box round those between it and `to`, on one side of their column: the `at`-th of `count`
 * such lines, each in a lane of its own, the further ones outside.
 */
function around(
  from: Placed,
  to: Placed,
  side: 'left' | 'right',
  at: number,
  count: number,
): string {
  const lane = LANES.first + (LANES.room * at) / Math.max(1, count - 1);
  const edge = side === 'left' ? from.x : from.x + BOX_WIDTH;
  const x = side === 'left' ? edge - lane : edge + lane;
  // The further a box, the further from it its place on the other: so no two lines cross.
  const share = (at + 1) / (count + 1);
  const end = to.y + to.height * (from.y > to.y ? 1 - share : share);
  const start = nearest(from, from.y > to.y ? from.y : from.y + from.height);
  return rounded([
    { x: edge, y: start },
    { x, y: start },
    { x, y: end },
    { x: edge, y: end },
  ]);
}

/** A path through `points`, straight between them, each corner rounded off. */
function rounded(points: readonly Point[], radius = 10): string {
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
