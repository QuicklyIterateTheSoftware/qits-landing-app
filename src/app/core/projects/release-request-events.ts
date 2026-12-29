import type { DomainEvent } from '$core/events/domain-events';
import { mayBeProject, someMayBeIn } from '$core/events/project-ref';
import type { ProjectSet } from './project-scope';
import { payloadField, payloadIds, payloadOf, type WithPayload } from '$core/events/refresh-on';
import { repositoryEntry } from '$core/events/project-event';
import type { ReleaseRequestEntry } from './projects.consumes';

/**
 * The domain events after which a project's release requests may have changed: a request moved
 * (`ReleaseRequestStateChanged`: created, folded, released, finalized, withdrawn, superseded…) or
 * one of its fields changed (`ReleaseRequestChanged`), a release or an artifact landed, or a
 * deployment finished — `DeploymentFailed` is also what a swarm rollback emits, and
 * `DeploymentSkipped` is a release that is not deployed (a retired application's, qits-5142).
 *
 * `ReleaseRequestStateChanged` is the only event some moves send: a wrapper repository, which has
 * no deployment, goes READY → RELEASED → FINALIZED by it alone (qits-1270: without it the
 * lightning menu never refreshed).
 */
export const RELEASE_REQUEST_EVENTS = [
  'ReleaseRequestStateChanged',
  'ReleaseRequestChanged',
  'SCMRelease',
  'SoftwareRelease',
  'DeploymentActive',
  'DeploymentFailed',
  'DeploymentSkipped',
] as const;

/**
 * A comment written on, or a resolve of, one of a request's review threads (qits-3668). They name
 * the request by its qualified id, as every other event does, and carry no uuid of it any more
 * (once `requestId`). Only the request's page follows them: no list
 * shows threads, so they are not in {@link RELEASE_REQUEST_EVENTS}.
 */
export const RELEASE_THREAD_EVENTS = [
  'ReleaseRequestThreadCommented',
  'ReleaseRequestThreadResolved',
] as const;

/**
 * An automation of a request's fold moved to a state, or its detail changed (qits-5158). It names
 * the request as every other event does. Only the request's page follows it, for its automations
 * and for the gate they answer: no list reads automations, so it is not in
 * {@link RELEASE_REQUEST_EVENTS}.
 */
export const RELEASE_AUTOMATION_EVENTS = ['ReleaseRequestAutomationChanged'] as const;

const THREAD_EVENTS: ReadonlySet<string> = new Set(RELEASE_THREAD_EVENTS);

/** Deployment events name an application, not a project, so they cannot be filtered by project. */
const DEPLOYMENT_EVENTS = new Set(['DeploymentActive', 'DeploymentFailed', 'DeploymentSkipped']);

/**
 * Whether `event` may have changed the release requests of `projects` (none named: of all), whose
 * pending requests are `pending`. An event that names a project counts when it is one of them, or may
 * be (`someMayBeIn`); one that leaves its project out (a step's or an artifact's, whose publisher did
 * not know it) may be about any, so it counts too. A deployment event
 * names no project; it counts while one of the project's requests is RELEASED and waiting for its
 * deployment, and is ignored otherwise.
 */
export function affectsReleaseRequests(
  event: WithPayload,
  projects: ProjectSet,
  pending: readonly Pick<ReleaseRequestEntry, 'state'>[],
): boolean {
  if (DEPLOYMENT_EVENTS.has(event.name ?? '')) {
    return pending.some((request) => request.state === 'RELEASED');
  }
  const named = payloadIds(event).project;
  return named === undefined || someMayBeIn([named], projects);
}

/**
 * {@link affectsReleaseRequests} for a list of the requests of all projects: every event counts, a
 * deployment event while one of them waits for its deployment.
 */
export function affectsAnyReleaseRequests(
  event: WithPayload,
  pending: readonly Pick<ReleaseRequestEntry, 'state'>[],
): boolean {
  return (
    !DEPLOYMENT_EVENTS.has(event.name ?? '') ||
    pending.some((request) => request.state === 'RELEASED')
  );
}

/**
 * Whether `event` is, or may be, about the repository `name` of `project` (its slug): it names that
 * repository (`repositoryEntry`), and that project, one it does not say, or none (`mayBeProject`).
 * An event that names its repository by a UUID alone may be about any repository of the project, so
 * it counts: one read too many rather than a change missed. One that names no repository at all (a
 * deployment names an application) never does.
 */
export function mayNameRepository(
  event: WithPayload,
  project: string | undefined,
  name: string | null | undefined,
): boolean {
  if (!project || !name) return false;
  const named = payloadIds(event).project;
  if (named !== undefined && !mayBeProject(named, project)) return false;
  const repository = repositoryEntry(payloadOf(event) ?? {})?.name;
  return repository !== undefined
    ? repository === name
    : REPOSITORY_UUIDS.some((key) => payloadField(event, key) !== undefined);
}

/** Where a payload names its repository by its UUID. */
const REPOSITORY_UUIDS = ['repoId', 'repositoryId', 'repository'] as const;

/**
 * The release request `event` is about, by its qualified id (`releaseRequestQualifiedId`);
 * undefined when it names none, as a deployment.
 */
export function releaseRequestOf(event: WithPayload): string | undefined {
  return payloadField(event, 'releaseRequestQualifiedId');
}

/**
 * Whether `event` is, or may be, about the request `qualifiedId`. An event that names a request by
 * its uuid alone (`releaseRequestId`, an old review thread event's `requestId`; qits-release leaves the
 * qualified id out of a step's event when it could not read it) may be about any, so it counts:
 * one read too many, never a page that stops following.
 */
export function mayNameRequest(event: WithPayload, qualifiedId: string | undefined): boolean {
  if (!qualifiedId) return false;
  const named = releaseRequestOf(event);
  if (named !== undefined) return named === qualifiedId;
  const uuid = THREAD_EVENTS.has(event.name ?? '') ? 'requestId' : 'releaseRequestId';
  return payloadField(event, uuid) !== undefined;
}

/**
 * Whether `event` can change which requests a list holds, or their order: a state move
 * (`ReleaseRequestStateChanged`, a creation among them, which names no `previousState`; withdrawn,
 * superseded, finalized…). Any other event changes at most the one row it names
 * (`ReleaseRequestChanged`: its priority, backing branch, merged commit, pre-run; a build or a
 * release of it).
 */
export function changesReleaseRequestList(event: DomainEvent): boolean {
  return event.name === 'ReleaseRequestStateChanged';
}

/**
 * What a burst of release-request events asks a subscriber to read again: the whole `list` when one
 * of them can move it ({@link changesReleaseRequestList}) or names no request (a deployment cannot
 * be pinned to a row), else just the `rows` they name.
 */
export function releaseRequestRefresh(events: readonly DomainEvent[]): {
  readonly list: boolean;
  readonly rows: readonly string[];
} {
  const rows = new Set<string>();
  let list = false;
  for (const event of events) {
    const id = releaseRequestOf(event);
    if (changesReleaseRequestList(event) || id === undefined) list = true;
    else rows.add(id);
  }
  return { list, rows: [...rows] };
}

/** The fields of one request {@link affectsReleaseRequest} narrows by. */
export interface ShownReleaseRequest {
  readonly qualifiedId?: string;
  readonly projectSlug?: string | null;
  readonly repoName?: string | null;
  readonly state?: string;
  readonly version?: string | null;
  readonly mergedSha?: string | null;
  readonly releasedSha?: string | null;
}

/**
 * Whether `event` may have changed the one release request `request` (a request's page). An event
 * that names a request (every state move and field change, `SCMRelease`, `SoftwareRelease`, a step
 * or an automation of the request, a review thread's) counts when it names this one ({@link mayNameRequest}). Of
 * those that name none:
 * - `SoftwareRelease` (an artifact published, by a publisher that knows no request) counts when it
 *   is of the request's repository, by its name and project (its name alone for an old
 *   request that does not know its project, or an event that does not say it), and, once the request has a version, of that version;
 * - a deployment names an application and a version, not a project or a repository: it counts
 *   while the request is RELEASED and, once the request has a version, only for that version.
 */
export function affectsReleaseRequest(event: WithPayload, request: ShownReleaseRequest): boolean {
  const name = event.name ?? '';
  if (mayNameRequest(event, request.qualifiedId)) return true;
  if (releaseRequestOf(event) !== undefined) return false;
  const version = payloadField(event, 'version');
  const ofVersion = !request.version || version === request.version;
  if (DEPLOYMENT_EVENTS.has(name)) return request.state === 'RELEASED' && ofVersion;
  if (name !== 'SoftwareRelease' || !request.repoName) return false;
  const named = payloadIds(event).project;
  return (
    payloadField(event, 'repoName') === request.repoName &&
    (!request.projectSlug || named === undefined || mayBeProject(named, request.projectSlug)) &&
    ofVersion
  );
}
