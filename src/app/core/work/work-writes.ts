import { QitsApiError } from '@qits/angular';
import type { ReorderAnchor } from '$core/reorder/reorder-anchor';
import { expectedAssignee, isNewAgent, statedAssignee, type Assignee } from './assignees';
import type { NeedDraft } from './work-needs';
import { workersRefusal } from './workers';

/**
 * The requests of qits-projects' work writes outside a move (epic qits-888; `work-writes.operations.ts`,
 * qits-2146), built here for the pages and for the pact spec alike, and how a refusal reads.
 */

/** The archetypes an idea can inspire: every archetype (qits-1792). */
export const INSPIRABLE = ['EPIC', 'TICKET', 'FEATURE', 'TASK'] as const;

export type InspirableArchetype = (typeof INSPIRABLE)[number];

/** Whether an item of `archetype` can name an idea as its inspiration. */
export function inspirable(archetype: string | undefined): archetype is InspirableArchetype {
  return (INSPIRABLE as readonly (string | undefined)[]).includes(archetype);
}

/** The archetypes the create form files as a new root of a project. */
export const ROOT = ['EPIC', 'TICKET'] as const;

export type RootArchetype = (typeof ROOT)[number];

/** Whether `archetype` is one the create form can file as a root. */
export function isRoot(archetype: string | undefined): archetype is RootArchetype {
  return (ROOT as readonly (string | undefined)[]).includes(archetype);
}

/** A ticket's kinds a person files (MAINTENANCE is the platform's own). */
export const TICKET_TYPES = ['BUG', 'IMPROVEMENT'] as const;

/** `value` as one of the {@link TICKET_TYPES}, ignoring case; undefined when it is none. */
export function ticketTypeOf(
  value: string | null | undefined,
): (typeof TICKET_TYPES)[number] | undefined {
  const upper = value?.trim().toUpperCase();
  return TICKET_TYPES.find((type) => type === upper);
}

/** A new root item of a project, as the create form fills it. */
export interface WorkDraft {
  readonly archetype: RootArchetype;
  /** The project's slug. */
  readonly project: string;
  readonly title: string;
  readonly description?: string;
  /** A ticket's kind and why it came about (required for a ticket). */
  readonly ticketType?: string;
  readonly impetus?: string;
  /** Who is on it (an epic's or a ticket's, qits-3087). */
  readonly assignee?: Assignee | null;
  /** The idea inspiring it. */
  readonly inspiredBy?: string;
  /**
   * A ticket's error issue (qits-2538): the qits-observability fingerprint it was made from. Sent
   * for a ticket only (the service refuses it on any other archetype).
   */
  readonly errorIssue?: string;
}

/**
 * Where a dragged item now sits among its siblings: directly above one (`above`), or, dropped last,
 * directly below one (`below`). Exactly one of the two.
 */
export type WorkAnchor = ReorderAnchor;

/** What a write answered: the value, or why not, for a person. */
export type WorkWriteOutcome<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly refusal: string };

/** The service's `message` as it is, else the status, else "unreachable". */
export function workWriteRefusal(error: unknown, httpStatus: number | undefined): string {
  const message =
    error !== null && typeof error === 'object' && 'message' in error ? error.message : undefined;
  if (typeof message === 'string' && message.trim()) return message;
  return httpStatus
    ? `The service refused it (HTTP ${httpStatus}).`
    : 'The service is unreachable.';
}

/** Why a write's run failed ({@link workWriteRefusal}): its `QitsApiError`, else unreachable. */
export function workWriteRunRefusal(error: unknown): string {
  return error instanceof QitsApiError
    ? workWriteRefusal(error.error, error.status)
    : workWriteRefusal(undefined, undefined);
}

/**
 * Whether a write was refused because another user or agent holds the item than the page showed
 * (qits-5133): the refusal's `error` says so.
 */
export function assigneeMoved(error: unknown): boolean {
  if (!(error instanceof QitsApiError) || error.status !== 409) return false;
  const { error: name } = (error.error ?? {}) as { readonly error?: unknown };
  return name === 'ASSIGNEE_CHANGED' || name === 'ASSIGNEE_HELD';
}

/** What a person reads then. The service's text is about the request, which they never see. */
const ASSIGNEE_MOVED =
  'The assignee was changed meanwhile, so nothing was saved. Close this form and open it again to ' +
  'see who holds it now.';

/**
 * Why a write was refused for its assignee, to show next to that field (qits-5034): another holder
 * than the page showed, or, in the service's words, a 400 that names nobody or a 503 when the names
 * could not be checked. Null for any other failure. The service's text says "assignee" in each.
 */
export function assigneeRefusal(error: unknown): string | null {
  if (assigneeMoved(error)) return ASSIGNEE_MOVED;
  if (!(error instanceof QitsApiError) || (error.status !== 400 && error.status !== 503)) {
    return null;
  }
  const refusal = workWriteRunRefusal(error);
  return /\bassignee/i.test(refusal) ? refusal : null;
}

/**
 * Why starting a new worker together with an item was refused, to show next to the Assignee field
 * (qits-5414): another holder than the page showed, or the worker-creation refusal (no room,
 * capacity unknown, workers off, forbidden, etc.).
 */
export function newWorkerRefusal(error: unknown): string {
  if (assigneeMoved(error)) return ASSIGNEE_MOVED;
  const refusal = workersRefusal('create', error);
  return refusal.detail ? `${refusal.text} ${refusal.detail}` : refusal.text;
}

/**
 * `WORKER_CREATE` params to start a new worker together with `item` (qits-5414), stating who the
 * person saw holding the item so it is never taken from an unseen holder.
 */
export function assignToNewWorkerParams(
  item: string,
  requestKey: string,
  shown: Assignee | null = null,
) {
  return {
    body: {
      requestKey,
      item,
      ...expectedAssignee(shown),
      ...(shown ? { overwriteAssignee: true } : {}),
    },
  };
}

/**
 * `CREATE_WORK`'s params: a root epic or ticket of a project, with the idea inspiring it when the
 * form was opened from an idea. Blank optional fields are not sent; a ticket's type, impetus and
 * error issue (qits-2538) only for a ticket. The assignee (qits-3087) goes with either, except
 * `NEW_AGENT` which is assigned by `WORKER_CREATE` once the item exists (qits-5414).
 */
export function createWorkParams(draft: WorkDraft) {
  const optional = (value: string | undefined) => value?.trim() || undefined;
  const fields = {
    description: optional(draft.description),
    ticketType: draft.archetype === 'TICKET' ? optional(draft.ticketType) : undefined,
    impetus: draft.archetype === 'TICKET' ? optional(draft.impetus) : undefined,
    ...(draft.assignee && !isNewAgent(draft.assignee) ? statedAssignee(draft.assignee) : {}),
    inspiredBy: optional(draft.inspiredBy),
    errorIssue: draft.archetype === 'TICKET' ? optional(draft.errorIssue) : undefined,
  };
  return {
    body: {
      archetype: draft.archetype,
      project: draft.project,
      title: draft.title.trim(),
      ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)),
    },
  };
}

/**
 * `SET_WORK_NEEDS`' params: what `qualifiedId` waits for (epic qits-1899), the whole list (`[]`
 * clears it), sent as plain `application/json`, as the recorded patches are: the door reads either
 * spelling of a merge patch.
 */
export function needsParams(qualifiedId: string, needs: readonly NeedDraft[]) {
  return {
    path: { qualifiedId },
    body: { needs: [...needs] },
    headers: { 'Content-Type': 'application/json' },
  };
}

/** `REPRIORITIZE_WORK`'s params: `qualifiedId` directly above or below a sibling (qits-753). */
export function reprioritizeParams(qualifiedId: string, anchor: WorkAnchor) {
  return { path: { qualifiedId }, body: anchor };
}
