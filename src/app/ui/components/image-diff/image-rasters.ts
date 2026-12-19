import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import type { ImageDelta, Raster } from './image-delta';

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
    const blob = await new Promise<Blob | null>((resolve) => context.canvas.toBlob(resolve));
    if (!blob) throw new Error('The delta could not be drawn.');
    return URL.createObjectURL(blob);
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
