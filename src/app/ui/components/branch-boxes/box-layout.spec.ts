import { BOX_GAP, BOX_WIDTH, placeBoxes, type Box, type Point } from './box-layout';

const STEP = BOX_WIDTH + BOX_GAP.x;
const WIDE = 3 * STEP;
const MIDDLE = STEP;

/** A box as tall as what it holds. */
const box = (weight: number, under?: number): Box => ({ height: 60 + weight * 60, weight, under });

/** The points a path runs through, its curves followed. */
function along(path: string): Point[] {
  const parts = [...path.matchAll(/([MLCQ])([^MLCQ]*)/g)].map(([, kind, text]) => {
    const n = text.trim().split(/\s+/).map(Number);
    return { kind, at: n.flatMap((x, i) => (i % 2 ? [] : [{ x, y: n[i + 1] }])) };
  });
  const points: Point[] = [];
  for (const { kind, at } of parts) {
    const from = points.at(-1);
    if (kind === 'M' || !from) {
      points.push(...at);
      continue;
    }
    const all = [from, ...at];
    for (let k = 1; k <= 40; k++) {
      // De Casteljau: a line, a quadratic and a cubic curve alike.
      let now: Point[] = all;
      const t = k / 40;
      while (now.length > 1) {
        now = now.slice(1).map((p, i) => ({
          x: now[i].x + (p.x - now[i].x) * t,
          y: now[i].y + (p.y - now[i].y) * t,
        }));
      }
      points.push(now[0]);
    }
  }
  return points;
}

const crosses = (a: Point, b: Point, c: Point, d: Point) => {
  const side = (p: Point, q: Point, r: Point) =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
};

describe('placeBoxes', () => {
  it('puts the first box in the middle, the lightest above it and the others around it', () => {
    const { points, width } = placeBoxes([box(1), box(3), box(5), box(2), box(0)], WIDE);
    expect(width).toBe(WIDE - BOX_GAP.x);
    expect(points[0].x).toBe(MIDDLE);
    expect(points[4]).toMatchObject({ x: MIDDLE });
    expect(points[4].y).toBeLessThan(points[0].y);
    expect(points[3]).toMatchObject({ x: MIDDLE });
    expect(points[3].y).toBeGreaterThan(points[0].y);
    expect(points[1].x + points[2].x).toBe(2 * STEP);
    // Left and right of it, at its own height.
    const centre = points[0].y + box(1).height / 2;
    expect(points[1].y + box(3).height / 2).toBe(centre);
    expect(points[2].y + box(5).height / 2).toBe(centre);
  });

  it('puts two boxes left and right of the first, and a single one on its right', () => {
    const two = placeBoxes([box(1), box(3), box(0)], WIDE);
    expect(two.points.map(({ x }) => x)).toEqual([MIDDLE, 0, 2 * STEP]);
    const one = placeBoxes([box(1), box(3)], WIDE);
    expect(one.points.map(({ x }) => x)).toEqual([0, STEP]);
  });

  it('puts all on its right with room for two columns, and all below it with less', () => {
    const boxes = [box(1), box(3), box(5), box(0)];
    const two = placeBoxes(boxes, 2 * STEP);
    expect(two.points.map(({ x }) => x)).toEqual([0, STEP, STEP, STEP]);
    const one = placeBoxes(boxes, BOX_WIDTH);
    expect(one.points.every(({ x }) => x === 0)).toBe(true);
    expect(one.points[0].y).toBe(0);
    expect(one.width).toBe(BOX_WIDTH);
  });

  it('keeps a box on its side when one is opened', () => {
    const boxes = [box(1), box(5), box(5), box(4), box(2), box(0)];
    const before = placeBoxes(boxes, WIDE).points.map(({ x }) => x);
    const opened = boxes.map((each, at) => (at === 4 ? { ...each, height: 2000 } : each));
    expect(placeBoxes(opened, WIDE).points.map(({ x }) => x)).toEqual(before);
  });

  it('stands a box next to the one it was merged into, the line straight between them', () => {
    const { points, paths } = placeBoxes([box(1), box(3), box(5), box(0), box(1, 2)], WIDE);
    expect(points[4]).toEqual({ x: points[2].x, y: points[2].y + box(5).height + BOX_GAP.y });
    const middle = points[2].x + BOX_WIDTH / 2;
    expect(along(paths[4]).every(({ x }) => x === middle)).toBe(true);
  });

  const MANY: Record<string, readonly Box[]> = {
    'nine branches': [2, 5, 4, 1, 5, 3, 1, 1, 1, 0].map((weight) => box(weight)),
    'branches merged into others': [
      box(2),
      box(5),
      box(3),
      box(4),
      box(5, 3),
      box(1, 3),
      box(2, 1),
      box(0),
      box(1, 7),
      box(1, 7),
      box(2),
    ],
    'one tall branch': [box(1), box(40), box(1), box(1), box(0)],
  };
  for (const [name, boxes] of Object.entries(MANY)) {
    for (const [columns, room] of [
      [3, WIDE],
      [2, 2 * STEP],
      [1, BOX_WIDTH],
    ]) {
      it(`lets no box or line cover another: ${name}, ${columns} column(s)`, () => {
        const { points, paths, width, height } = placeBoxes(boxes, room);
        points.forEach((a, i) => {
          expect(a.y).toBeGreaterThanOrEqual(0);
          expect(a.y + boxes[i].height).toBeLessThanOrEqual(height);
          expect(a.x + BOX_WIDTH).toBeLessThanOrEqual(width);
          points.slice(i + 1).forEach((b, offset) => {
            const tall = boxes[i + 1 + offset].height;
            const apart =
              a.x !== b.x ||
              a.y + boxes[i].height + BOX_GAP.y <= b.y ||
              b.y + tall + BOX_GAP.y <= a.y;
            expect(apart).toBe(true);
          });
        });
        const lines = paths.map(along);
        expect(paths.filter((path) => !path)).toHaveLength(1);
        lines.forEach((line, i) => {
          // Only its ends touch a box.
          for (const { x, y } of line.slice(1, -1)) {
            points.forEach((at, k) => {
              const inside =
                x > at.x + 1 &&
                x < at.x + BOX_WIDTH - 1 &&
                y > at.y + 1 &&
                y < at.y + boxes[k].height - 1;
              expect(inside, `line ${i} runs over box ${k}`).toBe(false);
            });
          }
          lines.slice(i + 1).forEach((other, offset) => {
            const met = line
              .slice(1)
              .some((p, k) => other.slice(1).some((q, m) => crosses(line[k], p, other[m], q)));
            expect(met, `line ${i} meets line ${i + 1 + offset}`).toBe(false);
          });
        });
      });
    }
  }

  it('draws one box alone without a line', () => {
    expect(placeBoxes([{ height: 100, weight: 1 }], 800)).toEqual({
      points: [{ x: 0, y: 0 }],
      paths: [''],
      width: BOX_WIDTH,
      height: 100,
    });
  });
});
