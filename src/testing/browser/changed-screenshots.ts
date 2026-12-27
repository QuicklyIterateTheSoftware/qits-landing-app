import { recorded } from '@qits/angular/testing/browser';
import type { ReleaseRequestChangesDto } from '../../app/api/release';
import { goldenMaster } from './golden-master';

/**
 * A fold that changes screenshots and source files (qits-5227). No recording of qits-release holds a
 * screenshot baseline, so this is the recorded list with files named as the browser tests keep them,
 * and the bytes behind two of them, each registered as the operation it answers.
 */

const FOLD = 'a folded release request on a released version';
const WORK = 'src/app/routes/projects/[slug]/work';
const CHIP = 'src/app/ui/components/chip';

const shot = (directory: string, spec: string, name: string) =>
  `.baselines/${directory}/__screenshots__/${spec}.browser.spec.ts/${name}-chromium-linux.png.ref`;
const freeze = (name: string) =>
  `.baselines/src/testing/browser/freezes/${WORK}/work.page.browser.spec.ts/${name}.html.ref`;

const FILES: readonly (readonly [path: string, changeType: string])[] = [
  [shot(WORK, 'work.page', 'menu-open-desktop-dark'), 'MODIFIED'],
  [shot(WORK, 'work.page', 'menu-open-desktop-light'), 'MODIFIED'],
  [shot(WORK, 'work.page', 'menu-open-phone-dark'), 'MODIFIED'],
  [shot(WORK, 'work.page', 'menu-open-phone-light'), 'MODIFIED'],
  [shot(CHIP, 'chip', 'tones-dark'), 'ADDED'],
  [shot(CHIP, 'chip', 'tones-light'), 'ADDED'],
  [shot(CHIP, 'chip', 'colours-light'), 'DELETED'],
  [freeze('menu-open-desktop-dark'), 'MODIFIED'],
  [freeze('menu-open-desktop-light'), 'MODIFIED'],
  ['docs/work.md', 'ADDED'],
  ['package.json', 'MODIFIED'],
  [`${WORK}/work.page.ts`, 'MODIFIED'],
];

/** The recorded list with those files changed. */
export async function changedScreenshotsAnswer(): Promise<ReleaseRequestChangesDto> {
  const operationId = 'listReleaseRequestChanges';
  const list = await goldenMaster<ReleaseRequestChangesDto>(FOLD, operationId, 'qits-release');
  const files = FILES.map(([path, changeType]) => ({
    ...list.files[0],
    path,
    changeType,
    oldSha: changeType === 'ADDED' ? null : list.files[0].newSha,
    newSha: changeType === 'DELETED' ? null : list.files[0].newSha,
  }));
  return recorded(
    { ...list, files, total: files.length, truncated: false, detail: null },
    { provider: 'qits-release-service', state: FOLD, operationId },
  );
}

/** A small page of plain areas: `rows` lines under a bar. */
async function picture(rows: number): Promise<Blob> {
  const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 200 });
  const paint = canvas.getContext('2d')!;
  const area = (colour: string, ...box: [number, number, number, number]) => {
    paint.fillStyle = colour;
    paint.fillRect(...box);
  };
  area('#f8fafc', 0, 0, 320, 200);
  area('#1e293b', 0, 0, 320, 24);
  for (let row = 0; row < rows; row++) area('#94a3b8', 16, 40 + row * 24, 200, 12);
  return (await fetch(canvas.toDataURL('image/png'))).blob();
}

/** A small frozen page: a bar, a heading and `rows` lines. */
const frozenPage = (heading: string, rows: number) =>
  new Blob(
    [
      `<!doctype html><html><head><style>body { margin: 0; font: 16px sans-serif; color: #1e293b }`,
      `header { height: 56px; background: #1e293b } h1, p { margin: 24px } p { height: 32px;`,
      `background: #94a3b8 }</style></head><body><header></header><h1>${heading}</h1>`,
      `${'<p></p>'.repeat(rows)}</body></html>`,
    ],
    { type: 'text/html' },
  );

/** What git and the store hold of one side. */
type Sides = readonly {
  readonly digest: string;
  readonly reference: Blob;
  readonly bytes: Blob;
}[];

/** The two sides of a changed frozen page (qits-5501), as {@link screenshotSidesAnswer}'s. */
export const pageSidesAnswer = async (): Promise<Sides> =>
  sidesOf(frozenPage('Work', 4), frozenPage('Tasks', 6));

/** The two sides of a changed screenshot: what git holds of each, and its bytes by their digest. */
export const screenshotSidesAnswer = async (): Promise<Sides> =>
  sidesOf(await picture(4), await picture(6));

function sidesOf(before: Blob, after: Blob): Sides {
  const sides = [
    ['a', before],
    ['b', after],
  ] as const;
  return sides.map(([letter, bytes]) => {
    const digest = letter.repeat(64);
    const reference = new Blob([`sha256:${digest} ${bytes.size}\n`], { type: 'text/plain' });
    return {
      digest,
      reference: recorded(reference, {
        provider: 'qits-githost-goservice',
        state: 'a repository with an image on main, asked for by its name',
        operationId: 'getRaw',
      }),
      bytes: recorded(bytes, {
        provider: 'qits-artifacts-goservice',
        state: 'a ci-baselines repository holding a blob',
        operationId: 'getBlob',
      }),
    };
  });
}
