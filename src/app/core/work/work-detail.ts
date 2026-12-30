import { QitsApiError } from '@qits/angular';
import { loadState } from '$core/resources/load-state';
import type { LoadState } from '$ui/components/spinner/spinner';
import type { CommentEntry, DossierAsset, WorkThread } from './work-detail.consumes';

/**
 * Why a comment write failed: the HTTP status and the service's `message` when it sent one (its
 * OpenAPI document gives error answers no body, so it is read defensively), or "the service is
 * unreachable" when nothing answered.
 */
export function commentRefusal(error: unknown, httpStatus: number | undefined): string {
  if (!httpStatus) return 'the service is unreachable';
  const message =
    error !== null && typeof error === 'object' && 'message' in error ? error.message : undefined;
  return typeof message === 'string' && message.trim()
    ? `${httpStatus} ${message}`
    : `${httpStatus}`;
}

/** Why a comment write's run failed ({@link commentRefusal}). */
export function commentRunRefusal(error: unknown): string {
  return error instanceof QitsApiError
    ? commentRefusal(error.error, error.status)
    : commentRefusal(undefined, undefined);
}

/**
 * `thread` with `comment` in it: in place of the one with its id, else last. Unchanged while it
 * is not read.
 */
export function withComment(
  thread: WorkThread | undefined,
  comment: CommentEntry,
): WorkThread | undefined {
  if (!thread) return thread;
  const entries = thread.entries ?? [];
  const known = entries.some((e) => e.comment?.id === comment.id);
  return {
    ...thread,
    entries: known
      ? entries.map((e) => (e.comment?.id === comment.id ? { ...e, comment } : e))
      : [...entries, { comment }],
  };
}

/** `thread` without the comment `commentId` (qits-3087). Unchanged while it is not read. */
export function withoutComment(
  thread: WorkThread | undefined,
  commentId: string,
): WorkThread | undefined {
  if (!thread) return thread;
  return { ...thread, entries: (thread.entries ?? []).filter((e) => e.comment?.id !== commentId) };
}

/**
 * `EDIT_WORK_COMMENT`'s params: a JSON merge patch of the body alone, sent as plain
 * `application/json` as the old UI sent it: the door reads either spelling, and the golden master
 * records that one.
 */
export function editCommentParams(qualifiedId: string, commentId: string, body: string) {
  return {
    path: { qualifiedId, commentId },
    body: { body },
    headers: { 'Content-Type': 'application/json' },
  };
}

/**
 * An epic's or a ticket's figures and attachments: each id, mapped to where the browser loads it,
 * qits-projects' `/work/{qualifiedId}/attachments/{id}/content` door (`apiOrigin` is
 * qits-projects' API origin). {@link figureAddress} looks a page's address up in it.
 */
export function figuresOf(
  apiOrigin: string,
  qualifiedId: string,
  assets: readonly (Pick<DossierAsset, 'id'> & Partial<DossierAsset>)[],
): Readonly<Record<string, string>> {
  const work = `${apiOrigin}/projects/api/work/${encodeURIComponent(qualifiedId)}`;
  return Object.fromEntries(
    assets.flatMap((a) =>
      a.id ? [[a.id, `${work}/attachments/${encodeURIComponent(a.id)}/content`]] : [],
    ),
  );
}

/**
 * The addresses a dossier page names a figure or attachment with, its id captured (qits-5256,
 * qits-5883): the old `/epics/{epicId}/dossier-assets/{id}/content`, which stored pages keep for
 * good, `/projects/api/work/{qualifiedId}/dossier-assets/{id}/content`, and
 * `/projects/api/work/{qualifiedId}/attachments/{id}/content`, each with a scheme and host or
 * without.
 */
const FIGURE_ADDRESS =
  /^(?:\/epics\/[^/?#\\]+\/dossier-assets|(?:https?:\/\/[^/?#\\]+)?\/projects\/api\/work\/[^/?#\\]+\/(?:dossier-assets|attachments))\/([^/?#\\]+)\/content$/;

/**
 * Where the image a dossier page names by `url` loads from: a figure of `figures`
 * ({@link figuresOf}) from its served address, whichever way the page spells it; anything else,
 * an id that is not listed included, as written. Only the id is taken from `url`: its host and its
 * item are never used, so a figure named on another host still loads from qits-projects alone.
 */
export function figureAddress(figures: Readonly<Record<string, string>>, url: string): string {
  const id = FIGURE_ADDRESS.exec(url)?.[1];
  return id !== undefined && Object.hasOwn(figures, id) ? figures[id] : url;
}

/** What {@link detailState} reads of a resource. */
interface DetailRead {
  status(): string;
  hasValue(): boolean;
}

/**
 * The work item page's body state (qits-2146): loading until the item, its thread and the dossier
 * its archetype calls for (an epic's and a ticket's pages and figures) are read; any failed read
 * fails the whole body, as `WorkDetailStore`'s one read did.
 */
export function detailState(
  item: DetailRead & { value(): { readonly archetype?: string } | undefined },
  comments: DetailRead,
  pages: DetailRead,
  assets: DetailRead,
): LoadState {
  const archetype = item.hasValue() ? item.value()?.archetype : undefined;
  const reads = [
    item,
    comments,
    ...(archetype === 'EPIC' || archetype === 'TICKET' ? [pages, assets] : []),
  ].map((read) => loadState(read));
  if (reads.includes('error')) return 'error';
  return reads.every((state) => state === 'loaded') ? 'loaded' : 'loading';
}
