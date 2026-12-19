/**
 * Pure facts about one side of a changed image (qits-3407): its sizes written for people, its
 * format, and for a PNG what its IHDR header says. No dependency: the header is 33 bytes read here.
 */

/** The PNG signature, the first eight bytes of every PNG. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The bytes a PNG's IHDR header needs: the signature, the chunk's length and type, and its 13. */
export const PNG_HEADER_BYTES = 33;

/** What a PNG's IHDR header says about its pixels. */
export interface PngHeader {
  readonly width: number;
  readonly height: number;
  /** Bits per sample (or per palette index): 1, 2, 4, 8 or 16. */
  readonly bitDepth: number;
  /** The colour type byte: 0, 2, 3, 4 or 6. */
  readonly colourType: number;
}

const COLOUR_TYPES: Readonly<Record<number, string>> = {
  0: 'Greyscale',
  2: 'Truecolour (RGB)',
  3: 'Indexed colour',
  4: 'Greyscale with alpha',
  6: 'Truecolour with alpha (RGBA)',
};

const startsWith = (bytes: Uint8Array, prefix: readonly number[], at = 0) =>
  bytes.length >= at + prefix.length && prefix.every((byte, i) => bytes[at + i] === byte);

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

/**
 * The IHDR header of the PNG whose first bytes are `bytes` (at least {@link PNG_HEADER_BYTES}):
 * width and height (bytes 16–23), bit depth (byte 24) and colour type (byte 25). Null for anything
 * that is not a PNG, or one cut short.
 */
export function pngHeader(bytes: Uint8Array): PngHeader | null {
  if (bytes.length < PNG_HEADER_BYTES || !startsWith(bytes, PNG_SIGNATURE)) return null;
  if (!startsWith(bytes, ascii('IHDR'), 12)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    width: view.getUint32(16),
    height: view.getUint32(20),
    bitDepth: bytes[24],
    colourType: bytes[25],
  };
}

/** A colour type byte as words: `Truecolour with alpha (RGBA)`; an unknown one by its number. */
export function colourTypeName(colourType: number): string {
  return COLOUR_TYPES[colourType] ?? `Unknown (${colourType})`;
}

const FORMATS: Readonly<Record<string, string>> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/gif': 'GIF',
  'image/webp': 'WebP',
};

/** The format the first bytes say, for when the blob's type names none. */
function sniffed(bytes: Uint8Array): string | null {
  if (startsWith(bytes, PNG_SIGNATURE)) return 'PNG';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'JPEG';
  if (startsWith(bytes, ascii('GIF8'))) return 'GIF';
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'WebP';
  return null;
}

/**
 * The image's format: from the blob's media type (`image/png` is `PNG`), else from its first bytes
 * (a store answering `application/octet-stream`); null when neither says.
 */
export function imageFormat(type: string, bytes: Uint8Array): string | null {
  const media = type.split(';')[0].trim().toLowerCase();
  if (FORMATS[media]) return FORMATS[media];
  const sniff = sniffed(bytes);
  if (sniff) return sniff;
  return media.startsWith('image/') ? media.slice('image/'.length).toUpperCase() : null;
}

/** A pixel size: `1440 × 900 px`. */
export function pixelSize(width: number, height: number): string {
  return `${width} × ${height} px`;
}

/** A byte size, binary: `512 B`, `84.1 KiB`, `2.3 MiB`. */
export function byteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

/**
 * One value as a diff: `a → b`, or `a` once when it did not change; the one side known when the
 * other is not; null when neither is.
 */
export function changed(before: string | null, after: string | null): string | null {
  if (before === null) return after;
  if (after === null || before === after) return before;
  return `${before} → ${after}`;
}

/** What is known of one side for the metadata row: its pixel size and byte size, each once known. */
export interface SideSizes {
  readonly pixels: string | null;
  readonly bytes: string | null;
}

/**
 * The metadata row: `1440 × 900 px → 1440 × 924 px · 84.1 KiB → 85.3 KiB`, a value that did not
 * change written once. A one-sided change passes null for the side it has not: no arrow.
 */
export function metadataRow(before: SideSizes | null, after: SideSizes | null): string {
  return [
    changed(before?.pixels ?? null, after?.pixels ?? null),
    changed(before?.bytes ?? null, after?.bytes ?? null),
  ]
    .filter((part) => part !== null)
    .join(' · ');
}
