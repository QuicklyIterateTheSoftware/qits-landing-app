import { CARD, ROOM, lineBetween, placeNodes } from './node-graph-layout';

describe('placeNodes', () => {
  it('places nothing for no node', () => {
    expect(placeNodes(0)).toEqual({ places: [], width: 0, height: 0 });
  });

  it('places two side by side', () => {
    const { places, width, height } = placeNodes(2);
    expect(places[0]).toEqual({ x: 0, y: 0 });
    expect(places[1].y).toBe(0);
    expect([width, height]).toEqual([places[1].x + CARD.width, ROOM]);
  });

  it.each([3, 4, 5, 8, 12, 20])('keeps %i cards apart and inside the drawing', (count) => {
    const { places, width, height } = placeNodes(count);
    expect(places).toHaveLength(count);
    for (const [index, a] of places.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.y).toBeGreaterThanOrEqual(0);
      expect(a.x + CARD.width).toBeLessThanOrEqual(width + 1);
      expect(a.y + ROOM).toBeLessThanOrEqual(height + 1);
      for (const b of places.slice(index + 1)) {
        const apart = Math.abs(a.x - b.x) >= CARD.width || Math.abs(a.y - b.y) >= ROOM;
        expect(apart, `${index}`).toBe(true);
      }
    }
  });
});

describe('lineBetween', () => {
  it.each(
    [3, 4, 5, 6].flatMap((count) => [CARD.height, ROOM].map((height) => [count, height] as const)),
  )('leaves room for the word on every line between %i cards of %i px', (count, height) => {
    const boxes = placeNodes(count).places.map((place) => ({
      ...place,
      width: CARD.width,
      height,
    }));
    for (const [index, a] of boxes.entries()) {
      const b = boxes[(index + 1) % count];
      const { middle } = lineBetween(a, b);
      for (const box of [a, b]) {
        const beside = Math.max(box.x - middle.x, middle.x - box.x - box.width);
        const beyond = Math.max(box.y - middle.y, middle.y - box.y - box.height);
        expect(beside >= 36 || beyond >= 12, `${index}: ${beside}, ${beyond}`).toBe(true);
      }
    }
  });

  it('runs from border to border, with its arrow at the end', () => {
    const box = { width: 100, height: 40 };
    const line = lineBetween({ x: 0, y: 0, ...box }, { x: 300, y: 0, ...box });
    expect(line.path).toBe('M102.0,20.0L298.0,20.0');
    expect(line.arrow).toMatch(/^M298\.0,20\.0L/);
    expect(line.middle).toEqual({ x: 200, y: 20 });
  });
});
