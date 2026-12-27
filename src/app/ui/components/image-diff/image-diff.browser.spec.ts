import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { ImageDiff, type ImageDiffIds, type ImageDiffSide } from './image-diff';

/** One filled rectangle: where, how large, and its colour. */
type Patch = readonly [x: number, y: number, width: number, height: number, colour: string];

/**
 * A `width` x `height` PNG of one colour with `patches` drawn over it, drawn here so every run has
 * the same bytes.
 */
async function png(
  width: number,
  height: number,
  colour: string,
  ...patches: Patch[]
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = colour;
  context.fillRect(0, 0, width, height);
  for (const [x, y, w, h, fill] of patches) {
    context.fillStyle = fill;
    context.fillRect(x, y, w, h);
  }
  // Not `toBlob`: Chromium encodes that when the page is idle, and gives up waiting after a second.
  return (await fetch(canvas.toDataURL('image/png'))).blob();
}

const side = (blob: Blob): ImageDiffSide => ({ status: 'loaded', blob });

/**
 * The same pixels in other bytes: a byte after the PNG's end, which every decoder ignores, as a
 * re-encoding that changed nothing visible.
 */
const reencoded = (blob: Blob) => new Blob([blob, new Uint8Array([0])], { type: 'image/png' });

/**
 * Screenshots of a changed image: modified (side by side, the wider one fitted to its column),
 * added (after only), and a modified one whose sides failed and is still coming.
 */
@Component({
  imports: [ImageDiff],
  host: { class: 'flex w-[44rem] flex-col gap-4 p-4' },
  template: `
    <ui-image-diff changeType="MODIFIED" [before]="small()" [after]="wide()" />
    <ui-image-diff changeType="ADDED" [after]="small()" />
    <ui-image-diff
      changeType="RENAMED"
      [before]="{ status: 'error', message: 'The image is too large to show (17 MiB).' }"
      [after]="{ status: 'loading' }"
    />
  `,
})
class Variants {
  readonly small = signal<ImageDiffSide>({ status: 'loading' });
  readonly wide = signal<ImageDiffSide>({ status: 'loading' });
}

/** One modified image, its tabs driven by the spec. */
@Component({
  imports: [ImageDiff],
  host: { class: 'block w-[44rem] p-4' },
  template: `
    <ui-image-diff changeType="MODIFIED" [before]="before()" [after]="after()" [ids]="ids()" />
  `,
})
class Modified {
  readonly before = signal<ImageDiffSide>({ status: 'loading' });
  readonly after = signal<ImageDiffSide>({ status: 'loading' });
  readonly ids = signal<ImageDiffIds | undefined>(undefined);
}

describe('ImageDiff (screenshots)', () => {
  it('draws added, modified, failed and loading sides', async () => {
    const [small, wide] = [await png(120, 80, '#2563eb'), await png(800, 200, '#16a34a')];
    const fixture = TestBed.createComponent(Variants);
    fixture.componentInstance.small.set(side(small));
    fixture.componentInstance.wide.set(side(wide));
    // Each image's pixel size is written into the row above it from its load event, after the
    // first render; the locator is made after that, as it is found by the view's text.
    fixture.autoDetectChanges();
    const element = fixture.nativeElement as HTMLElement;
    await expect.poll(() => element.textContent).toContain('120 × 80 px → 800 × 200 px');
    await expect.poll(() => element.textContent?.split('120 × 80 px').length).toBe(3);
    const view = page.elementLocator(element);
    await expect.element(view).toMatchScreenshot('variants', { kind: 'DATA' });
  });

  /** A blue 120 x 80 image, and the same with a red 6 x 4 square at 100, 10. */
  const base = () => png(120, 80, '#2563eb');
  const touched = () => png(120, 80, '#2563eb', [100, 10, 6, 4, '#dc2626']);

  async function modified(before: Blob, after: Blob, ids?: ImageDiffIds) {
    const fixture = TestBed.createComponent(Modified);
    fixture.componentInstance.before.set(side(before));
    fixture.componentInstance.after.set(side(after));
    fixture.componentInstance.ids.set(ids);
    fixture.autoDetectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const tab = (id: string) => element.querySelector<HTMLButtonElement>(`[data-tab="${id}"]`)!;
    // The tabs open once both sides have loaded and been measured.
    await expect.poll(() => tab('overlay')?.disabled).toBe(false);
    const open = async (id: string) => {
      await userEvent.click(tab(id));
      await expect.poll(() => tab(id).getAttribute('aria-selected')).toBe('true');
    };
    const text = (selector: string) => element.querySelector(selector)?.textContent?.trim();
    return { fixture, element, tab, open, text };
  }

  it('opens on side by side, with one row of sizes above it', async () => {
    const { element, tab, text } = await modified(await base(), await touched());
    expect(tab('side').getAttribute('aria-selected')).toBe('true');
    expect(text('[data-image-metadata]')).toMatch(
      /^120 × 80 px · \d+ B → \d+ B$|^120 × 80 px · \d+ B$/,
    );
    await expect.element(page.elementLocator(element)).toMatchScreenshot('side-by-side', {
      kind: 'DATA',
    });
  });

  it('paints the differing pixels of a small change, with their count and bounding box', async () => {
    const { element, open, text } = await modified(await base(), await touched());
    await open('delta');
    await expect
      .poll(() => text('[data-delta-summary]'))
      .toBe('24 pixels differ (0.25 %), within 6 × 4 px at 100, 10');
    expect(element.querySelector('[data-delta-mask]')).not.toBeNull();
    await expect.element(page.elementLocator(element)).toMatchScreenshot('delta', {
      kind: 'DATA',
    });
  });

  it('paints the strip a grown image added, and says the sizes differ', async () => {
    const { element, open, text } = await modified(await base(), await png(120, 92, '#2563eb'));
    await open('delta');
    await expect
      .poll(() => text('[data-delta-summary]'))
      .toBe('1 440 pixels differ (13.04 %), within 120 × 12 px at 0, 80');
    expect(text('[data-size-note]')).toBe('The images differ in size: 120 × 80 → 120 × 92 px');
    await expect.element(page.elementLocator(element)).toMatchScreenshot('delta-grown', {
      kind: 'DATA',
    });
  });

  it('says no pixels differ when only the bytes changed', async () => {
    const before = await base();
    const { element, open, text } = await modified(before, reencoded(before));
    await open('delta');
    await expect.poll(() => text('[data-delta-summary]')).toBe('No pixels differ');
    expect(element.querySelector('[data-delta-mask]')).toBeNull();
    await expect.element(page.elementLocator(element)).toMatchScreenshot('delta-none', {
      kind: 'DATA',
    });
  });

  it('moves the overlay divider by keyboard and by pointer', async () => {
    const { element, open } = await modified(await base(), await touched());
    await open('overlay');
    const slider = element.querySelector<HTMLElement>('[role="slider"]')!;
    const now = () => slider.getAttribute('aria-valuenow');
    expect(now()).toBe('50');

    slider.focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect.poll(now).toBe('51');
    await userEvent.keyboard('{Shift>}{ArrowLeft}{/Shift}');
    await expect.poll(now).toBe('41');
    await userEvent.keyboard('{End}');
    await expect.poll(now).toBe('100');
    await userEvent.keyboard('{Home}');
    await expect.poll(now).toBe('0');

    // A touch drag: pressed at a quarter of the width, dragged to 70 %.
    const box = element.querySelector<HTMLElement>('[data-overlay]')!;
    const rect = box.getBoundingClientRect();
    const at = (share: number) => rect.left + rect.width * share;
    const pointer = (type: string, share: number) =>
      box.dispatchEvent(
        new PointerEvent(type, {
          clientX: at(share),
          clientY: rect.top + rect.height / 2,
          pointerId: 3,
          pointerType: 'touch',
          isPrimary: true,
          bubbles: true,
        }),
      );
    pointer('pointerdown', 0.25);
    await expect.poll(now).toBe('25');
    pointer('pointermove', 0.7);
    await expect.poll(now).toBe('70');
    pointer('pointerup', 0.7);
    pointer('pointermove', 0.1);
    await expect.poll(now).toBe('70');

    // A mouse drag, back to 30 %.
    await userEvent.click(box, { position: { x: rect.width * 0.3, y: rect.height / 2 } });
    await expect.poll(now).toBe('30');
    await expect.element(page.elementLocator(element)).toMatchScreenshot('overlay', {
      kind: 'DATA',
    });
  });

  it('tables both sides’ facts, marking what differs', async () => {
    const { element, open } = await modified(await base(), await png(120, 92, '#2563eb'), {
      before: '3f1c0a9e5b7d2c4f6a8e0b1d3c5f7a9e2b4d6f80',
      after: '8d2e4f6a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d9e',
    });
    await open('metadata');
    await expect
      .poll(() => element.querySelector('[data-panel="metadata"]')?.textContent)
      .toContain('Truecolour');
    await expect.element(page.elementLocator(element)).toMatchScreenshot('metadata', {
      kind: 'DATA',
    });
  });

  it('compares the next image the same way, once it has loaded', async () => {
    const { fixture, element, tab, open } = await modified(await base(), await touched());
    await open('overlay');
    const drawn = () => element.querySelector<HTMLImageElement>('[data-overlay-after] img')?.src;
    const first = drawn();
    fixture.componentInstance.after.set(side(await png(120, 80, '#16a34a')));
    await expect.poll(() => drawn() ?? first).not.toBe(first);
    expect(tab('overlay').getAttribute('aria-selected')).toBe('true');
  });
});

/** A frozen page of 390 px: a heading, and `rows` lines below it. */
function frozen(title: string, rows: number): ImageDiffSide {
  const source =
    `<!doctype html><html data-theme="light"><head><style>:root { --bar: #1e293b }` +
    `body { margin: 0; min-height: 100vh; font: 16px sans-serif } h1 { margin: 0; color: #fff;` +
    `background: var(--bar) } p { height: 40px; margin: 8px; background: #94a3b8 }</style></head>` +
    `<body><h1>${title} &amp; more<br></h1><a href="/elsewhere">Link</a>` +
    `${'<p></p>'.repeat(rows)}</body></html>`;
  return {
    status: 'loaded',
    blob: new Blob([source], { type: 'text/html' }),
    page: { html: source, source, width: 390, height: 300 },
  };
}

@Component({
  imports: [ImageDiff],
  host: { class: 'block w-[44rem] p-4' },
  template: `<ui-image-diff changeType="MODIFIED" [before]="before" [after]="after()" />`,
})
class Pages {
  readonly before = frozen('Work', 3);
  readonly after = signal(frozen('Work', 3));
}

describe('ImageDiff of frozen pages (screenshots, qits-5501)', () => {
  async function shown(after: ImageDiffSide) {
    const fixture = TestBed.createComponent(Pages);
    fixture.componentInstance.after.set(after);
    fixture.autoDetectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const view = page.elementLocator(element);
    await expect.element(view.getByRole('tab', { name: 'Delta' })).toBeEnabled();
    return { element, view };
  }

  it('draws both pages as tall as they are, and nothing in them can be used', async () => {
    const { element, view } = await shown(frozen('Work', 8));
    await expect.element(view).toMatchTextContent('390 × 300 px → 390 × ');
    const frames = [...element.querySelectorAll('iframe')];
    expect(frames).toHaveLength(2);
    for (const frame of frames) {
      expect(frame.getAttribute('sandbox')).toBe('allow-same-origin');
      expect(frame.inert).toBe(true);
    }
    expect(frames[1].clientHeight).toBeGreaterThan(400);
    await expect.element(view).toMatchScreenshot('pages', { kind: 'DATA' });
  });

  it('finds no pixel different between two drawings of one page', async () => {
    const { view } = await shown(frozen('Work', 3));
    await view.getByRole('tab', { name: 'Delta' }).click();
    await expect.element(view.getByRole('status')).toMatchTextContent('No pixels differ');
    await view.getByRole('tab', { name: 'HTML' }).click();
    await expect.element(view).toMatchTextContent('The HTML does not differ.');
  });

  it.each([
    ['Delta', '[data-delta-mask]', 'pixels differ'],
    ['Overlay', '[data-overlay-after] iframe', 'Before'],
    ['Metadata', '[data-panel="metadata"]', 'HTML'],
    ['HTML', 'ui-diff-viewer li', '+<h1>Tasks &amp; more<br>'],
  ])('compares two pages: %s', async (tab, drawn, said) => {
    const { element, view } = await shown(frozen('Tasks', 4));
    await view.getByRole('tab', { name: tab }).click();
    const panel = view.getByRole('tabpanel', { name: tab });
    await expect.element(panel).toMatchTextContent(said);
    await expect.poll(() => element.querySelector(drawn)).not.toBeNull();
    await expect.element(view).toMatchScreenshot(`pages-${tab.toLowerCase()}`, { kind: 'DATA' });
  });
});
