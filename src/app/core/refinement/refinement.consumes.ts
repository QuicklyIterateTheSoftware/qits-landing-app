import type { Consumed } from '@qits/angular';
import type {
  GetProjectsApiProjectsByProjectIdRefinementsResponses,
  GetProjectsApiRefinementsByIdPromptAttachmentsResponses,
  GetProjectsApiRefinementsByIdPromptDraftResponses,
  GetRefinementDesignResponses,
  GetWorkRefinementResponses,
  ListRefinementDesignsResponses,
  PutProjectsApiRefinementsByIdPromptAttachmentsByAttachmentIdResponses,
  PutProjectsApiRefinementsByIdPromptDraftResponses,
  UpdateRefinementDesignResponses,
} from '../../api/projects';

/**
 * What the refinement room reads from qits-projects (qits-3086, ported from qits-projects-frontend's
 * refinement room). Each operation passes its list to `consume(...)`, so it cannot read any other
 * field, and its pact spec passes the same list as `consumes`. To read another field, add it here.
 */

/** Nothing: the status only (a 201 or 204, and every refusal). */
export const NOTHING = [] as const;

/** The room fields the page shows and acts on: the session's state and where its desk answers. */
const ROOM = [
  'refinement.id',
  'refinement.entityId',
  'refinement.runtimeStatus',
  'refinement.runtimeError',
  'refinement.agentActivity',
  'refinement.commandId',
  'refinement.deskStatus',
  'refinement.deskDetail',
  'refinement.deskBase',
] as const;

/** `WORK_REFINEMENT`: the item's room, or `refinement: null` when it has none. */
export const GET_WORK_REFINEMENT = ROOM;

/** `OPEN_WORK_REFINEMENT`: the room opened (or found), cut the same way. */
export const OPEN_WORK_REFINEMENT = ROOM;

/** `ENSURE_REFINEMENT` and `STOP_REFINEMENT`: the room after the session was asked for or stopped. */
export const REFINEMENT_SESSION = ROOM;

/** One room, cut to what the page reads. `refinement` is null when the item has none. */
export type RefinementRoom = NonNullable<
  Consumed<GetWorkRefinementResponses[200], typeof GET_WORK_REFINEMENT>['refinement']
>;

/** `PROJECT_REFINEMENTS`: the project's open rooms, for the room's peers. */
export const LIST_PROJECT_REFINEMENTS = [
  'refinements[].id',
  'refinements[].entityId',
  'refinements[].runtimeStatus',
  'refinements[].agentActivity',
] as const;

/** One peer room. */
export type PeerRoom = NonNullable<
  Consumed<
    GetProjectsApiProjectsByProjectIdRefinementsResponses[200],
    typeof LIST_PROJECT_REFINEMENTS
  >['refinements']
>[number];

/** `DISCARD_REFINEMENT`: whether the teardown went through. */
export const DISCARD_REFINEMENT = ['success'] as const;

/** `REFINEMENT_DESIGNS`: the designs, without their documents. */
export const LIST_REFINEMENT_DESIGNS = [
  'designs[].id',
  'designs[].title',
  'designs[].inUse',
  'designs[].sourceRoute',
  'designs[].htmlBytes',
  'designs[].truncated',
  'designs[].version',
  'designs[].updatedAt',
] as const;

/** One design of the list. */
export type DesignRow = NonNullable<
  Consumed<ListRefinementDesignsResponses[200], typeof LIST_REFINEMENT_DESIGNS>['designs']
>[number];

/** `REFINEMENT_DESIGN`: one design with its document, and the version a rewrite names. */
export const GET_REFINEMENT_DESIGN = ['id', 'title', 'version', 'html'] as const;

/** One design opened. */
export type OpenedDesign = Consumed<
  GetRefinementDesignResponses[200],
  typeof GET_REFINEMENT_DESIGN
>;

/** `UPDATE_DESIGN`: the rewritten design's new version. */
export const UPDATE_DESIGN = ['id', 'version'] as const;

/** A rewrite's answer. */
export type UpdatedDesign = Consumed<UpdateRefinementDesignResponses[200], typeof UPDATE_DESIGN>;

/** `REFINEMENT_PROMPT_DRAFT`: the saved prompt and when it was saved. */
export const GET_REFINEMENT_PROMPT_DRAFT = [
  'draft.content',
  'draft.serializedPrompt',
  'draft.updatedAt',
] as const;

/** The saved draft. */
export type RoomDraft = Consumed<
  GetProjectsApiRefinementsByIdPromptDraftResponses[200],
  typeof GET_REFINEMENT_PROMPT_DRAFT
>['draft'];

/** `SAVE_PROMPT_DRAFT`: when the draft was saved. */
export const SAVE_PROMPT_DRAFT = ['draft.updatedAt'] as const;

/** A save's answer. */
export type SavedRoomDraft = Consumed<
  PutProjectsApiRefinementsByIdPromptDraftResponses[200],
  typeof SAVE_PROMPT_DRAFT
>;

/** `REFINEMENT_ATTACHMENTS`: the room's images, each with its bytes. */
export const LIST_REFINEMENT_ATTACHMENTS = [
  'attachments[].id',
  'attachments[].mimeType',
  'attachments[].label',
  'attachments[].source',
  'attachments[].inUse',
  'attachments[].dataBase64',
] as const;

/** The room's images, as their read answers them. */
export type RoomImages = Consumed<
  GetProjectsApiRefinementsByIdPromptAttachmentsResponses[200],
  typeof LIST_REFINEMENT_ATTACHMENTS
>;

/** One image of the room. */
export type RoomAttachment = NonNullable<RoomImages['attachments']>[number];

/** `REPLACE_ATTACHMENT`: the replaced image's id. */
export const REPLACE_ATTACHMENT = ['id'] as const;

/** A replace's answer. */
export type ReplacedAttachment = Consumed<
  PutProjectsApiRefinementsByIdPromptAttachmentsByAttachmentIdResponses[200],
  typeof REPLACE_ATTACHMENT
>;
