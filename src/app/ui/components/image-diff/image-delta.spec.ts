import { deltaSummary, groupDigits, imageDelta, type Raster } from './image-delta';

/** A `width` x `height` raster of one RGBA colour. */
function raster(width: number, height: number, rgba = [10, 20, 30, 255]): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width, height, data };
}

/** `source` with the pixel at `x`, `y` set to `rgba`. */
function paint(source: Raster, x: number, y: number, rgba: number[]): Raster {
  const data = new Uint8ClampedArray(source.data);
  data.set(rgba, (y * source.width + x) * 4);
  return { ...source, data };
}

/** The mask's set pixels as `x,y`. */
const marked = (mask: Uint8Array, width: number) =>
  [...mask].flatMap((on, i) => (on ? [`${i % width},${Math.floor(i / width)}`] : []));

describe('imageDelta', () => {
  it('finds no differing pixel between identical rasters', () => {
    const delta = imageDelta(raster(4, 3), raster(4, 3));
    expect(delta).toMatchObject({ width: 4, height: 3, count: 0, total: 12, box: null });
    expect(marked(delta.mask, 4)).toEqual([]);
  });

  it('counts each pixel whose R, G, B or A byte differs, exactly', () => {
    const before = raster(5, 4);
    let after = paint(before, 1, 1, [11, 20, 30, 255]);
    after = paint(after, 3, 2, [10, 20, 30, 254]);
    const delta = imageDelta(before, after);
    expect(delta.count).toBe(2);
    expect(marked(delta.mask, 5)).toEqual(['1,1', '3,2']);
    expect(delta.box).toEqual({ x: 1, y: 1, width: 3, height: 2 });
  });

  it('anchors different sizes at the top left, a pixel only one covers differing', () => {
    // The phone shots that grew 24 px: the same width, a strip added at the bottom.
    const delta = imageDelta(raster(3, 2), raster(3, 3));
    expect(delta).toMatchObject({ width: 3, height: 3, count: 3, total: 9 });
    expect(delta.box).toEqual({ x: 0, y: 2, width: 3, height: 1 });
  });

  it('counts both strips when each image is larger in one direction', () => {
    const delta = imageDelta(raster(3, 1), raster(1, 3));
    // A 3 x 3 canvas: only 0,0 is covered by both, and the four corners away from it by neither.
    expect(delta).toMatchObject({ width: 3, height: 3, count: 4, total: 9 });
    expect(marked(delta.mask, 3)).toEqual(['1,0', '2,0', '0,1', '0,2']);
    expect(delta.box).toEqual({ x: 0, y: 0, width: 3, height: 3 });
  });
});

describe('deltaSummary', () => {
  it('states the count, the share and the bounding box', () => {
    expect(
      deltaSummary({
        count: 1464,
        total: 1440 * 900,
        box: { x: 1318, y: 4, width: 122, height: 12 },
      }),
    ).toBe('1\u202f464 pixels differ (0.11 %), within 122 × 12 px at 1318, 4');
  });

  it('says no pixels differ when the bytes changed but the pixels did not', () => {
    expect(deltaSummary({ count: 0, total: 100, box: null })).toBe('No pixels differ');
  });

  it('never rounds a difference down to nothing, and says one pixel in the singular', () => {
    expect(
      deltaSummary({ count: 1, total: 1_000_000, box: { x: 2, y: 3, width: 1, height: 1 } }),
    ).toBe('1 pixel differs (< 0.01 %), within 1 × 1 px at 2, 3');
    expect(deltaSummary({ count: 4, total: 4, box: { x: 0, y: 0, width: 2, height: 2 } })).toBe(
      '4 pixels differ (100 %), within 2 × 2 px at 0, 0',
    );
  });

  it('groups digits by three', () => {
    expect(groupDigits(7)).toBe('7');
    expect(groupDigits(1234567)).toBe('1\u202f234\u202f567');
  });
});
