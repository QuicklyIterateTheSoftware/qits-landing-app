import { payloadIds, type WithPayload } from './refresh-on';

/**
 * A project as an event may name it (qits-3083): its id (UUID), which older events and publishers
 * not moved yet carry, and its slug (`qits`), which epic qits-2909 moves every publisher's
 * `projectId` to. Old events keep the id for good, so both name the project. `SelectedProject`'s
 * `project()` and `EventsProject` are both of this shape.
 */
export interface ProjectRef {
  readonly id: string;
  readonly slug?: string;
}

/**
 * Whether `named` (an event's `projectId`) is `project`: its id or its slug. The one place an
 * event's project is compared; nothing, or no project, is never a match.
 */
export function isProject(
  named: string | undefined | null,
  project: ProjectRef | undefined | null,
): boolean {
  if (!named || !project) return false;
  return (!!project.id && named === project.id) || (!!project.slug && named === project.slug);
}

/** Whether one of `named` (an event's `PayloadIds.projectIds`) is `project` ({@link isProject}). */
export function someIsProject(
  named: readonly string[],
  project: ProjectRef | undefined | null,
): boolean {
  return !!project && named.some((one) => isProject(one, project));
}

/**
 * The open project as a {@link ProjectRef}, from the id a reader waits for (undefined on the server,
 * or before the project list has it) and the URL's slug: undefined without an id, so a matcher given
 * it matches nothing until the project is known, as it did on the id alone.
 */
export function projectRef(
  id: string | undefined | null,
  slug: string | undefined | null,
): ProjectRef | undefined {
  return id ? (slug ? { id, slug } : { id }) : undefined;
}

/**
 * Whether `event` names `project` anywhere: its payload's `projectId` or one of its
 * `entities[].projectId` (`PayloadIds.projectIds`), by id or by slug ({@link isProject}).
 */
export function namesProject(event: WithPayload, project: ProjectRef | undefined | null): boolean {
  return someIsProject(payloadIds(event).projectIds, project);
}
