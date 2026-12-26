import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ImageDiff, type ImageDiffIds, type ImageDiffSide } from './image-diff';
import type { Raster } from './image-delta';
import { ImageRasters } from './image-rasters';

const blob = (name: string) => new Blob([name], { type: 'image/png' });
const loaded = (name: string): ImageDiffSide => ({ status: 'loaded', blob: blob(name) });

@Component({
  imports: [ImageDiff],
  template: `<ui-image-diff
    [changeType]="changeType()"
    [before]="before()"
    [after]="after()"
    [ids]="ids()"
  />`,
})
class Host {
  readonly changeType = signal<string | undefined>('MODIFIED');
  readonly before = signal<ImageDiffSide>(loaded('old'));
  readonly after = signal<ImageDiffSide>(loaded('new'));
  readonly ids = signal<ImageDiffIds | undefined>(undefined);
}

/** The row above the images. */
const row = (element: HTMLElement) =>
  element.querySelector('[data-image-metadata]')?.textContent?.trim();

/** Gives the side-by-side images their pixel sizes, as their load events do in a browser. */
function measure(
  fixture: { detectChanges(): void },
  element: HTMLElement,
  ...sizes: (readonly [number, number])[]
) {
  const images = [...element.querySelectorAll<HTMLImageElement>('[data-panel="side"] img')];
  sizes.forEach(([width, height], i) => {
    Object.defineProperty(images[i], 'naturalWidth', { value: width });
    Object.defineProperty(images[i], 'naturalHeight', { value: height });
    images[i].dispatchEvent(new Event('load'));
  });
  fixture.detectChanges();
}

/** A `width` x `height` raster of one RGBA colour. */
function raster(width: number, height: number, rgba = [10, 20, 30, 255]): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width, height, data };
}

/** jsdom has no canvas: each blob decodes to the raster handed for it, and the mask is a URL. */
class FakeRasters {
  readonly rasters = new Map<Blob, Raster>();
  readonly decoded: Blob[] = [];
  masks = 0;
  async decode(blob: Blob): Promise<Raster> {
    this.decoded.push(blob);
    const found = this.rasters.get(blob);
    if (!found) throw new Error('not drawable');
    return found;
  }
  async maskUrl(): Promise<string> {
    return `blob:mask-${++this.masks}`;
  }
}

describe('ImageDiff', () => {
  // jsdom has no object URLs: each blob gets a numbered one, and revoking is recorded.
  const created: Blob[] = [];
  const revoked: string[] = [];
  const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };

  let rasters: FakeRasters;

  beforeEach(() => {
    rasters = new FakeRasters();
    TestBed.configureTestingModule({ providers: [{ provide: ImageRasters, useValue: rasters }] });
    created.length = 0;
    revoked.length = 0;
    URL.createObjectURL = (made: Blob | MediaSource) => `blob:${created.push(made as Blob)}`;
    URL.revokeObjectURL = (url: string) => void revoked.push(url);
  });

  afterEach(() => {
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
  });

  async function render(setup: (host: Host) => void = () => undefined) {
    const fixture = TestBed.createComponent(Host);
    setup(fixture.componentInstance);
    fixture.detectChanges();
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const panes = () =>
      [...element.querySelectorAll('figure')].map((figure) => ({
        label: figure.querySelector('figcaption')?.textContent?.trim(),
        src: figure.querySelector('img')?.getAttribute('src') ?? null,
        text: figure.textContent?.replace(/\s+/g, ' ').trim(),
        busy: figure.querySelector('ui-spinner')?.getAttribute('aria-busy') === 'true',
      }));
    return { fixture, element, panes };
  }

  it('shows an added image after only', async () => {
    const { panes } = await render((host) => host.changeType.set('ADDED'));
    expect(panes().map((pane) => pane.label)).toEqual(['After']);
    expect(panes()[0].src).toBe('blob:2');
  });

  it('shows a deleted image before only', async () => {
    const { panes } = await render((host) => host.changeType.set('DELETED'));
    expect(panes().map((pane) => pane.label)).toEqual(['Before']);
    expect(panes()[0].src).toBe('blob:1');
  });

  it('shows a modified image before and after, side by side on a wide screen', async () => {
    const { panes, element } = await render();
    expect(panes().map((pane) => [pane.label, pane.src])).toEqual([
      ['Before', 'blob:1'],
      ['After', 'blob:2'],
    ]);
    expect(element.querySelector('[data-panel="side"]')?.className).toContain('sm:grid-cols-2');
    const image = element.querySelector('img')!;
    expect(image.className).toContain('max-w-full');
    expect(image.getAttribute('alt')).toBe('Before the change');
  });

  it('shows a renamed, copied or type-changed image before and after', async () => {
    for (const changeType of ['RENAMED', 'COPIED', 'TYPE_CHANGED']) {
      const { panes } = await render((host) => host.changeType.set(changeType));
      expect(panes().map((pane) => pane.label)).toEqual(['Before', 'After']);
    }
  });

  it('states pixel size and byte size above the images, as before → after', async () => {
    const { fixture, element } = await render((host) => {
      host.before.set({
        status: 'loaded',
        blob: new Blob(['x'.repeat(2048)], { type: 'image/png' }),
      });
      host.after.set({
        status: 'loaded',
        blob: new Blob(['x'.repeat(3072)], { type: 'image/png' }),
      });
    });
    expect(row(element)).toBe('2.0 KiB → 3.0 KiB');
    measure(fixture, element, [640, 480], [640, 500]);
    expect(row(element)).toBe('640 × 480 px → 640 × 500 px · 2.0 KiB → 3.0 KiB');
    // The size beneath each image is gone: the row replaced it.
    expect(element.querySelector('figure')?.textContent).not.toContain('640 × 480 px');
  });

  it('writes a value that did not change once, and a one-sided change with no arrow', async () => {
    const same = await render();
    measure(same.fixture, same.element, [640, 480], [640, 480]);
    expect(row(same.element)).toBe('640 × 480 px · 3 B');

    const added = await render((host) => host.changeType.set('ADDED'));
    measure(added.fixture, added.element, [320, 200]);
    expect(row(added.element)).toBe('320 × 200 px · 3 B');
  });

  it('says why a side failed, in words, and draws no image for it', async () => {
    const { panes } = await render((host) =>
      host.before.set({ status: 'error', message: 'The image is too large to show (17 MiB).' }),
    );
    expect(panes()[0]).toMatchObject({
      src: null,
      text: 'Before The image is too large to show (17 MiB).',
    });
    expect(panes()[1].src).toBe('blob:1');
  });

  it('says so when the browser cannot draw the bytes, instead of a broken image', async () => {
    const { fixture, element, panes } = await render();
    element.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(panes()[0]).toMatchObject({ src: null, text: 'Before The image could not be shown.' });
  });

  it('shows the spinner while a side is coming', async () => {
    const { panes } = await render((host) => host.after.set({ status: 'loading' }));
    expect(panes()[1]).toMatchObject({ src: null, busy: true });
    expect(panes()[0].busy).toBe(false);
  });

  it('revokes a side’s URL when its bytes change and every URL when the view goes', async () => {
    const { fixture } = await render();
    fixture.componentInstance.after.set(loaded('newer'));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(revoked).toEqual(['blob:2']);
    fixture.destroy();
    expect(revoked.sort()).toEqual(['blob:1', 'blob:2', 'blob:3']);
  });

  const tabs = (element: HTMLElement) =>
    [...element.querySelectorAll<HTMLButtonElement>('[role="tab"]')].map((tab) => ({
      label: tab.textContent?.trim(),
      selected: tab.getAttribute('aria-selected') === 'true',
      disabled: tab.disabled,
    }));
  const pick = (element: HTMLElement, id: string) =>
    element.querySelector<HTMLButtonElement>(`[data-tab="${id}"]`)!.click();
  const panel = (element: HTMLElement) =>
    element.querySelector('[role="tabpanel"]')?.getAttribute('data-panel');
  /** Lets the async comparison and header reads settle. */
  async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    }
    await fixture.whenStable();
  }

  describe('tabs', () => {
    it('offers Side by side, Delta, Overlay and Metadata, opening on Side by side', async () => {
      const { fixture, element } = await render();
      expect(tabs(element)).toEqual([
        { label: 'Side by side', selected: true, disabled: false },
        { label: 'Delta', selected: false, disabled: true },
        { label: 'Overlay', selected: false, disabled: true },
        { label: 'Metadata', selected: false, disabled: true },
      ]);
      // Enabled once both sides have loaded.
      measure(fixture, element, [4, 3], [4, 3]);
      expect(tabs(element).map((tab) => tab.disabled)).toEqual([false, false, false, false]);
      expect(panel(element)).toBe('side');
    });

    it('offers no tabs for an added or deleted image, or when a side failed', async () => {
      for (const changeType of ['ADDED', 'DELETED']) {
        const { element } = await render((host) => host.changeType.set(changeType));
        expect(tabs(element)).toEqual([]);
      }
      const failed = await render((host) =>
        host.after.set({ status: 'error', message: 'The image could not be loaded.' }),
      );
      expect(tabs(failed.element)).toEqual([]);
    });

    it('keeps the chosen tab for the next images, once they have loaded', async () => {
      const { fixture, element } = await render();
      measure(fixture, element, [4, 3], [4, 3]);
      pick(element, 'overlay');
      fixture.detectChanges();
      expect(panel(element)).toBe('overlay');
      const { componentInstance: host } = fixture;
      const other = async (changeType: string) => {
        host.changeType.set(changeType);
        host.before.set(loaded('older'));
        host.after.set(loaded('newer'));
        fixture.detectChanges();
        await fixture.whenStable();
      };
      // An image with one side has nothing to compare; the one after it has again.
      await other('ADDED');
      expect(tabs(element)).toEqual([]);
      await other('MODIFIED');
      expect(panel(element)).toBe('side');
      // The chosen tab keeps the focus while the images load.
      expect(tabs(element).map((tab) => tab.disabled)).toEqual([false, true, false, true]);
      measure(fixture, element, [4, 3], [4, 3]);
      expect(panel(element)).toBe('overlay');
      expect(tabs(element)[2].selected).toBe(true);
    });
  });

  describe('Delta', () => {
    async function delta(before: Raster, after: Raster) {
      const rendered = await render();
      const host = rendered.fixture.componentInstance;
      rasters.rasters.set(blobOf(host.before()), before);
      rasters.rasters.set(blobOf(host.after()), after);
      measure(
        rendered.fixture,
        rendered.element,
        [before.width, before.height],
        [after.width, after.height],
      );
      return rendered;
    }

    it('compares only once its tab is opened, and once for the component’s life', async () => {
      const before = raster(10, 10);
      const after = raster(10, 10);
      after.data.set([0, 0, 0, 255], (2 * 10 + 3) * 4);
      after.data.set([0, 0, 0, 255], (4 * 10 + 6) * 4);
      const { fixture, element } = await delta(before, after);
      expect(rasters.decoded).toEqual([]);

      pick(element, 'delta');
      await settle(fixture);
      expect(rasters.decoded).toHaveLength(2);
      expect(element.querySelector('[data-delta-summary]')?.textContent?.trim()).toBe(
        '2 pixels differ (2.00 %), within 4 × 3 px at 3, 2',
      );
      const mask = element.querySelector<HTMLElement>('[data-delta-mask]')!;
      expect(mask.className).toContain('bg-danger');
      expect(mask.style.getPropertyValue('mask-image')).toContain('blob:mask-1');
      const box = element.querySelector<HTMLElement>('[data-delta-box]')!;
      expect([box.style.left, box.style.top, box.style.width, box.style.height]).toEqual([
        '30%',
        '20%',
        '40%',
        '30%',
      ]);

      pick(element, 'side');
      fixture.detectChanges();
      pick(element, 'delta');
      await settle(fixture);
      expect(rasters.decoded).toHaveLength(2);
      fixture.destroy();
      expect(revoked).toContain('blob:mask-1');
    });

    it('says no pixels differ when only the bytes changed', async () => {
      const { fixture, element } = await delta(raster(4, 4), raster(4, 4));
      pick(element, 'delta');
      await settle(fixture);
      expect(element.querySelector('[data-delta-summary]')?.textContent?.trim()).toBe(
        'No pixels differ',
      );
      expect(element.querySelector('[data-delta-mask]')).toBeNull();
      expect(element.querySelector('[data-delta-box]')).toBeNull();
    });

    it('paints the strip a grown image added, and says the sizes differ', async () => {
      const { fixture, element } = await delta(raster(390, 844), raster(390, 868));
      pick(element, 'delta');
      await settle(fixture);
      expect(element.querySelector('[data-size-note]')?.textContent?.trim()).toBe(
        'The images differ in size: 390 × 844 → 390 × 868 px',
      );
      expect(element.querySelector('[data-delta-summary]')?.textContent?.trim()).toBe(
        '9\u202f360 pixels differ (2.76 %), within 390 × 24 px at 0, 844',
      );
    });

    it('is not offered above 16 megapixels, and says so', async () => {
      const { fixture, element } = await render();
      measure(fixture, element, [5000, 4000], [5000, 4000]);
      expect(tabs(element).map((tab) => [tab.label, tab.disabled])).toEqual([
        ['Side by side', false],
        ['Delta', true],
        ['Overlay', false],
        ['Metadata', false],
      ]);
      expect(element.querySelector('[data-delta-unavailable]')?.textContent).toContain(
        '16 megapixels',
      );
    });
  });

  describe('Overlay', () => {
    async function overlay() {
      const rendered = await render();
      measure(rendered.fixture, rendered.element, [200, 100], [200, 100]);
      pick(rendered.element, 'overlay');
      rendered.fixture.detectChanges();
      const slider = rendered.element.querySelector<HTMLElement>('[role="slider"]')!;
      const after = rendered.element.querySelector<HTMLElement>('[data-overlay-after]')!;
      return { ...rendered, slider, after };
    }

    it('shows Before left and After right of a divider starting at 50 %', async () => {
      const { element, slider, after } = await overlay();
      expect(slider.getAttribute('aria-valuenow')).toBe('50');
      expect(slider.style.left).toBe('50%');
      expect(after.style.clipPath).toBe('inset(0 0 0 50%)');
      const alts = [...element.querySelectorAll('[data-overlay] img')].map((i) =>
        i.getAttribute('alt'),
      );
      expect(alts).toEqual(['Before the change', 'After the change']);
    });

    it('moves the divider by arrow keys, Shift or PageUp/PageDown, Home and End', async () => {
      const { fixture, slider } = await overlay();
      const press = (key: string, shiftKey = false) => {
        slider.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true }));
        fixture.detectChanges();
        return slider.getAttribute('aria-valuenow');
      };
      expect(press('ArrowRight')).toBe('51');
      expect(press('ArrowLeft', true)).toBe('41');
      expect(press('PageUp')).toBe('51');
      expect(press('PageDown')).toBe('41');
      expect(press('Home')).toBe('0');
      expect(press('ArrowLeft')).toBe('0');
      expect(press('End')).toBe('100');
      expect(press('ArrowUp')).toBe('100');
    });

    it('moves the divider with a mouse or touch drag, captured until released', async () => {
      const { fixture, element, slider, after } = await overlay();
      const box = element.querySelector<HTMLElement>('[data-overlay]')!;
      box.getBoundingClientRect = () => ({ left: 100, width: 400 }) as DOMRect;
      const captured: number[] = [];
      box.setPointerCapture = (id: number) => void captured.push(id);
      box.releasePointerCapture = () => undefined;
      const pointer = (type: string, clientX: number, pointerId = 1) => {
        const event = new MouseEvent(type, { clientX, button: 0, bubbles: true });
        Object.defineProperty(event, 'pointerId', { value: pointerId });
        box.dispatchEvent(event);
        fixture.detectChanges();
        return slider.getAttribute('aria-valuenow');
      };
      expect(pointer('pointerdown', 200)).toBe('25');
      expect(captured).toEqual([1]);
      expect(pointer('pointermove', 400)).toBe('75');
      expect(pointer('pointermove', 900)).toBe('100');
      expect(after.style.clipPath).toBe('inset(0 0 0 100%)');
      expect(pointer('pointerup', 900)).toBe('100');
      // Released: moving no longer drags; another pointer (a finger) drags on its own.
      expect(pointer('pointermove', 300)).toBe('100');
      expect(pointer('pointerdown', 300, 7)).toBe('50');
      expect(pointer('pointermove', 340, 7)).toBe('60');
    });
  });

  describe('Metadata', () => {
    /** A PNG's first bytes: 8-bit RGBA or 8-bit RGB, `width` x `height`. */
    function pngBlob(width: number, height: number, colourType: number, tail = 0) {
      const bytes = new Uint8Array(33 + tail);
      bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
      new DataView(bytes.buffer).setUint32(16, width);
      new DataView(bytes.buffer).setUint32(20, height);
      bytes[24] = 8;
      bytes[25] = colourType;
      return new Blob([bytes], { type: 'image/png' });
    }

    it('tables each side’s facts, marking the rows that differ', async () => {
      const { fixture, element } = await render((host) => {
        host.before.set({ status: 'loaded', blob: pngBlob(4, 3, 6) });
        host.after.set({ status: 'loaded', blob: pngBlob(4, 3, 2, 10) });
        host.ids.set({ before: 'a'.repeat(40), after: 'b'.repeat(40) });
      });
      measure(fixture, element, [4, 3], [4, 3]);
      pick(element, 'metadata');
      await settle(fixture);
      const rows = [...element.querySelectorAll('[data-panel="metadata"] tbody tr')].map((tr) => [
        tr.querySelector('th')?.textContent?.replace(/\s+/g, ' ').trim(),
        ...[...tr.querySelectorAll('td')].map((td) => td.textContent?.trim()),
      ]);
      expect(rows).toEqual([
        ['Pixel size', '4 × 3 px', '4 × 3 px'],
        ['Byte size changed', '33 B (33 bytes)', '43 B (43 bytes)'],
        ['Format', 'PNG', 'PNG'],
        ['Bit depth', '8 bit', '8 bit'],
        ['Colour type changed', 'Truecolour with alpha (RGBA)', 'Truecolour (RGB)'],
        ['Blob id changed', 'a'.repeat(40), 'b'.repeat(40)],
      ]);
    });

    it('leaves out a row with no value on either side', async () => {
      const { fixture, element } = await render();
      measure(fixture, element, [4, 3], [4, 3]);
      pick(element, 'metadata');
      await settle(fixture);
      const labels = [...element.querySelectorAll('[data-panel="metadata"] tbody th')].map((th) =>
        th.textContent?.replace(/\s+/g, ' ').trim(),
      );
      // Three bytes of text: a PNG by its type, but no header and no ids.
      expect(labels).toEqual(['Pixel size', 'Byte size', 'Format']);
    });
  });
});

const blobOf = (side: ImageDiffSide) => (side.status === 'loaded' ? side.blob : new Blob());
