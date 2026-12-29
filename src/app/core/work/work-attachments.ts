import type { AddWorkAttachmentData, DeleteWorkAttachmentData } from '../../api/projects';
import { refusedBy } from '$core/release-requests/release-request-writes';
import { byteSize } from '$ui/components/image-diff/image-metadata';
import type { WorkAttachmentEntry } from './work-attachments.consumes';

/**
 * Pure helpers for work item file attachments (qits-5882): size guard, raster image detection,
 * authenticated content URL resolution, base64 encoding, and refusal formatting.
 */

/** Maximum allowed decoded size per attachment: 10 MiB. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** Sniffed raster image MIME types served inline and previewed as thumbnails. */
const RASTER_IMAGE_MIMES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

/** True for raster image types that are previewed inline as thumbnails. */
export function isRasterImage(mimeType: string | undefined | null): boolean {
  if (!mimeType) return false;
  const bare = mimeType.split(';', 1)[0].trim().toLowerCase();
  return RASTER_IMAGE_MIMES.has(bare);
}

/** Human-readable binary byte size (`512 B`, `84.1 KiB`, `2.3 MiB`). */
export function attachmentSize(bytes: number): string {
  return byteSize(bytes);
}

/**
 * Where an attachment's bytes are served from: qits-projects' API origin + the attachment's
 * `path` when present, falling back to its `url`.
 */
export function attachmentContentUrl(
  apiOrigin: string,
  attachment: Pick<WorkAttachmentEntry, 'path' | 'url'>,
): string {
  if (attachment.path) {
    return `${apiOrigin.replace(/\/+$/, '')}${attachment.path}`;
  }
  return attachment.url ?? '';
}

/** Client-side validation before reading/uploading a file; null when the file is acceptable. */
export function validateAttachmentFile(file: Pick<File, 'name' | 'size'>): string | null {
  if (file.size <= 0) {
    return `"${file.name}" is empty and cannot be attached.`;
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return `"${file.name}" (${byteSize(file.size)}) exceeds the 10 MiB attachment limit.`;
  }
  return null;
}

/** `addWorkAttachment`'s params: qualified id, filename, base64 payload, and optional MIME type. */
export function addAttachmentParams(
  qualifiedId: string,
  filename: string,
  dataBase64: string,
  mimeType?: string,
): Pick<AddWorkAttachmentData, 'path' | 'body'> {
  return {
    path: { qualifiedId },
    body: mimeType ? { filename, mimeType, dataBase64 } : { filename, dataBase64 },
  };
}

/** `deleteWorkAttachment`'s params: qualified id and attachment id. */
export function deleteAttachmentParams(
  qualifiedId: string,
  attachmentId: string,
): Pick<DeleteWorkAttachmentData, 'path'> {
  return { path: { qualifiedId, attachmentId } };
}

/** Reads a browser `Blob` / `File` as a raw base64 string (without any `data:...;base64,` prefix). */
export function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsDataURL(file);
  });
}

/** Why an attachment operation failed, as a single sentence. */
export function attachmentRefusal(
  action: 'upload' | 'delete' | 'download',
  error: unknown,
): string {
  const prefix =
    action === 'upload'
      ? 'Could not attach the file'
      : action === 'delete'
        ? 'Could not delete the attachment'
        : 'Could not download the attachment';
  const { status, message } = refusedBy(error);
  if (message) return `${prefix}: ${message}`;
  if (status) return `${prefix}: the service answered ${status}.`;
  if (error instanceof Error && error.message.trim()) return `${prefix}: ${error.message}`;
  return `${prefix}: the service is unreachable.`;
}
