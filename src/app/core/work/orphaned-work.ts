import { QitsApiError } from '@qits/angular';
import { namesProject, type ProjectRef } from '$core/events/project-ref';
import type { WithPayload } from '$core/events/refresh-on';

/** qits-projects' events that can change which work is orphaned: each names the item's project. */
const WORK_ITEM_EVENTS: readonly string[] = [
  'EntityTransitioned',
  'EntityAssigned',
  'EntityCreated',
];

/** The events that end a holder: an agent no longer active or removed, a user deleted. */
const HOLDER_EVENTS: readonly string[] = ['AgentObsolete', 'AgentRemoved', 'UserDeleted'];

/** The events after which a project's orphaned work may have changed (qits-5036). */
export const ORPHANED_WORK_EVENTS: readonly string[] = [...WORK_ITEM_EVENTS, ...HOLDER_EVENTS];

/**
 * Whether one of {@link ORPHANED_WORK_EVENTS} can change the orphaned work of `project`. The end of
 * a holder names no project, so it counts for every one.
 */
export function changesOrphanedWork(event: WithPayload, project: ProjectRef | undefined): boolean {
  if (!project) return false;
  return HOLDER_EVENTS.includes(event.name ?? '') || namesProject(event, project);
}

/**
 * Why the orphaned work could not be read, as a sentence: a 503's own message, which names the
 * system that does not answer.
 */
export function orphanedWorkFailure(error: unknown): string {
  if (!(error instanceof QitsApiError) || error.status !== 503) {
    return 'The orphaned work could not be read.';
  }
  const body: unknown = error.error;
  const message = body !== null && typeof body === 'object' && 'message' in body && body.message;
  return typeof message === 'string' && message.trim()
    ? message
    : 'It is not known now which work is orphaned.';
}
