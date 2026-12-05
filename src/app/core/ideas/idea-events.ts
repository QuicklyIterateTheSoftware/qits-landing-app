import { isProject, type ProjectRef } from '$core/events/project-ref';
import { payloadIds, type WithPayload } from '$core/events/refresh-on';

/**
 * qits-projects' idea events on qits-events (epic qits-888): an idea created, edited (title,
 * description, enabledBy, or its derived status moved by the work naming it), archived and
 * unarchived. Each payload names `ideaId` and `projectId`, so a subscriber narrows by the open
 * project (`PayloadIds.projectId`).
 */
export const IDEA_EVENTS = [
  'IdeaCreated',
  'IdeaUpdated',
  'IdeaArchived',
  'IdeaUnarchived',
] as const;

/**
 * Whether an idea event is about `project` (its payload's `projectId`, the project's id or slug:
 * `isProject`, qits-3083): what every idea read narrows its `refreshOn` by (qits-1270). No project,
 * no event.
 */
export function aboutProjectIdeas(event: WithPayload, project: ProjectRef | undefined): boolean {
  return isProject(payloadIds(event).projectId, project);
}

/** An idea's derived status: no counted work names it, some does, or all of it is DONE. */
export const IDEA_STATUSES = ['PLANNED', 'QUEUED', 'DONE'] as const;

export type IdeaStatus = (typeof IDEA_STATUSES)[number];
