import { qitsOperation } from '@qits/angular';
import {
  addRefinementDesign,
  deleteProjectsApiRefinementsByIdPromptAttachmentsByAttachmentId,
  deleteProjectsApiRefinementsByIdPromptDraft,
  deleteRefinementDesign,
  discardRefinement,
  ensureRefinementSession,
  getProjectsApiProjectsByProjectIdRefinements,
  getProjectsApiRefinementsByIdPromptAttachments,
  getProjectsApiRefinementsByIdPromptDraft,
  getRefinementDesign,
  getWorkRefinement,
  listRefinementDesigns,
  postProjectsApiRefinementsByIdPromptAttachments,
  putProjectsApiRefinementsByIdPromptAttachmentsByAttachmentId,
  putProjectsApiRefinementsByIdPromptDraft,
  startWorkRefinement,
  stopRefinementSession,
  updateRefinementDesign,
} from '../../api/projects';
import {
  DISCARD_REFINEMENT,
  GET_REFINEMENT_DESIGN,
  GET_REFINEMENT_PROMPT_DRAFT,
  GET_WORK_REFINEMENT,
  LIST_PROJECT_REFINEMENTS,
  LIST_REFINEMENT_ATTACHMENTS,
  LIST_REFINEMENT_DESIGNS,
  NOTHING,
  OPEN_WORK_REFINEMENT,
  REFINEMENT_SESSION,
  REPLACE_ATTACHMENT,
  SAVE_PROMPT_DRAFT,
  UPDATE_DESIGN,
} from './refinement.consumes';

/**
 * qits-projects' refinement room (qits-3086, ported from qits-projects-frontend's room) declared as
 * operations: the room page and its patterns read through `qitsResource` and write through
 * `qitsMutation`; `refinement.operations.pact.spec.ts` binds each with the same provider,
 * operationId (the recording's name) and `consumes`. A room is a session of the project's front
 * desk, addressed by its row id; the item names it by qualified id.
 */

const PROVIDER = 'qits-projects-goservice';

/** The item's room, or `refinement: null` when it has none (never opens one). */
export const WORK_REFINEMENT = qitsOperation({
  provider: PROVIDER,
  operationId: 'getWorkRefinement',
  method: 'GET',
  call: getWorkRefinement,
  consumes: GET_WORK_REFINEMENT,
});

/**
 * Opens the item's room, or answers the one it has (find-or-create). Refused (409, with a
 * `message`) for an item past its first status, and beyond the project's room cap.
 */
export const START_WORK_REFINEMENT = qitsOperation({
  provider: PROVIDER,
  operationId: 'startWorkRefinement',
  method: 'POST',
  call: startWorkRefinement,
  consumes: OPEN_WORK_REFINEMENT,
});

/** The project's open rooms: the room's peers, with what their agents do. */
export const PROJECT_REFINEMENTS = qitsOperation({
  provider: PROVIDER,
  operationId: 'listProjectRefinements',
  method: 'GET',
  call: getProjectsApiProjectsByProjectIdRefinements,
  consumes: LIST_PROJECT_REFINEMENTS,
});

/** Asks for the room's session (the desk starts it); answers the room. */
export const ENSURE_REFINEMENT = qitsOperation({
  provider: PROVIDER,
  operationId: 'ensureRefinementSession',
  method: 'POST',
  call: ensureRefinementSession,
  consumes: REFINEMENT_SESSION,
});

/** Stops the room's session; the room, its draft and its designs stay. Answers the room. */
export const STOP_REFINEMENT = qitsOperation({
  provider: PROVIDER,
  operationId: 'stopRefinementSession',
  method: 'POST',
  call: stopRefinementSession,
  consumes: REFINEMENT_SESSION,
});

/** Tears the room down: session, draft, images and designs. The item stays where it is. */
export const DISCARD_ROOM = qitsOperation({
  provider: PROVIDER,
  operationId: 'discardRefinement',
  method: 'POST',
  call: discardRefinement,
  consumes: DISCARD_REFINEMENT,
});

/** The room's designs, without their documents. */
export const REFINEMENT_DESIGNS = qitsOperation({
  provider: PROVIDER,
  operationId: 'listRefinementDesigns',
  method: 'GET',
  call: listRefinementDesigns,
  consumes: LIST_REFINEMENT_DESIGNS,
});

/** One design with its document. */
export const REFINEMENT_DESIGN = qitsOperation({
  provider: PROVIDER,
  operationId: 'getRefinementDesign',
  method: 'GET',
  call: getRefinementDesign,
  consumes: GET_REFINEMENT_DESIGN,
});

/** Adds a design (a title and a whole HTML document); a 201, the list is read again. */
export const ADD_REFINEMENT_DESIGN = qitsOperation({
  provider: PROVIDER,
  operationId: 'addRefinementDesign',
  method: 'POST',
  call: addRefinementDesign,
  consumes: NOTHING,
});

/** Rewrites a design in place, from the version last read; an older version is refused. */
export const UPDATE_REFINEMENT_DESIGN = qitsOperation({
  provider: PROVIDER,
  operationId: 'updateRefinementDesign',
  method: 'PUT',
  call: updateRefinementDesign,
  consumes: UPDATE_DESIGN,
});

/** Deletes a design (204). */
export const DELETE_REFINEMENT_DESIGN = qitsOperation({
  provider: PROVIDER,
  operationId: 'deleteRefinementDesign',
  method: 'DELETE',
  call: deleteRefinementDesign,
  consumes: NOTHING,
});

/** The room's saved prompt draft; 404 is no draft. */
export const REFINEMENT_PROMPT_DRAFT = qitsOperation({
  provider: PROVIDER,
  operationId: 'getRefinementPromptDraft',
  method: 'GET',
  call: getProjectsApiRefinementsByIdPromptDraft,
  consumes: GET_REFINEMENT_PROMPT_DRAFT,
});

/** Saves the prompt draft (`content` well-formed JSON, `serializedPrompt` the text it sends). */
export const SAVE_REFINEMENT_PROMPT_DRAFT = qitsOperation({
  provider: PROVIDER,
  operationId: 'saveRefinementPromptDraft',
  method: 'PUT',
  call: putProjectsApiRefinementsByIdPromptDraft,
  consumes: SAVE_PROMPT_DRAFT,
});

/** Throws the prompt draft away (204). */
export const DELETE_REFINEMENT_PROMPT_DRAFT = qitsOperation({
  provider: PROVIDER,
  operationId: 'deleteRefinementPromptDraft',
  method: 'DELETE',
  call: deleteProjectsApiRefinementsByIdPromptDraft,
  consumes: NOTHING,
});

/** The room's images (pasted, uploaded, sketched), each with its bytes. */
export const REFINEMENT_ATTACHMENTS = qitsOperation({
  provider: PROVIDER,
  operationId: 'listRefinementPromptAttachments',
  method: 'GET',
  call: getProjectsApiRefinementsByIdPromptAttachments,
  consumes: LIST_REFINEMENT_ATTACHMENTS,
});

/** Adds an image (a label, its source and its bytes as base64); a 201, the list is read again. */
export const ADD_REFINEMENT_ATTACHMENT = qitsOperation({
  provider: PROVIDER,
  operationId: 'addRefinementPromptAttachment',
  method: 'POST',
  call: postProjectsApiRefinementsByIdPromptAttachments,
  consumes: NOTHING,
});

/** Replaces an image in place (a sketch saved again). */
export const REPLACE_REFINEMENT_ATTACHMENT = qitsOperation({
  provider: PROVIDER,
  operationId: 'replaceRefinementPromptAttachment',
  method: 'PUT',
  call: putProjectsApiRefinementsByIdPromptAttachmentsByAttachmentId,
  consumes: REPLACE_ATTACHMENT,
});

/** Deletes an image (204). */
export const DELETE_REFINEMENT_ATTACHMENT = qitsOperation({
  provider: PROVIDER,
  operationId: 'deleteRefinementPromptAttachment',
  method: 'DELETE',
  call: deleteProjectsApiRefinementsByIdPromptAttachmentsByAttachmentId,
  consumes: NOTHING,
});
