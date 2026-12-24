/**
 * Where `ui-branch-boxes` puts its boxes and lines, in the canvas's own px: the first box on top,
 * the others below it in as many columns as the width takes, each in the column that is shortest
 * so far, with the boxes that hang under it. Boxes share a width; their heights are what they measure.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

export const BOX_WIDTH = 304;
export const BOX_GAP = { x: 40, y: 48 } as const;
/** How far under a lower box's top its line comes in. */
const ENTRY = 24;

/** A box: its height, and the box it hangs under when that is not the first, by its index. */
export interface Box {
  readonly height: number;
  readonly under?: number;
}

export interface BoxLayout {
  /** The top left corner of each box. */
  readonly points: readonly Point[];
  /** The line from each box to the one it hangs under; none for the first. */
  readonly paths: readonly string[];
  readonly width: number;
  readonly height: number;
}

export function placeBoxes(boxes: readonly Box[], room: number): BoxLayout {
  const step = BOX_WIDTH + BOX_GAP.x;
  const indexes = boxes.map((_, index) => index).slice(1);
  const hanging = (parent: number) => indexes.filter((at) => (boxes[at].under ?? 0) === parent);
  const beside = hanging(0);
  const columns = Math.max(1, Math.min(beside.length, Math.floor((room + BOX_GAP.x) / step)));
  const width = columns * step - BOX_GAP.x;
  const points: Point[] = [{ x: (width - BOX_WIDTH) / 2, y: 0 }];
  const paths: string[] = [''];
  const bottoms = Array.from({ length: columns }, () => (boxes[0]?.height ?? 0) + BOX_GAP.y);

  const place = (index: number, parent: number, column: number): void => {
    const at = { x: column * step, y: bottoms[column] };
    points[index] = at;
    bottoms[column] += boxes[index].height + BOX_GAP.y;
    paths[index] = lineTo(at, { ...points[parent], height: boxes[parent].height });
    // What was merged into this box stands right under it.
    for (const inner of hanging(index)) place(inner, index, column);
  };
  for (const index of beside) place(index, 0, bottoms.indexOf(Math.min(...bottoms)));
  return {
    points,
    paths,
    width,
    height: beside.length > 0 ? Math.max(...bottoms) - BOX_GAP.y : (boxes[0]?.height ?? 0),
  };
}

/**
 * The line from a box up to the bottom of the one it hangs under. Next below it, it leaves at the
 * top; further down it passes the boxes in between on their left.
 */
function lineTo(at: Point, parent: Point & { readonly height: number }): string {
  const end = { x: parent.x + BOX_WIDTH / 2, y: parent.y + parent.height };
  const turn = end.y + BOX_GAP.y / 2;
  const middle = at.x + BOX_WIDTH / 2;
  const side = at.x - BOX_GAP.x / 2;
  const corners =
    at.y === end.y + BOX_GAP.y
      ? [
          { x: middle, y: at.y },
          { x: middle, y: turn },
        ]
      : [
          { x: at.x, y: at.y + ENTRY },
          { x: side, y: at.y + ENTRY },
          { x: side, y: turn },
        ];
  return rounded([...corners, { x: end.x, y: turn }, end]);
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
