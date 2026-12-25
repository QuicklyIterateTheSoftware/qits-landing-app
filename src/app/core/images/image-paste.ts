import type { AddImageData } from '../../api/projects';
import { refusedBy } from '$core/release-requests/release-request-writes';

/**
 * The rules of an image pasted into a comment box (qits-5210, `uiImagePaste`): which pasted files
 * are images, the placeholder an upload holds the box with, and what the answer or a refusal
 * makes of the text.
 */

/** The placeholder a single upload holds its place with. */
export const UPLOADING = '![Uploading image…]()';

/** The `n`th placeholder: {@link UPLOADING} for the first, numbered after it. */
export function uploadingPlaceholder(n: number): string {
  return n <= 1 ? UPLOADING : `![Uploading image ${n}…]()`;
}

/**
 * The first placeholder neither in `text` nor `taken`, so every upload in flight replaces its own
 * and never another's.
 */
export function freePlaceholder(text: string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n++) {
    const placeholder = uploadingPlaceholder(n);
    if (!text.includes(placeholder) && !taken.has(placeholder)) return placeholder;
  }
}

/** The pasted files that are images (`image/…`); none for a paste of text. */
export function pastedImages(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];
  const files = [...(data.files ?? [])];
  const fromItems = files.length
    ? []
    : [...(data.items ?? [])]
        .filter((item) => item.kind === 'file')
        .map((item) => item.getAsFile())
        .filter((file): file is File => file !== null);
  return [...files, ...fromItems].filter((file) => file.type.startsWith('image/'));
}

/** `text` with `inserted` in place of `start`…`end` (the selection), and where the cursor goes. */
export function insertAt(
  text: string,
  start: number,
  end: number,
  inserted: string,
): { readonly text: string; readonly cursor: number } {
  const from = Math.max(0, Math.min(start, text.length));
  const to = Math.max(from, Math.min(end, text.length));
  return { text: text.slice(0, from) + inserted + text.slice(to), cursor: from + inserted.length };
}

/**
 * `text` with its first `placeholder` replaced by `replacement` (the answer's Markdown, or `''` to
 * take it away), and where a position in the old text moves to; `undefined` when the text no
 * longer holds the placeholder (it was deleted by hand).
 */
export function replacePlaceholder(
  text: string,
  placeholder: string,
  replacement: string,
): { readonly text: string; readonly moved: (position: number) => number } | undefined {
  const at = text.indexOf(placeholder);
  if (at < 0) return undefined;
  const after = at + placeholder.length;
  const delta = replacement.length - placeholder.length;
  return {
    text: text.slice(0, at) + replacement + text.slice(after),
    moved: (position) =>
      position >= after ? position + delta : position > at ? at + replacement.length : position,
  };
}

/** The label a pasted file sends: its name on one line, or none. */
export function imageLabel(file: Pick<File, 'name'>): string | undefined {
  const label = file.name.replace(/\s+/g, ' ').trim();
  return label || undefined;
}

/** `addImage`'s params: the project (slug, name or id), the bytes as base64, and the label. */
export function addImageParams(
  project: string,
  dataBase64: string,
  label?: string,
): Pick<AddImageData, 'path' | 'body'> {
  return { path: { projectId: project }, body: label ? { dataBase64, label } : { dataBase64 } };
}

/** Why an upload was refused, as a sentence: the service's own words where it sent any. */
export function imageRefusal(error: unknown): string {
  const { status, message } = refusedBy(error);
  if (message) return `The image was not attached: ${message}`;
  return status
    ? `The image was not attached: the service answered ${status}.`
    : 'The image was not attached: the service is unreachable.';
}

/** What is said when the pasted file's bytes could not be read in the browser. */
export const UNREADABLE_IMAGE = 'The image was not attached: it could not be read.';

/** A file's bytes as a `data:` URL. */
export function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsDataURL(file);
  });
}
