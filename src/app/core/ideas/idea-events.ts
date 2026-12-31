import { mayNameOneOf, mayNameProject } from '$core/events/project-ref';
import { type WithPayload } from '$core/events/refresh-on';
import type { ProjectSet } from '$core/projects/project-scope';

/**
 * qits-projects' idea events on qits-events (epic qits-888): an idea created, edited (title,
 * description, enabledBy, or its derived status moved by the work naming it), archived and
 * unarchived. Each payload names `ideaId` and `projectId`, so a subscriber narrows by the open
 * project (`PayloadIds.project`).
 */
export const IDEA_EVENTS = [
  'IdeaCreated',
  'IdeaUpdated',
  'IdeaArchived',
  'IdeaUnarchived',
] as const;

/**
 * Whether an idea event is, or may be, about `project` (its slug; `mayNameProject`): what every idea read narrows its `refreshOn` by (qits-1270). No project,
 * no event.
 */
export function aboutProjectIdeas(event: WithPayload, project: string | undefined): boolean {
  return mayNameProject(event, project);
}

/**
 * Whether an idea event is, or may be, about one of `projects` (`mayNameOneOf`; empty is all,
 * undefined is none): what `/work/ideas` narrows its `refreshOn` by (qits-6072).
 */
export function aboutIdeasIn(event: WithPayload, projects: ProjectSet | undefined): boolean {
  return mayNameOneOf(event, projects);
}

/** An idea's derived status: no counted work names it, some does, or all of it is DONE. */
export const IDEA_STATUSES = ['PLANNED', 'QUEUED', 'DONE'] as const;

export type IdeaStatus = (typeof IDEA_STATUSES)[number];
