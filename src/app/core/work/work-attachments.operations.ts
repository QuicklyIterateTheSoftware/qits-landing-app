import { NOTHING, qitsOperation } from '@qits/angular';
import { addWorkAttachment, deleteWorkAttachment, listWorkAttachments } from '../../api/projects';
import {
  ADD_WORK_ATTACHMENT as ADD_WORK_ATTACHMENT_PATHS,
  LIST_WORK_ATTACHMENTS,
  WORK_ATTACHMENT_REFUSAL,
} from './work-attachments.consumes';

/**
 * qits-projects' work item file attachments declared as operations (qits-5882);
 * `work-attachments.operations.pact.spec.ts` binds each with the same provider, operationId and
 * `consumes`. Content downloads and image previews go through `QitsBearerFetch` against each
 * attachment's `path` so they carry the bearer token without touching JSON deserialisation.
 */

/** A work item's file attachments (`listWorkAttachments`), metadata only, oldest first. */
export const WORK_ATTACHMENTS = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listWorkAttachments',
  method: 'GET',
  call: listWorkAttachments,
  consumes: LIST_WORK_ATTACHMENTS,
});

/** Attach a file to a work item (`addWorkAttachment`), answered with its metadata. */
export const ADD_WORK_ATTACHMENT = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'addWorkAttachment',
  method: 'POST',
  call: addWorkAttachment,
  consumes: ADD_WORK_ATTACHMENT_PATHS,
  errorConsumes: WORK_ATTACHMENT_REFUSAL,
});

/** Delete a file attachment from a work item (`deleteWorkAttachment`). Nothing is read. */
export const DELETE_WORK_ATTACHMENT = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'deleteWorkAttachment',
  method: 'DELETE',
  call: deleteWorkAttachment,
  consumes: NOTHING,
  errorConsumes: WORK_ATTACHMENT_REFUSAL,
});
