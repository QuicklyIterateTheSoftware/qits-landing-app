import { NOTHING, qitsOperation } from '@qits/angular';
import {
  createWorkDossierPage,
  deleteWork,
  deleteWorkComment,
  deleteWorkDossierPage,
  getWork,
  moveWorkDossierPage,
  patchWork,
  putWork,
  putWorkDossierPage,
  setWorkBlocked,
  setWorkStatus,
} from '../../api/projects';
import {
  CREATE_DOSSIER_PAGE,
  PATCH_WORK_FIELDS,
  PATCH_WORK_TAGS,
  PUT_WORK,
  RESHAPE_SOURCE as RESHAPE_SOURCE_PATHS,
  SET_WORK_BLOCKED,
  SUPERSEDE_WORK as SUPERSEDE_WORK_PATHS,
  WORK_EDIT_REFUSAL,
  WRITE_DOSSIER_PAGE,
} from './work-edits.consumes';

/**
 * The changes a person makes on a work item's page (qits-3087, ported from qits-projects-frontend's
 * entity page), declared as operations for `qitsMutation`; `work-edits.operations.pact.spec.ts`
 * binds each with the same provider, operationId and `consumes`, except `SUPERSEDE_WORK`, which no
 * recording holds (see there). The requests are built by `work-edits.ts`.
 */

/** Block (a reason required) or Unblock (`setWorkBlocked`). */
export const BLOCK_WORK = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'setWorkBlocked',
  method: 'POST',
  call: setWorkBlocked,
  consumes: SET_WORK_BLOCKED,
  errorConsumes: WORK_EDIT_REFUSAL,
});

/** Edit: the changed fields as a merge patch (`patchWork`); `null` clears one. */
export const EDIT_WORK = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'patchWork',
  method: 'PATCH',
  call: patchWork,
  consumes: PATCH_WORK_FIELDS,
  errorConsumes: WORK_EDIT_REFUSAL,
});

/** Reserve for a person, or not: the whole tag set as a merge patch of `tags` (`patchWork`). */
export const RESERVE_WORK = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'patchWork',
  method: 'PATCH',
  call: patchWork,
  consumes: PATCH_WORK_TAGS,
  errorConsumes: WORK_EDIT_REFUSAL,
});

/** Reshape's read of the item whole, on the press (`getWork`). */
export const RESHAPE_SOURCE = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'getWork',
  method: 'GET',
  call: getWork,
  consumes: RESHAPE_SOURCE_PATHS,
});

/** Reshape: the item restated whole, as another archetype or under another parent (`putWork`). */
export const RESHAPE_WORK = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'putWork',
  method: 'PUT',
  call: putWork,
  consumes: PUT_WORK,
  errorConsumes: WORK_EDIT_REFUSAL,
});

/**
 * Supersede an epic (`setWorkStatus` with the `SUPERSEDED` operation): it lands DROPPED, pointing
 * at the successor draft it spawned (`supersededByQualifiedId`). Not pacted: qits-projects records no
 * supersede.
 */
export const SUPERSEDE_WORK = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'setWorkStatus',
  method: 'POST',
  call: setWorkStatus,
  consumes: SUPERSEDE_WORK_PATHS,
  errorConsumes: WORK_EDIT_REFUSAL,
});

/** Delete an item and its subtree (`deleteWork`). Nothing of the answer is read. */
export const DELETE_WORK = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'deleteWork',
  method: 'DELETE',
  call: deleteWork,
  consumes: NOTHING,
  errorConsumes: WORK_EDIT_REFUSAL,
});

/** Delete one comment of the item's thread (`deleteWorkComment`). Nothing of it is read. */
export const DELETE_WORK_COMMENT = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'deleteWorkComment',
  method: 'DELETE',
  call: deleteWorkComment,
  consumes: NOTHING,
  errorConsumes: WORK_EDIT_REFUSAL,
});

/** Add a page to the item's dossier (`createWorkDossierPage`). */
export const ADD_DOSSIER_PAGE = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'createWorkDossierPage',
  method: 'POST',
  call: createWorkDossierPage,
  consumes: CREATE_DOSSIER_PAGE,
  errorConsumes: WORK_EDIT_REFUSAL,
});

/** Retitle or rewrite a dossier page against the version read (`putWorkDossierPage`). */
export const EDIT_DOSSIER_PAGE = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'putWorkDossierPage',
  method: 'PUT',
  call: putWorkDossierPage,
  consumes: WRITE_DOSSIER_PAGE,
  errorConsumes: WORK_EDIT_REFUSAL,
});

/** Move a dossier page to another position (`moveWorkDossierPage`). */
export const MOVE_DOSSIER_PAGE = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'moveWorkDossierPage',
  method: 'POST',
  call: moveWorkDossierPage,
  consumes: WRITE_DOSSIER_PAGE,
  errorConsumes: WORK_EDIT_REFUSAL,
});

/** Remove a page from the dossier (`deleteWorkDossierPage`). Nothing of the answer is read. */
export const DELETE_DOSSIER_PAGE = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'deleteWorkDossierPage',
  method: 'DELETE',
  call: deleteWorkDossierPage,
  consumes: NOTHING,
  errorConsumes: WORK_EDIT_REFUSAL,
});
