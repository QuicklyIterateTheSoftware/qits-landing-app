import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ChangedPictures, pageAssets, pageWindow } from './changed-pictures';
import type { ImageRead, ImageSide } from './raw-image';
import { rawImageKey, RawImages } from './raw-images';

const PAGE = 'src/testing/browser/freezes/src/app/work.browser.spec.ts/menu-phone-dark.html';
const FONT = '.baselines/src/testing/browser/freezes/assets/inter.woff2.ref';
const HTML = `<html><style>@font-face { src: url("../../../assets/inter.woff2") }</style><p>Hi</p></html>`;
const read = (path: string): ImageRead => ({
  repository: { project: 'qits', name: 'app' },
  rev: 'c0ffee',
  path,
});
const REF = read(`.baselines/${PAGE}.ref`);

/** `RawImages` holding what a test puts in it; `asked` are the paths it was asked to read. */
class HeldImages {
  readonly asked: string[] = [];
  readonly held = signal<Readonly<Record<string, ImageSide>>>({});
  image(repository: ImageRead['repository'], rev: string, path: string): string {
    this.asked.push(path);
    return rawImageKey(repository, rev, path);
  }
  side(asked: ImageRead | null): ImageSide {
    return this.held()[asked?.path ?? ''] ?? { status: 'loading' };
  }
  put(path: string, side: ImageSide): void {
    this.held.update((held) => ({ ...held, [path]: side }));
  }
}

describe('ChangedPictures', () => {
  let images: HeldImages;
  let pictures: ChangedPictures;
  beforeEach(() => {
    images = new HeldImages();
    TestBed.configureTestingModule({ providers: [{ provide: RawImages, useValue: images }] });
    pictures = TestBed.inject(ChangedPictures);
  });

  const loaded = (text: string, type: string): ImageSide => ({
    status: 'loaded',
    blob: new Blob([text], { type }),
  });

  it('puts the fonts a frozen page names into it, read at the same commit', async () => {
    pictures.start(REF);
    images.put(REF.path, loaded(HTML, 'text/html'));
    expect(pictures.side(REF)).toEqual({ status: 'loading' });
    await vi.waitFor(() => expect(images.asked).toEqual([REF.path, FONT]));
    expect(pictures.side(REF)).toEqual({ status: 'loading' });
    images.put(FONT, loaded('font', 'font/woff2'));
    await vi.waitFor(() => expect(pictures.side(REF).status).toBe('loaded'));
    const side = pictures.side(REF);
    expect(side).toMatchObject({
      page: {
        source: HTML,
        html: HTML.replace('../../../assets/inter.woff2', `data:font/woff2;base64,${btoa('font')}`),
        width: 390,
        height: 844,
      },
    });
    // The same one each time, so its frame is not drawn again.
    expect(pictures.side(REF)).toBe(side);
  });

  it('draws the page without a font that cannot be read', async () => {
    images.put(REF.path, loaded(HTML, 'text/html'));
    images.put(FONT, { status: 'error', message: 'gone' });
    pictures.side(REF);
    await vi.waitFor(() => expect(pictures.side(REF)).toMatchObject({ page: { html: HTML } }));
  });

  it('says of a page why it is not there, and hands an image on as it is', () => {
    images.put(REF.path, {
      status: 'error',
      message: 'The baseline image is not in the artifact store.',
    });
    expect(pictures.side(REF)).toEqual({
      status: 'error',
      message: 'The baseline page is not in the artifact store.',
    });
    const png = loaded('png', 'image/png');
    images.put('docs/a.png', png);
    expect(pictures.side(read('docs/a.png'))).toBe(png);
  });

  it('knows the window a page was shot in, and only the files beside it', () => {
    expect(pageWindow('x/a-desktop-light.html')).toEqual({ width: 1440, height: 900 });
    expect(pageWindow('x/a-light.html')).toEqual({ width: 800, height: 600 });
    const html = `<img src="/logo.png"><img src="../assets/a.png"><a style="background: url(data:x)">`;
    expect([...pageAssets(html, 'freezes/x/a.html')]).toEqual([
      ['assets/a.png', 'freezes/assets/a.png'],
    ]);
  });
});
