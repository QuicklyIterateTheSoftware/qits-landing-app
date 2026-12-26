import { changedFile } from '../../../testing/release-changes';
import {
  countByFilter,
  fileFilterOf,
  fileKind,
  generatedName,
  screenshotCounts,
} from './changed-files';

const PAGE = 'src/app/routes/projects/[slug]/work/work.page.browser.spec.ts';
const SHOT =
  '.baselines/src/app/routes/projects/[slug]/work/__screenshots__/work.page.browser.spec.ts/menu-open-phone-dark-chromium-linux.png.ref';
const FREEZE = `.baselines/src/testing/browser/freezes/${PAGE}/menu-open-phone-dark.html.ref`;

describe('changed files', () => {
  it('tells screenshots, frozen pages and source files apart', () => {
    for (const path of [SHOT, '.baselines/tapes/work.gif.ref', 'src/__screenshots__/a.ts/a.png']) {
      expect(fileKind(path)).toBe('screenshots');
    }
    for (const path of [
      FREEZE,
      '.baselines/src/testing/browser/freezes/manifest.json.ref',
      `src/testing/browser/freezes/${PAGE}/a-light.html`,
    ]) {
      expect(fileKind(path)).toBe('pages');
    }
    for (const path of ['.baselines/README.md', 'docs/logo.png', PAGE, 'package.json', undefined]) {
      expect(fileKind(path)).toBe('source');
    }
  });

  it('counts the files of each filter, and the screenshots by their change', () => {
    const shots = ['ADDED', 'ADDED', 'MODIFIED', 'DELETED', 'RENAMED', 'TYPE_CHANGED'].map(
      (changeType, n) => changedFile(SHOT.replace('menu', `menu-${n}`), { changeType }),
    );
    const files = [...shots, changedFile(FREEZE), changedFile('README.md')];
    expect(countByFilter(files)).toEqual({ source: 1, screenshots: 6, pages: 1, all: 8 });
    expect(screenshotCounts(files)).toBe('2 new, 2 changed, 1 removed, 1 renamed');
    expect(screenshotCounts([changedFile('README.md')])).toBe('');
  });

  it('knows only its own filters in the address', () => {
    expect(fileFilterOf('screenshots')).toBe('screenshots');
    expect(fileFilterOf('pictures')).toBeUndefined();
    expect(fileFilterOf(null)).toBeUndefined();
  });

  it('names a generated file by its route or component, its test, viewport and theme', () => {
    const page = { subject: '/projects/:slug/work', name: 'menu-open, phone, dark' };
    expect(generatedName(SHOT)).toEqual(page);
    expect(generatedName(FREEZE)).toEqual(page);
    expect(
      generatedName(
        '.baselines/src/app/ui/components/chip/__screenshots__/chip.browser.spec.ts/tones-light-chromium-linux.png.ref',
      ),
    ).toEqual({ subject: 'chip', name: 'tones, light' });
    expect(generatedName('src/a/__screenshots__/a.browser.spec.ts/plain.png')).toEqual({
      subject: 'a',
      name: 'plain',
    });
    expect(generatedName('.baselines/tapes/work.gif.ref')).toBeNull();
    expect(generatedName(PAGE)).toBeNull();
  });
});
