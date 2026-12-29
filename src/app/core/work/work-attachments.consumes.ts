import type { AddWorkAttachmentResponses, ListWorkAttachmentsResponses } from '../../api/projects';
import type { Consumed } from '@qits/angular';

/**
 * What the app reads from qits-projects for a work item's file attachments (qits-5882).
 * `work-attachments.operations.ts` declares these lists as its operations' `consumes`, so nothing
 * else can be read, and `work-attachments.operations.pact.spec.ts` binds exactly these fields.
 */

/** `listWorkAttachments`, by qualified id: every attachment's metadata, oldest first. */
export const LIST_WORK_ATTACHMENTS = [
  'attachments[].id',
  'attachments[].filename',
  'attachments[].mimeType',
  'attachments[].size',
  'attachments[].uploadedBy',
  'attachments[].uploadedByName',
  'attachments[].createdAt',
  'attachments[].large',
  'attachments[].path',
  'attachments[].url',
] as const;

/** A work item's attachments list, cut to what `app-work-attachments` reads. */
export type WorkAttachmentsList = Consumed<
  ListWorkAttachmentsResponses[200],
  typeof LIST_WORK_ATTACHMENTS
>;

/** One attachment's metadata row. */
export type WorkAttachmentEntry = NonNullable<WorkAttachmentsList['attachments']>[number];

/** `addWorkAttachment`, by qualified id: the stored attachment's metadata (never its bytes). */
export const ADD_WORK_ATTACHMENT = [
  'id',
  'filename',
  'mimeType',
  'size',
  'uploadedBy',
  'uploadedByName',
  'createdAt',
  'large',
  'path',
  'url',
] as const;

/** An uploaded attachment's metadata, cut to what the app reads. */
export type AddedWorkAttachment = Consumed<
  AddWorkAttachmentResponses[201],
  typeof ADD_WORK_ATTACHMENT
>;

/** A refusal (400, 403, 404, 413): the service's own words. */
export const WORK_ATTACHMENT_REFUSAL = ['message'] as const;
