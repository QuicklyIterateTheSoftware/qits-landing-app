import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import type { ImageDelta, Raster } from './image-delta';

const SVG = 'http://www.w3.org/2000/svg';

/**
 * The canvas half of `ui-image-diff`'s Delta tab (qits-3407), in the browser only: decoding a side's
 * bytes into RGBA pixels, and drawing the differing pixels as a mask image. A spec without a canvas
 * (jsdom) provides its own.
 *
 * Both sides arrive as `Blob`s, so they are drawn from local bytes: the canvas is never tainted and
 * no CORS is involved.
 */
@Injectable({ providedIn: 'root' })
export class ImageRasters {
  private readonly document = inject(DOCUMENT);

  /** The image's pixels, exactly as stored: no colour space conversion, alpha not premultiplied. */
  async decode(blob: Blob): Promise<Raster> {
    const bitmap = await createImageBitmap(blob, {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
    try {
      const context = this.canvas(bitmap.width, bitmap.height);
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, bitmap.width, bitmap.height);
    } finally {
      bitmap.close();
    }
  }

  /**
   * The pixels of a whole HTML document, laid out in a window of `width` x `height` (qits-5501): the
   * document goes into an SVG image, which loads and runs nothing, and so must hold what it needs.
   * Its `:root` there is the SVG's own element, which takes the document's attributes (its theme).
   */
  async draw(html: string, width: number, height: number): Promise<Raster> {
    const root = new DOMParser().parseFromString(html, 'text/html').documentElement;
    const svg = this.document.implementation.createDocument(SVG, 'svg').documentElement;
    for (const { name, value } of root.attributes) svg.setAttribute(name, value);
    svg.setAttribute('width', `${width}`);
    svg.setAttribute('height', `${height}`);
    const holder = svg.appendChild(svg.ownerDocument.createElementNS(SVG, 'foreignObject'));
    holder.setAttribute('width', '100%');
    holder.setAttribute('height', '100%');
    holder.appendChild(svg.ownerDocument.importNode(root, true));
    const image = this.document.createElement('img');
    // A `data:` URL, not an object URL: Chromium taints the canvas for a `foreignObject` from a blob.
    image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await image.decode();
    const context = this.canvas(width, height);
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, width, height);
  }

  /**
   * The delta's differing pixels as a PNG the size of its canvas, opaque where a pixel differs and
   * transparent elsewhere, behind an object URL the caller revokes. It is drawn as a CSS mask over a
   * themed colour, so the highlight follows the colour scheme without being drawn again.
   */
  async maskUrl(delta: ImageDelta): Promise<string> {
    const context = this.canvas(delta.width, delta.height);
    const image = context.createImageData(delta.width, delta.height);
    for (let i = 0; i < delta.mask.length; i++) {
      if (delta.mask[i]) image.data[i * 4 + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    // Encoded at once with `toDataURL`, not `toBlob`: Chromium encodes a `toBlob` of a
    // `willReadFrequently` canvas in idle time, which a busy page may not give it for seconds.
    const [, base64] = context.canvas.toDataURL('image/png').split(',');
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    return URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
  }

  private canvas(width: number, height: number): CanvasRenderingContext2D {
    const canvas = this.document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('No canvas to compare the images on.');
    return context;
  }
}
