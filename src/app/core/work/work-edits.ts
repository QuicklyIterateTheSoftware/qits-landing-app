import type { EntityTransition, WorkPatch, WorkTag } from '../../api/projects';
import type { ArchetypeEntry } from './archetypes.consumes';
import {
  assigneeOf,
  expectedAssignee,
  sameAssignee,
  statedAssignee,
  type Assignee,
} from './assignees';
import type { ReshapeSource } from './work-edits.consumes';

/**
 * The requests of the changes a person makes on a work item's page (qits-3087, ported from
 * qits-projects-frontend's entity page), built here for the page's patterns and for
 * `work-edits.operations.pact.spec.ts` alike, and the rules they follow.
 */

/** The tag that keeps agents off an item: a person does it and moves its status (qits-634). */
export const RESERVED_FOR_HUMAN = 'RESERVED_FOR_HUMAN';

/** What Reserve's tooltip says the tag means. */
export const RESERVE_TITLE =
  'Reserved for a person: an agent cannot complete this work, so a person does it and moves its ' +
  'status by hand. No agent is dispatched onto it.';

/** Whether `tags` hold {@link RESERVED_FOR_HUMAN}. */
export function isReserved(tags: readonly string[] | null | undefined): boolean {
  return !!tags?.includes(RESERVED_FOR_HUMAN);
}

/** Block (a reason, required) or Unblock (a note, optional): a blank reason is not sent. */
export function blockParams(qualifiedId: string, blocked: boolean, reason: string) {
  const trimmed = reason.trim();
  return {
    path: { qualifiedId },
    body: trimmed ? { blocked, reason: trimmed } : { blocked },
  };
}

/**
 * Reserve for a person, or not: the whole tag set, the item's other tags kept as they are and
 * only {@link RESERVED_FOR_HUMAN} added or taken out.
 */
export function reserveParams(
  qualifiedId: string,
  tags: readonly string[] | null | undefined,
  reserve: boolean,
) {
  const others = (tags ?? []).filter((tag) => tag !== RESERVED_FOR_HUMAN);
  const next = reserve ? [...others, RESERVED_FOR_HUMAN] : others;
  return {
    path: { qualifiedId },
    body: { tags: next as WorkTag[] },
    // The merge patch as plain JSON, which the door reads the same and the pact can state.
    headers: { 'Content-Type': 'application/json' },
  };
}

/** The fields Edit shows. A ticket's impetus and type; an epic's or a ticket's assignee. */
export interface EditFields {
  readonly title: string;
  readonly description: string;
  readonly impetus: string;
  readonly ticketType: string;
  /** Who holds it; null for nobody. */
  readonly assignee: Assignee | null;
}

/** The fields as the page read them. */
export interface EditBefore extends EditFields {
  /** Whether the service takes a holder by type and id (`takesAssigneeId`). */
  readonly assigneeById: boolean;
}

/** Which fields Edit shows for `archetype`. */
export function editableFields(archetype: string | undefined) {
  return {
    ticket: archetype === 'TICKET',
    assignee: archetype === 'TICKET' || archetype === 'EPIC',
  };
}

/** What Edit sends: the changed fields only; an emptied clearable field is `null`. */
export type WorkFieldsPatch = {
  title?: string;
  description?: string | null;
  impetus?: string | null;
  ticketType?: string;
  assignee?: string | null;
  assigneeType?: string;
  assigneeId?: string;
  expectedAssignee?: string;
  expectedAssigneeId?: string | null;
};

/**
 * The merge patch of `draft` against `before`, for `archetype`: only what changed travels, so an
 * edit never rewrites a field somebody else changed meanwhile. A blank description or impetus, and
 * nobody as the assignee, clears it (`null`); the title and a ticket's type cannot be cleared. A
 * holder goes out as its type and id (qits-5034), with the one it replaces (qits-5133), so a change
 * made meanwhile is refused and not overwritten. Empty when nothing changed.
 */
export function editPatch(
  archetype: string | undefined,
  before: EditBefore,
  draft: EditFields,
): WorkFieldsPatch {
  const shown = editableFields(archetype);
  const patch: WorkFieldsPatch = {};
  const title = draft.title.trim();
  if (title && title !== before.title.trim()) patch.title = title;
  const cleared = (value: string) => value.trim() || null;
  if (cleared(draft.description) !== cleared(before.description)) {
    patch.description = cleared(draft.description);
  }
  if (shown.ticket) {
    if (cleared(draft.impetus) !== cleared(before.impetus)) patch.impetus = cleared(draft.impetus);
    if (draft.ticketType && draft.ticketType !== before.ticketType) {
      patch.ticketType = draft.ticketType;
    }
  }
  const byId = before.assigneeById;
  if (shown.assignee && !sameAssignee(draft.assignee, before.assignee, byId)) {
    Object.assign(
      patch,
      draft.assignee ? statedAssignee(draft.assignee, byId) : { assignee: null },
      // A service from before the ids does not know the member.
      byId ? expectedAssignee(before.assignee) : {},
    );
  }
  return patch;
}

/** Why Edit cannot save `draft` yet, or null: a title, and a ticket's impetus, are required. */
export function editProblem(archetype: string | undefined, draft: EditFields): string | null {
  if (!draft.title.trim()) return 'A title is required.';
  if (editableFields(archetype).ticket && !draft.impetus.trim()) {
    return 'A ticket needs its impetus.';
  }
  return null;
}

/**
 * What says that a person means to take the item from its holder (qits-5133): `body` states who
 * holds it now, and does not keep that holder. Nothing for an item nobody holds.
 */
const overwriting = (body: Partial<Record<string, unknown>>) =>
  body['expectedAssignee'] || body['expectedAssigneeId']
    ? { query: { overwriteAssignee: true } }
    : {};

/**
 * Edit's params: the item and the patch, sent as plain JSON (the API reads it the same). A patch
 * states the present holder only when it changes the assignee.
 */
export function editParams(qualifiedId: string, patch: WorkFieldsPatch) {
  return {
    path: { qualifiedId },
    ...overwriting(patch),
    body: patch as WorkPatch,
    headers: { 'Content-Type': 'application/json' },
  };
}

/** Supersede an epic: the `SUPERSEDED` operation on the status door. */
export function supersedeParams(qualifiedId: string) {
  return { path: { qualifiedId }, body: { target: 'SUPERSEDED' } };
}

/**
 * The registry's property names: the field an item is read with, the one a restatement spells it as
 * (`supersededBy` takes a qualified id, `repositoryId` a repository's name) and its word.
 */
const RESTATED: readonly (readonly [string, keyof ReshapeSource, string, string])[] = [
  ['TITLE', 'title', 'title', 'title'],
  ['DESCRIPTION', 'description', 'description', 'description'],
  ['STATUS', 'status', 'status', 'status'],
  ['TICKET_TYPE', 'ticketType', 'ticketType', 'type'],
  ['IMPETUS', 'impetus', 'impetus', 'impetus'],
  ['ASSIGNEE', 'assignee', 'assignee', 'assignee'],
  ['SUPERSEDED_BY', 'supersededByQualifiedId', 'supersededBy', 'successor'],
  ['REPOSITORY_ID', 'repositoryName', 'repositoryId', 'repository'],
  ['IMPLEMENTED_AT', 'implementedAt', 'implementedAt', 'implemented time'],
  ['ACCEPTANCE_CRITERIA', 'acceptanceCriteria', 'acceptanceCriteria', 'acceptance criteria'],
];

/** A Reshape's request, and what it leaves behind. */
export interface Reshape {
  /** `PUT /work/{qualifiedId}`'s body: the item's whole state afterwards. */
  readonly body: Record<string, unknown>;
  /** What the item holds that the new archetype does not permit: lost by the reshape. */
  readonly lost: readonly string[];
  /** What the new archetype requires that the item does not hold: the reshape cannot be sent. */
  readonly missing: readonly string[];
}

const held = (value: unknown) =>
  value !== null &&
  value !== undefined &&
  value !== '' &&
  !(Array.isArray(value) && value.length === 0);

/**
 * The restatement of `source` as `target` under `parent` (null: a root). `PUT /work/{qualifiedId}`
 * clears every property it does not name, so every property the item holds and `target` permits
 * is carried as it is; one it does not permit is left out and listed as `lost`. A ticket's type
 * the item does not have yet is `ticketType`. Its outcome (a dropped item's) is carried as it is.
 * `membership` is sent only for a parent: no membership is a root. A held item's holder is stated as
 * read (qits-5133): the reshape may clear it, and one that changed meanwhile is refused.
 */
export function reshapeBody(
  source: ReshapeSource,
  target: ArchetypeEntry,
  parent: string | null,
  ticketType = 'BUG',
): Reshape {
  const permitted = new Set(target.permitted ?? []);
  const body: Record<string, unknown> = { archetype: target.archetype };
  if (parent) body['membership'] = { parent };
  const lost: string[] = [];
  for (const [property, read, field, label] of RESTATED) {
    const value = source[read];
    if (!held(value)) continue;
    if (permitted.has(property as never)) body[field] = value;
    else lost.push(label);
  }
  // The holder by id too: its name alone may be another agent's by now (qits-5034).
  const holder = assigneeOf(source);
  if (held(body['assignee']) && holder) Object.assign(body, statedAssignee(holder, true));
  if (holder) Object.assign(body, expectedAssignee(holder));
  if (permitted.has('TICKET_TYPE') && !held(body['ticketType'])) body['ticketType'] = ticketType;
  if (held(source.outcome)) body['outcome'] = source.outcome;
  const missing = (target.requiredOnTransition ?? []).flatMap((property) => {
    const restated = RESTATED.find(([name]) => name === property);
    return restated && !held(body[restated[2]]) ? [restated[3]] : [];
  });
  return { body, lost, missing };
}

/** Reshape's params: the item and its restatement, which keeps the holder or clears it. */
export function reshapeParams(qualifiedId: string, body: Record<string, unknown>) {
  const clears = !held(body['assignee']);
  return {
    path: { qualifiedId },
    ...(clears ? overwriting(body) : {}),
    body: body as EntityTransition,
  };
}

/** The archetypes an item can be reshaped into: every one with a lifecycle of work (not ISSUE). */
export function reshapeTargets(registry: readonly ArchetypeEntry[]): readonly ArchetypeEntry[] {
  return registry.filter((entry) => !!entry.archetype && entry.archetype !== 'ISSUE');
}

/** One item a reshaped item may hang under. */
export interface ParentChoice {
  readonly qualifiedId: string;
  readonly title: string;
}

/** An item of the project's work, as Reshape reads it. */
export interface WorkRow {
  readonly qualifiedId?: string | null;
  readonly title?: string;
  readonly archetype?: string;
  readonly status?: string;
  readonly parentQualifiedId?: string | null;
}

/**
 * Who may hold an item of `target`: an open item (not DONE or DROPPED) of a strictly shallower
 * archetype (the registry's `depth`: an epic may hold a feature or a task, a feature a task), never
 * the item itself or one under it.
 */
export function legalParents(
  rows: readonly WorkRow[],
  registry: readonly ArchetypeEntry[],
  target: ArchetypeEntry,
  self: string,
): readonly ParentChoice[] {
  const depth = new Map(registry.map((entry) => [entry.archetype, entry.depth ?? 0]));
  const targetDepth = target.depth ?? 0;
  const parentOf = new Map(rows.map((row) => [row.qualifiedId, row.parentQualifiedId ?? null]));
  const under = (id: string | undefined) => {
    for (let at = id ?? null, hops = 0; at && hops < 50; at = parentOf.get(at) ?? null, hops++) {
      if (at === self) return true;
    }
    return false;
  };
  return rows.flatMap((row) => {
    if (!row.qualifiedId || !row.archetype || under(row.qualifiedId)) return [];
    if (row.status === 'DONE' || row.status === 'DROPPED') return [];
    const rowDepth = depth.get(row.archetype as never);
    if (rowDepth === undefined || rowDepth >= targetDepth) return [];
    return [{ qualifiedId: row.qualifiedId, title: row.title ?? '' }];
  });
}

/** Delete an item. */
export function deleteParams(qualifiedId: string) {
  return { path: { qualifiedId } };
}

/** Delete one comment of an item's thread. */
export function deleteCommentParams(qualifiedId: string, commentId: string) {
  return { path: { qualifiedId, commentId } };
}

/** Add a page to an item's dossier: its title, and its body (may be empty). */
export function addPageParams(qualifiedId: string, title: string, body: string) {
  return { path: { qualifiedId }, body: { title: title.trim(), body } };
}

/** One dossier page as read, and as its editor holds it. */
export interface PageDraft {
  readonly title: string;
  readonly body: string;
}

/**
 * Rewrite a dossier page: the title and the body only where they changed, always with the version
 * read (a stale one is a 409, never a merge).
 */
export function editPageParams(
  qualifiedId: string,
  page: string,
  before: PageDraft,
  draft: PageDraft,
  version: number,
) {
  const title = draft.title.trim();
  return {
    path: { qualifiedId, page },
    body: {
      ...(title && title !== before.title ? { title } : {}),
      ...(draft.body !== before.body ? { body: draft.body } : {}),
      version,
    },
  };
}

/** Move a dossier page to `position` (0 is first). */
export function movePageParams(qualifiedId: string, page: string, position: number) {
  return { path: { qualifiedId, page }, body: { position } };
}

/** Remove a page from the dossier. */
export function deletePageParams(qualifiedId: string, page: string) {
  return { path: { qualifiedId, page } };
}
