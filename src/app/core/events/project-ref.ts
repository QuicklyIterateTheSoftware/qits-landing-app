import { isUuid } from './event-ids';
import type { ProjectSet } from '$core/projects/project-scope';
import { payloadIds, type WithPayload } from './refresh-on';

/**
 * How an event is matched with a project, which the app knows by its slug alone (qits-4958): a slug
 * never changes. An event names its project by `projectSlug`, else by a `projectId` that is itself
 * the slug (epic qits-2909; `PayloadIds.project` reads the two in that order). Its publisher sends
 * the UUID alone when it could not read the slug, and an event stored before the slugs has nothing
 * else: whose such an event is cannot be told from it.
 */

/** Whether `named` (`PayloadIds.project`) is the project `slug`, for certain. */
export function isProject(
  named: string | undefined | null,
  slug: string | undefined | null,
): boolean {
  return !!slug && named === slug;
}

/** Whether `named` is a UUID: a project the event names without saying which slug that is. */
export function isUntoldProject(named: string | undefined | null): boolean {
  return isUuid(named);
}

/**
 * Whether `named` is the project `slug` or, being a UUID, may be ({@link isUntoldProject}): what a
 * read narrows its events by, one read too many rather than a change missed. Nothing named, or no
 * project open, is never a match.
 */
export function mayBeProject(
  named: string | undefined | null,
  slug: string | undefined | null,
): boolean {
  return !!slug && (isProject(named, slug) || isUntoldProject(named));
}

/** Whether one of `named` (`PayloadIds.projects`) is or may be the project `slug`. */
export function someMayBeProject(
  named: readonly string[],
  slug: string | undefined | null,
): boolean {
  return named.some((one) => mayBeProject(one, slug));
}

/** Whether `event` names the project `slug` for certain: itself, or in one of its `entities[]`. */
export function namesProject(event: WithPayload, slug: string | undefined | null): boolean {
  return payloadIds(event).projects.some((one) => isProject(one, slug));
}

/** Whether `event` names the project `slug`, or may ({@link mayBeProject}), anywhere. */
export function mayNameProject(event: WithPayload, slug: string | undefined | null): boolean {
  return someMayBeProject(payloadIds(event).projects, slug);
}

/**
 * Whether one of `named` is or may be one of `projects` ({@link someMayBeProject}). All of them
 * (`projects` empty) are changed by whatever happened; none (`undefined`) by nothing.
 */
export function someMayBeIn(named: readonly string[], projects: ProjectSet | undefined): boolean {
  if (!projects) return false;
  return !projects.length || projects.some((slug) => someMayBeProject(named, slug));
}

/** Whether `event` names one of `projects`, or may ({@link someMayBeIn}), anywhere. */
export function mayNameOneOf(event: WithPayload, projects: ProjectSet | undefined): boolean {
  return someMayBeIn(payloadIds(event).projects, projects);
}
