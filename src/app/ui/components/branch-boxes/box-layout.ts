import { rounded, type Point } from '$ui/components/commit-graph/card-layout';

/**
 * Where `ui-branch-boxes` puts its boxes and lines, in the canvas's own px: the first box on top,
 * the others below it in as many columns as the width takes, each in the column that is shortest
 * so far. Boxes share a width; their heights are what they measure.
 */

export const BOX_WIDTH = 304;
export const BOX_GAP = { x: 40, y: 48 } as const;
/** How far under a lower box's top its line comes in. */
const ENTRY = 24;

export interface BoxLayout {
  /** The top left corner of each box. */
  readonly points: readonly Point[];
  /** The line of each box but the first, from it to the first; at the box's own index. */
  readonly paths: readonly string[];
  readonly width: number;
  readonly height: number;
}

export function placeBoxes(heights: readonly number[], room: number): BoxLayout {
  const step = BOX_WIDTH + BOX_GAP.x;
  const below = heights.length - 1;
  const columns = Math.max(1, Math.min(below, Math.floor((room + BOX_GAP.x) / step)));
  const width = columns * step - BOX_GAP.x;
  const top = { x: (width - BOX_WIDTH) / 2, y: 0 };
  const start = { x: width / 2, y: heights[0] ?? 0 };
  const first = start.y + BOX_GAP.y;
  const turn = start.y + BOX_GAP.y / 2;
  const bottoms = Array.from({ length: columns }, () => first);
  const points: Point[] = [top];
  const paths: string[] = [''];
  for (const height of heights.slice(1)) {
    const column = bottoms.indexOf(Math.min(...bottoms));
    const at = { x: column * step, y: bottoms[column] };
    bottoms[column] += height + BOX_GAP.y;
    points.push(at);
    const middle = at.x + BOX_WIDTH / 2;
    const side = at.x - BOX_GAP.x / 2;
    // A box of the first row is entered from above; a lower one past the boxes over it, on the left.
    const corners =
      at.y === first
        ? [
            { x: middle, y: at.y },
            { x: middle, y: turn },
          ]
        : [
            { x: at.x, y: at.y + ENTRY },
            { x: side, y: at.y + ENTRY },
            { x: side, y: turn },
          ];
    paths.push(rounded([...corners, { x: start.x, y: turn }, start]));
  }
  return {
    points,
    paths,
    width,
    height: below > 0 ? Math.max(...bottoms) - BOX_GAP.y : start.y,
  };
}
