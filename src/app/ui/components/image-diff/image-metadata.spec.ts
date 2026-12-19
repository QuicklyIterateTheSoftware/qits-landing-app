import {
  byteSize,
  changed,
  colourTypeName,
  imageFormat,
  metadataRow,
  pngHeader,
  pixelSize,
} from './image-metadata';

/** The first 33 bytes of a PNG: signature, IHDR length and type, then the header's 13 bytes. */
function pngStart(width: number, height: number, bitDepth: number, colourType: number) {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0, 0, 0, 13], 8);
  bytes.set(
    [...'IHDR'].map((c) => c.charCodeAt(0)),
    12,
  );
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes[24] = bitDepth;
  bytes[25] = colourType;
  return bytes;
}

describe('pngHeader', () => {
  it('reads the pixel size, bit depth and colour type from the IHDR header', () => {
    expect(pngHeader(pngStart(1440, 900, 8, 6))).toEqual({
      width: 1440,
      height: 900,
      bitDepth: 8,
      colourType: 6,
    });
  });

  it('reads nothing from what is not a PNG, or one cut short', () => {
    expect(pngHeader(new Uint8Array([0xff, 0xd8, 0xff, ...new Array(30).fill(0)]))).toBeNull();
    expect(pngHeader(pngStart(1, 1, 8, 2).slice(0, 25))).toBeNull();
    const noIhdr = pngStart(1, 1, 8, 2);
    noIhdr.set(
      [...'IDAT'].map((c) => c.charCodeAt(0)),
      12,
    );
    expect(pngHeader(noIhdr)).toBeNull();
  });

  it('names each colour type', () => {
    expect([0, 2, 3, 4, 6, 9].map(colourTypeName)).toEqual([
      'Greyscale',
      'Truecolour (RGB)',
      'Indexed colour',
      'Greyscale with alpha',
      'Truecolour with alpha (RGBA)',
      'Unknown (9)',
    ]);
  });
});

describe('imageFormat', () => {
  it('names the format from the blob’s type', () => {
    expect(imageFormat('image/png', new Uint8Array())).toBe('PNG');
    expect(imageFormat('image/jpeg', new Uint8Array())).toBe('JPEG');
    expect(imageFormat('image/webp', new Uint8Array())).toBe('WebP');
    expect(imageFormat('image/avif', new Uint8Array())).toBe('AVIF');
  });

  it('falls back to the first bytes when the type names no image', () => {
    expect(imageFormat('application/octet-stream', pngStart(1, 1, 8, 6))).toBe('PNG');
    expect(imageFormat('', new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('JPEG');
    expect(imageFormat('', new TextEncoder().encode('GIF89a'))).toBe('GIF');
    expect(imageFormat('', new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('WebP');
    expect(imageFormat('', new TextEncoder().encode('hello'))).toBeNull();
  });
});

describe('sizes', () => {
  it('writes pixel and byte sizes for people', () => {
    expect(pixelSize(1440, 900)).toBe('1440 × 900 px');
    expect(byteSize(512)).toBe('512 B');
    expect(byteSize(86_118)).toBe('84.1 KiB');
    expect(byteSize(2_411_725)).toBe('2.3 MiB');
  });

  it('writes a value as a diff, once when it did not change', () => {
    expect(changed('a', 'b')).toBe('a → b');
    expect(changed('a', 'a')).toBe('a');
    expect(changed(null, 'b')).toBe('b');
    expect(changed('a', null)).toBe('a');
    expect(changed(null, null)).toBeNull();
  });

  it('writes the metadata row as before → after, unchanged values once', () => {
    const before = { pixels: '1440 × 900 px', bytes: '84.1 KiB' };
    expect(metadataRow(before, { pixels: '1440 × 924 px', bytes: '85.3 KiB' })).toBe(
      '1440 × 900 px → 1440 × 924 px · 84.1 KiB → 85.3 KiB',
    );
    expect(metadataRow(before, { pixels: '1440 × 900 px', bytes: '85.3 KiB' })).toBe(
      '1440 × 900 px · 84.1 KiB → 85.3 KiB',
    );
    // A one-sided change: that side's values, no arrow; a size not measured yet is left out.
    expect(metadataRow(null, { pixels: null, bytes: '85.3 KiB' })).toBe('85.3 KiB');
    expect(metadataRow(null, null)).toBe('');
  });
});
