import { isImagePath } from './raw-image';

/**
 * Pure rules for a screenshot baseline held as a store reference (qits-3013): git no longer holds a
 * baseline's PNG, but a one-line text file at `.baselines/<the image's path>.ref`, its content
 * `sha256:<64 lowercase hex> <size in bytes>\n`; the bytes live in qits-artifacts' `ci-baselines`
 * repository under that digest (`BASELINE_BLOB`). A changeset shows such a reference as the image it
 * stands for, read from the store; older history still holds real PNGs, which stay `isImagePath`.
 */

/** The directory at a repository's root that holds the references. */
export const BASELINES_DIR = '.baselines/';

const REF_SUFFIX = '.ref';

/** A reference's content, strictly: the digest in lowercase hex, the size in bytes, one newline. */
const REF_CONTENT = /^sha256:([0-9a-f]{64}) (\d+)\n?$/;

/** A parsed reference: the blob's sha256 (its id in the store) and its size in bytes. */
export interface BaselineRef {
  readonly sha256: string;
  readonly size: number;
}

/**
 * The image a repository-relative `path` stands for when it is a baseline reference
 * (`.baselines/src/x/__screenshots__/a.png.ref` → `src/x/__screenshots__/a.png`); null for any other
 * path, and for a reference to something that is no image: a frozen page ({@link baselinePagePath}),
 * or `manifest.json.ref` and `….woff2.ref`, which stay text files with a text diff.
 */
export function baselineImagePath(path: string | null | undefined): string | null {
  if (!path || !isBaselineRef(path)) return null;
  const image = path.slice(BASELINES_DIR.length, -REF_SUFFIX.length);
  return image && isImagePath(image) ? image : null;
}

/** Whether `path` is a baseline reference, whatever it stands for. */
export const isBaselineRef = (path: string | null | undefined): boolean =>
  !!path?.startsWith(BASELINES_DIR) && path.endsWith(REF_SUFFIX);

/**
 * The frozen page a repository-relative `path` stands for when it is a reference to one
 * (`.baselines/<page>.html.ref`, qits-5501); null for any other path.
 */
export function baselinePagePath(path: string | null | undefined): string | null {
  if (!path || !isBaselineRef(path) || !path.endsWith(`.html${REF_SUFFIX}`)) return null;
  return path.slice(BASELINES_DIR.length, -REF_SUFFIX.length);
}

/** The image or frozen page a baseline reference stands for; null for any other path. */
export const baselinePicturePath = (path: string | null | undefined): string | null =>
  baselineImagePath(path) ?? baselinePagePath(path);

/**
 * Whether a repository-relative `path` is shown as a picture instead of a text diff: an image, or a
 * reference to one or to a frozen page.
 */
export function isShownAsPicture(path: string | null | undefined): boolean {
  return isImagePath(path ?? undefined) || baselinePicturePath(path) !== null;
}

/** A reference's text, parsed strictly; null when it is not exactly one well-formed line. */
export function parseBaselineRef(text: string): BaselineRef | null {
  const match = REF_CONTENT.exec(text);
  if (!match) return null;
  const size = Number(match[2]);
  return Number.isSafeInteger(size) ? { sha256: match[1], size } : null;
}

/** The line under a reference's heading: what the file in git is, and where the picture comes from. */
export const baselineHint = (refPath: string) =>
  `Baseline from the artifact store; git holds its reference, ${refPath}.`;

/** Why a reference's image is not shown, beyond the raw read's own reasons. */
export const BASELINE_MESSAGES = {
  malformed: 'The baseline reference at this revision is malformed, so its image cannot be shown.',
  missing: 'The baseline image is not in the artifact store.',
  mismatch: 'The stored baseline image does not match its reference.',
} as const;

/** The fields of a changed-file row that `withBaselineLabels` relabels. */
interface Labelled {
  readonly path?: string;
  /** Null when the change has no old path (the githost's answer, qits-3387). */
  readonly oldPath?: string | null;
  readonly label?: string;
  readonly oldLabel?: string;
}

/**
 * The rows with each baseline reference labelled by the image or page it stands for (its shown label, or
 * its path, relative to the repository holding it); selection still rides `path`. Other rows are
 * returned as they are.
 */
export function withBaselineLabels<T extends Labelled>(rows: readonly T[]): readonly T[] {
  return rows.map((row) => {
    const image = baselinePicturePath(row.label ?? row.path);
    if (!image) return row;
    const old = row.oldLabel ?? row.oldPath ?? undefined;
    return { ...row, label: image, oldLabel: (old && baselinePicturePath(old)) || old };
  });
}
