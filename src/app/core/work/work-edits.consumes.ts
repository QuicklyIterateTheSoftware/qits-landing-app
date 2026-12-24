import type {
  CreateWorkDossierPageResponses,
  GetWorkResponses,
  PatchWorkResponses,
  PutWorkDossierPageResponses,
  PutWorkResponses,
  SetWorkBlockedResponses,
  SetWorkStatusResponses,
} from '../../api/projects';
import type { Consumed } from '@qits/angular';

/**
 * What the work item page reads of qits-projects' answers to the changes a person makes on an item
 * (qits-3087, ported from qits-projects-frontend's entity page): `work-edits.operations.ts`
 * declares these lists as its operations' `consumes`, and its pact spec binds exactly these fields.
 * A write whose answer is read again anyway reads only what says it took.
 */

/** Block or Unblock: whether the item is blocked now. */
export const SET_WORK_BLOCKED = ['block.blocked'] as const;

/** Edit (a merge patch of the changed fields): the item it wrote. */
export const PATCH_WORK_FIELDS = ['qualifiedId'] as const;

/** Reserve for a person, or not (a merge patch of `tags`): the tags it holds now. */
export const PATCH_WORK_TAGS = ['tags'] as const;

export type PatchedTags = Consumed<PatchWorkResponses[200], typeof PATCH_WORK_TAGS>;

/**
 * Reshape: the item whole, as `PUT /work/{qualifiedId}` restates it (an absent property is
 * cleared), read on the press so the restatement carries what the item holds right then.
 */
export const RESHAPE_SOURCE = [
  'archetype',
  'title',
  'description',
  'status',
  'ticketType',
  'impetus',
  'assignee',
  'assigneeType',
  'assigneeId',
  'supersededByQualifiedId',
  'outcome',
  'repositoryName',
  'implementedAt',
  'acceptanceCriteria',
] as const;

export type ReshapeSource = Consumed<GetWorkResponses[200], typeof RESHAPE_SOURCE>;

/** Reshape's answer: the item as written, of the archetype it is now. */
export const PUT_WORK = ['qualifiedId', 'archetype'] as const;

export type ReshapedWork = Consumed<PutWorkResponses[200], typeof PUT_WORK>;

/** Supersede (an epic's `SUPERSEDED` move): the successor draft it spawned. */
export const SUPERSEDE_WORK = ['status', 'supersededByQualifiedId'] as const;

export type SupersededWork = Consumed<SetWorkStatusResponses[200], typeof SUPERSEDE_WORK>;

/** Block's answer, cut to what the page reads. */
export type WorkBlock = Consumed<SetWorkBlockedResponses[200], typeof SET_WORK_BLOCKED>;

/** A dossier page added: its slug, which addresses it from then on. */
export const CREATE_DOSSIER_PAGE = ['slug'] as const;

export type CreatedDossierPage = Consumed<
  CreateWorkDossierPageResponses[201],
  typeof CREATE_DOSSIER_PAGE
>;

/** A dossier page rewritten or moved: its version now. */
export const WRITE_DOSSIER_PAGE = ['version'] as const;

export type WrittenDossierPage = Consumed<
  PutWorkDossierPageResponses[200],
  typeof WRITE_DOSSIER_PAGE
>;

/** A refusal's sentence (a 400 naming the rule, a 409 a freeze or a stale version). */
export const WORK_EDIT_REFUSAL = ['message'] as const;
