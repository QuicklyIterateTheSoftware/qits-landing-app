/**
 * The exact per-pixel comparison of two images (qits-3407), without a canvas: two RGBA rasters in,
 * which pixels differ out. `ui-image-diff`'s Delta tab decodes both sides and hands them here.
 */

/** A decoded image: `width` × `height` pixels, four bytes (R, G, B, A) each, row by row. */
export interface Raster {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray | Uint8Array;
}

/** The smallest rectangle holding every differing pixel, in pixels from the top left. */
export interface DeltaBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** What differs between two rasters, laid on a canvas of the larger width and height. */
export interface ImageDelta {
  /** The canvas: the larger of the two widths, and of the two heights. */
  readonly width: number;
  readonly height: number;
  /** The differing pixels. */
  readonly count: number;
  /** Every pixel of the canvas. */
  readonly total: number;
  /** Where the differing pixels lie; null when none differ. */
  readonly box: DeltaBox | null;
  /** One byte per canvas pixel, row by row: 1 where the pixel differs, 0 where it does not. */
  readonly mask: Uint8Array;
}

/**
 * Compares `before` and `after` pixel by pixel, exactly (every RGBA byte). Both are anchored at the
 * top left of a canvas of the larger width and height; a pixel only one of them covers differs.
 */
export function imageDelta(before: Raster, after: Raster): ImageDelta {
  const width = Math.max(before.width, after.width);
  const height = Math.max(before.height, after.height);
  const mask = new Uint8Array(width * height);
  let count = 0;
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    const inBefore = y < before.height;
    const inAfter = y < after.height;
    for (let x = 0; x < width; x++) {
      const coveredBefore = inBefore && x < before.width;
      const coveredAfter = inAfter && x < after.width;
      let differs: boolean;
      if (coveredBefore && coveredAfter) {
        const b = (y * before.width + x) * 4;
        const a = (y * after.width + x) * 4;
        differs =
          before.data[b] !== after.data[a] ||
          before.data[b + 1] !== after.data[a + 1] ||
          before.data[b + 2] !== after.data[a + 2] ||
          before.data[b + 3] !== after.data[a + 3];
      } else {
        differs = coveredBefore || coveredAfter;
      }
      if (!differs) continue;
      mask[y * width + x] = 1;
      count++;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  const box = count ? { x: left, y: top, width: right - left + 1, height: bottom - top + 1 } : null;
  return { width, height, count, total: width * height, box, mask };
}

/** A narrow no-break space: groups digits (`1 464`) and never breaks a number across lines. */
const GROUP = '\u202f';

/** `1464` as `1 464`. */
export function groupDigits(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, GROUP);
}

/** The share of the canvas that differs, `0.11 %`; never `0.00 %` while a pixel differs. */
function share(count: number, total: number): string {
  const percent = (count / total) * 100;
  if (count === total) return '100 %';
  if (percent < 0.01) return '< 0.01 %';
  return `${percent.toFixed(2)} %`;
}

/**
 * The delta as a sentence: `1 464 pixels differ (0.11 %), within 122 × 12 px at 1318, 4`, or
 * `No pixels differ` when the bytes changed but the pixels did not.
 */
export function deltaSummary(delta: Pick<ImageDelta, 'count' | 'total' | 'box'>): string {
  if (!delta.count || !delta.box) return 'No pixels differ';
  const { x, y, width, height } = delta.box;
  const pixels = delta.count === 1 ? 'pixel differs' : 'pixels differ';
  return (
    `${groupDigits(delta.count)} ${pixels} (${share(delta.count, delta.total)}), ` +
    `within ${width} × ${height} px at ${x}, ${y}`
  );
}
