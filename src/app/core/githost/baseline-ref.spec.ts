import {
  baselineImagePath,
  baselinePagePath,
  isShownAsPicture,
  parseBaselineRef,
  withBaselineLabels,
} from './baseline-ref';

const DIGEST = '330cd821b065be158d5316ca02decbaed6f5534c0d0ab3cbcc75967834a2849f';
const REF = '.baselines/src/app/x/__screenshots__/x.browser.spec.ts/a-light-chromium-linux.png.ref';
const IMAGE = 'src/app/x/__screenshots__/x.browser.spec.ts/a-light-chromium-linux.png';

describe('baseline references (qits-3013)', () => {
  it('names the image a reference under .baselines/ stands for', () => {
    expect(baselineImagePath(REF)).toBe(IMAGE);
    expect(baselineImagePath('.baselines/tapes/recordings/work-cli.gif.ref')).toBe(
      'tapes/recordings/work-cli.gif',
    );
    expect(baselineImagePath('.baselines/docs/shot.JPG.ref')).toBe('docs/shot.JPG');
    expect(baselineImagePath('.baselines/a.webp.ref')).toBe('a.webp');
  });

  it('leaves a reference to no image, and anything outside .baselines/, a text file', () => {
    for (const path of [
      '.baselines/src/testing/browser/freezes/work/board-desktop-light.html.ref',
      '.baselines/src/testing/browser/freezes/manifest.json.ref',
      '.baselines/src/testing/browser/fonts/inter.woff2.ref',
      '.baselines/docs/logo.svg.ref',
      '.baselines/.png.ref',
      '.baselines/a.png',
      'src/.baselines/a.png.ref',
      'docs/a.png.ref',
      '',
      undefined,
    ]) {
      expect(baselineImagePath(path)).toBeNull();
    }
  });

  it('shows real images and references to images as images, nothing else', () => {
    expect(isShownAsPicture(IMAGE)).toBe(true);
    expect(isShownAsPicture(REF)).toBe(true);
    expect(isShownAsPicture('.baselines/src/testing/browser/freezes/manifest.json.ref')).toBe(
      false,
    );
    expect(isShownAsPicture('README.md')).toBe(false);
  });

  it('names the frozen page a reference stands for (qits-5501)', () => {
    const page = 'src/testing/browser/freezes/work/board-desktop-light.html';
    expect(baselinePagePath(`.baselines/${page}.ref`)).toBe(page);
    expect(isShownAsPicture(`.baselines/${page}.ref`)).toBe(true);
    for (const path of [page, REF, '.baselines/freezes/manifest.json.ref', null]) {
      expect(baselinePagePath(path)).toBeNull();
    }
  });

  it('parses exactly one line of sha256 and size', () => {
    expect(parseBaselineRef(`sha256:${DIGEST} 33\n`)).toEqual({ sha256: DIGEST, size: 33 });
    expect(parseBaselineRef(`sha256:${DIGEST} 0`)).toEqual({ sha256: DIGEST, size: 0 });
  });

  it('refuses anything else', () => {
    for (const text of [
      '',
      `sha256:${DIGEST}\n`,
      `sha256:${DIGEST.toUpperCase()} 33\n`,
      `sha256:${DIGEST.slice(1)} 33\n`,
      `sha256:${DIGEST}0 33\n`,
      `sha512:${DIGEST} 33\n`,
      `sha256:${DIGEST}  33\n`,
      `sha256:${DIGEST} -33\n`,
      `sha256:${DIGEST} 33\n\n`,
      `sha256:${DIGEST} 33\r\n`,
      ` sha256:${DIGEST} 33\n`,
      `sha256:${DIGEST} 33 extra\n`,
      `sha256:${DIGEST} 99999999999999999999\n`,
    ]) {
      expect(parseBaselineRef(text)).toBeNull();
    }
  });

  it('labels a reference row by its image, keeps its path, and leaves other rows', () => {
    const rows: readonly {
      path: string;
      oldPath?: string;
      changeType?: string;
      label?: string;
      oldLabel?: string;
      depth?: number;
    }[] = [
      { path: REF, changeType: 'MODIFIED' },
      {
        path: '.baselines/b.png.ref',
        oldPath: '.baselines/a.png.ref',
        changeType: 'RENAMED',
      },
      { path: 'components/x/.baselines/c.png.ref', label: '.baselines/c.png.ref', depth: 1 },
      { path: 'README.md', changeType: 'MODIFIED' },
    ];
    const [ref, renamed, nested, plain] = withBaselineLabels(rows);
    expect(ref).toEqual({ path: REF, changeType: 'MODIFIED', label: IMAGE, oldLabel: undefined });
    expect(renamed.label).toBe('b.png');
    expect(renamed.oldLabel).toBe('a.png');
    expect(renamed.path).toBe('.baselines/b.png.ref');
    expect(nested.label).toBe('c.png');
    expect(nested.path).toBe('components/x/.baselines/c.png.ref');
    expect(plain).toBe(rows[3]);
  });
});
