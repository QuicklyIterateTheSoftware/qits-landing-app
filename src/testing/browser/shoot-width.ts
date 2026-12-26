/**
 * One width of a page's picture, for the pages whose pictures are large (qits-5351, qits-5392).
 *
 * `toMatchScreenshot` in a page spec takes every width in both colour schemes: six pictures in one
 * test. Of a page thousands of pixels high these take most of the 5 s a test has, and on a busy
 * machine more. Give each width a test of its own: `it.each(WIDTHS)('… (%s)', async (width) => …)`.
 */
import { page } from 'vitest/browser';
import type { ScreenshotKind } from '@qits/angular/testing/browser';

/** The widths a page is shot in. */
export const WIDTHS = ['PHONE', 'TABLET', 'DESKTOP'] as const;

export type Width = (typeof WIDTHS)[number];

/** Takes the picture `name` of `frame` in one width, under the same name as with all widths. */
export async function shootWidth(
  frame: HTMLElement,
  name: string,
  width: Width,
  kind: ScreenshotKind = 'DATA',
): Promise<void> {
  await expect.element(page.elementLocator(frame)).toMatchScreenshot(name, {
    kind,
    viewports: [width],
    reason: 'each width of this long page is a test of its own',
  });
}
