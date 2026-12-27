import { baselineImagePath, BASELINES_DIR } from '$core/githost/baseline-ref';
import { isImagePath } from '$core/githost/raw-image';
import type { ChangedFile } from './changes.consumes';

/**
 * Pure rules that tell a release request's changed files apart (qits-5227), so that its source
 * changes do not drown in generated pictures: the Changes tab's filter, the pictures counted by
 * change, and a generated file's name as a person reads it.
 */

/** What a changed file is: a screenshot, what the browser tests froze beside it, or anything else. */
export type FileKind = 'source' | 'screenshots' | 'pages';

/** The Changes tab's filter, in `?files=`. */
export type FileFilter = FileKind | 'all';

/** The filters in the order shown, each with its label. */
export const FILE_FILTERS: readonly { readonly key: FileFilter; readonly label: string }[] = [
  { key: 'source', label: 'Source files' },
  { key: 'screenshots', label: 'Screenshots' },
  { key: 'pages', label: 'Frozen pages' },
  { key: 'all', label: 'All files' },
];

/** The filter a `?files=` value names; undefined for none, or one there is not. */
export const fileFilterOf = (value: string | null | undefined): FileFilter | undefined =>
  FILE_FILTERS.find(({ key }) => key === value)?.key;

const REFERENCE = /^\.baselines\/.+\.ref$/;
const FREEZES = '/testing/browser/freezes/';

/**
 * What the file at `path` is. Screenshots are the images `.baselines/` refers to (qits-3013) and
 * those still in git under `__screenshots__/`; frozen pages are the other references (the HTML, its
 * manifest and fonts) and the same files in git.
 */
export function fileKind(path: string | undefined): FileKind {
  if (!path) return 'source';
  if (baselineImagePath(path) || (path.includes('__screenshots__/') && isImagePath(path))) {
    return 'screenshots';
  }
  return REFERENCE.test(path) || `/${path}`.includes(FREEZES) ? 'pages' : 'source';
}

/** How many of `files` each filter shows. */
export function countByFilter(files: readonly ChangedFile[]): Readonly<Record<FileFilter, number>> {
  const counts = { source: 0, screenshots: 0, pages: 0, all: files.length };
  for (const file of files) counts[fileKind(file.path)]++;
  return counts;
}

const WORDS: Readonly<Record<string, string>> = {
  ADDED: 'new',
  COPIED: 'new',
  DELETED: 'removed',
  RENAMED: 'renamed',
};

/** The changed files of `kind` in words: `3 new, 312 changed, 5 removed`; empty for none. */
export function changeCounts(files: readonly ChangedFile[], kind: FileKind): string {
  const counts = new Map(['new', 'changed', 'removed', 'renamed'].map((word) => [word, 0]));
  for (const file of files) {
    if (fileKind(file.path) !== kind) continue;
    const word = WORDS[file.changeType ?? ''] ?? 'changed';
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, count]) => count)
    .map(([word, count]) => `${count} ${word}`)
    .join(', ');
}

/** What a generated file's path says of it. */
export interface GeneratedName {
  /** The route of the page it shows (`/projects/:slug/work`), or its component. */
  readonly subject: string;
  /** Its test's name for it, then the viewport and the theme: `menu-open, phone, dark`. */
  readonly name: string;
}

/** `<app path>/<spec>.browser.spec.ts/<file>`, as both the screenshots and the freezes are kept. */
const GENERATED = /^(.*?)(?:__screenshots__\/)?([^/]+?)(?:\.browser)?\.spec\.ts\/([^/]+)$/;
const FILE = /^(.*?)(?:-(phone|tablet|desktop))?-(light|dark)(?:-[a-z]+-linux)?$/;

/**
 * The generated file at `path` as a person reads it; null when the path is not kept the way the
 * browser tests keep it.
 */
export function generatedName(path: string | null | undefined): GeneratedName | null {
  if (!path || fileKind(path) === 'source') return null;
  const image = path
    .replace(/\.ref$/, '')
    .slice(path.startsWith(BASELINES_DIR) ? BASELINES_DIR.length : 0);
  const kept = GENERATED.exec(image);
  if (!kept) return null;
  const [, where, spec, file] = kept;
  const said = file.replace(/\.[a-z]+$/, '');
  const [, name, viewport, theme] = FILE.exec(said) ?? [null, said, undefined, undefined];
  return {
    subject: subjectOf(where, spec),
    name: [name, viewport, theme].filter((word) => word).join(', '),
  };
}

/** A page's route, by the directory that mirrors it; anything else by its spec. */
function subjectOf(where: string, spec: string): string {
  const route = /(?:^|\/)src\/app\/routes\/(.*)$/.exec(where)?.[1];
  if (route === undefined || !/\.(page|layout)$/.test(spec)) return spec;
  return `/${route.replace(/\/$/, '').replace(/\[([^\]]+)\]/g, ':$1')}`;
}
