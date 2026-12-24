import { BOX_GAP, BOX_WIDTH, placeBoxes } from './box-layout';

const STEP = BOX_WIDTH + BOX_GAP.x;

describe('placeBoxes', () => {
  it('puts the first box on top and the others side by side below it', () => {
    const { points, width, height } = placeBoxes([100, 300, 200], 2000);
    expect(points).toEqual([
      { x: STEP / 2, y: 0 },
      { x: 0, y: 100 + BOX_GAP.y },
      { x: STEP, y: 100 + BOX_GAP.y },
    ]);
    expect([width, height]).toEqual([2 * STEP - BOX_GAP.x, 400 + BOX_GAP.y]);
  });

  it('puts a box that finds no room beside the others under the shortest of them', () => {
    const { points } = placeBoxes([100, 300, 200, 50], 2 * STEP);
    expect(points[3]).toEqual({ x: STEP, y: 300 + 2 * BOX_GAP.y });
  });

  it('never lets two boxes overlap, and keeps to the width given', () => {
    const heights = [90, 400, 120, 260, 80, 80, 500, 120];
    for (const room of [100, STEP, 3 * STEP]) {
      const { points, width } = placeBoxes(heights, room);
      expect(width).toBeLessThanOrEqual(Math.max(room, BOX_WIDTH));
      points.forEach((a, i) =>
        points.slice(i + 1).forEach((b, offset) => {
          const j = i + 1 + offset;
          const apart =
            Math.abs(a.x - b.x) >= BOX_WIDTH || a.y + heights[i] <= b.y || b.y + heights[j] <= a.y;
          expect(apart).toBe(true);
        }),
      );
    }
  });

  it('draws one box alone without a line', () => {
    expect(placeBoxes([100], 800)).toEqual({
      points: [{ x: 0, y: 0 }],
      paths: [''],
      width: BOX_WIDTH,
      height: 100,
    });
  });
});
