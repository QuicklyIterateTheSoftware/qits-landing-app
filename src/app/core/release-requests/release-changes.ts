import type {
  ChangedFile,
  ReleaseChanges,
  ReleaseDependencyChanges,
  SubmoduleChanges,
} from './changes.consumes';
import { generatedName } from './changed-files';

/**
 * Pure rules of a release request's Changes tab (ported from qits-projects-frontend's
 * `release-request-changes`).
 */

/**
 * One row the Changes list shows: a fold file, or (nested under its pin) a file inside an expanded
 * submodule pin. Structurally compatible with `ui-change-list`'s `ChangeEntry`, which `core/` does
 * not import — see `patterns/release-requests/release-changes/release-changes.ts`, the one place
 * that hands this to the UI component.
 */
export interface ChangeRow {
  readonly path?: string;
  /** Null when the change has no old path. */
  readonly oldPath?: string | null;
  readonly changeType?: string;
  readonly label?: string;
  readonly oldLabel?: string;
  readonly depth?: number;
  readonly group?: string;
}

/** Git's empty tree: the base of an old request with no release before it. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

/** The sentence above the file list; `version`, when there is one, stands between its two texts. */
export interface ChangesLede {
  readonly before: string;
  /** The release the fold is compared with. */
  readonly version: string | null;
  readonly after: string;
}

/**
 * How many files changed, what they are compared with, and how many of `files` (those read so far)
 * are pins. The service names the base: a release by its version, another commit of main by its sha.
 */
export function changesLede(
  set: ReleaseChanges | undefined,
  files: readonly ChangedFile[] = set?.files ?? [],
): ChangesLede {
  if (!set) return { before: '', version: null, after: '' };
  const count = `${set.total} ${set.total === 1 ? 'file' : 'files'} changed`;
  const moved = files.filter((file) => file.submodule).length;
  const pins =
    moved === 0
      ? ''
      : ` ${moved} of them ${moved === 1 ? 'is a submodule pin' : 'are submodule pins'}.`;
  if (set.baseTag) return { before: `${count} since `, version: set.baseTag, after: `.${pins}` };
  return { before: `${count}${comparedWith(set)}${pins}`, version: null, after: '' };
}

/** What a commit that is no release's is compared with, as a sentence of its own. */
export const comparedWithMain = (base: string): string =>
  base === EMPTY_TREE
    ? 'No release came before this request, so everything counts as new.'
    : `Compared with main at ${base.slice(0, 7)}.`;

function comparedWith({ mergedSha, base }: ReleaseChanges): string {
  if (!mergedSha) return ': nothing has been folded yet.';
  if (!base) return '.';
  return base === EMPTY_TREE
    ? '. No release came before this request, so every file counts as new.'
    : `, compared with main at ${base.slice(0, 7)}.`;
}

/**
 * The expandable submodule pin `path` is, or lies under; null for none. A pin with a `detail`
 * cannot be expanded (the service said why).
 */
export function gitlinkOf(
  path: string,
  gitlinks: ReadonlyMap<string, { readonly detail?: string | null }>,
): string | null {
  if (!path) return null;
  for (const [gitlink, ref] of gitlinks) {
    if (ref.detail) continue;
    if (path === gitlink || path.startsWith(`${gitlink}/`)) return gitlink;
  }
  return null;
}

/** A path inside an expanded pin, as the pin and the file within it; null otherwise. */
export function hoistedFile(
  path: string,
  expansions: ReadonlyMap<string, SubmoduleChanges>,
): { readonly gitlink: string; readonly file: string } | null {
  for (const [gitlink, moved] of expansions) {
    const prefix = `${gitlink}/`;
    if (!path.startsWith(prefix)) continue;
    const file = path.slice(prefix.length);
    if ((moved.files ?? []).some((entry) => entry.path === file)) return { gitlink, file };
  }
  return null;
}

/**
 * Every fold file, in the fold's own order; right after a pin's row that has been expanded
 * (`expansions`, keyed by the pin's path), that expansion's files, indented one level and shown
 * relative to the submodule (a rename as `old → new`, both relative). Each nested row's own `path`
 * stays the full `<gitlink>/<file>`, so selecting it reads and links the same way as the fold's own
 * files. A pin without an expansion, or any other file, keeps its row as is.
 */
export function changeRows(
  files: readonly ChangedFile[],
  expansions: ReadonlyMap<string, SubmoduleChanges>,
): ChangeRow[] {
  const rows: ChangeRow[] = [];
  for (const file of files) {
    rows.push(file);
    const moved = file.submodule ? expansions.get(file.path ?? '') : undefined;
    if (!moved) continue;
    const gitlink = file.path ?? '';
    for (const inner of moved.files ?? []) {
      rows.push({
        path: `${gitlink}/${inner.path}`,
        oldPath: inner.oldPath ? `${gitlink}/${inner.oldPath}` : undefined,
        label: inner.path,
        oldLabel: inner.oldPath ?? undefined,
        changeType: inner.changeType,
        depth: 1,
      });
    }
  }
  return rows;
}

/** The rows with each generated file named as a person reads it, under what it shows. */
export function namedRows(rows: readonly ChangeRow[]): readonly ChangeRow[] {
  return rows.map((row) => {
    const shown = generatedName(row.path);
    if (!shown) return row;
    const old = generatedName(row.oldPath);
    const oldLabel =
      old && old.subject !== shown.subject ? `${old.subject} ${old.name}` : old?.name;
    return { ...row, group: shown.subject, label: shown.name, oldLabel: oldLabel ?? row.oldLabel };
  });
}

/** One dependency a bump in the fold moved. */
export type DependencyChange = NonNullable<ReleaseDependencyChanges['dependencies']>[number];

/**
 * The dependencies the fold's bumps moved in the manifest at `path` (qits-2913), in the answer's
 * order; none for no path or no answer.
 */
export function manifestDependencies(
  changes: ReleaseDependencyChanges | undefined,
  path: string,
): readonly DependencyChange[] {
  if (!path) return [];
  return (changes?.dependencies ?? []).filter((dependency) => dependency.manifestPath === path);
}

/** The file names a dependency bump moves pins in: a Maven POM and an npm package, at any depth. */
const MANIFESTS = new Set(['pom.xml', 'package.json']);

/** Whether `path` names a manifest a dependency bump can move (`pom.xml`, `package.json`). */
export function isManifestPath(path: string): boolean {
  return MANIFESTS.has(path.slice(path.lastIndexOf('/') + 1));
}
