import type { GetProjectResponses, ListProjectsResponses } from '../../api/projects';
import type { ListProjectReleaseRequestsResponses } from '../../api/release';
import type { Consumed } from '@qits/angular';

/**
 * What the app reads from each qits-projects answer about projects (epic qits-546):
 * `projects.operations.ts` declares these lists as its operations' `consumes`, so nothing else can
 * be read, and their pact spec binds exactly these fields. To read another field, add it here.
 */

/** `load()` / `refresh()`: the picker's cards show each project's name and link to its slug. */
export const LIST_PROJECTS = [
  'entries[].project.id',
  'entries[].project.name',
  'entries[].project.slug',
] as const;

/** `refresh(id)`: the fetched project joins the list, so it needs the same fields. */
export const GET_PROJECT = ['project.id', 'project.name', 'project.slug'] as const;

/**
 * `loadReleaseRequests(projectId)`: one answer serves three readers. The top bar's release menu
 * lists each pending request by its logical id (`qualifiedId`, `<repository>-rr-<n>`; the
 * repository's name where an older answer has none), with what it carries, state and gates. The sidebar's Release
 * Requests entry shows the newest one (`updatedAt`). The Release Requests page lists them all, with
 * priority, version, merged commit, who asked, detail and whether a person must approve or nobody
 * is watching. A request's own page finds its repository (`repoId`) here, because every read of
 * one request is addressed by repository. The menu and the page draw each request's lifecycle as a
 * line (`lifecycleSummary`, `attentionOf`): its merge, automations, phases and quality gates.
 * qits-projects answers the open requests plus the last few FINALIZED ones; the menu keeps the
 * pending ones ({@link isPendingRelease}). The line counts the sources and the conflicts; each
 * binds one field (`name`, `path`), because a pact cannot bind an element with none. The page
 * also shows the soft feature freeze (epic qits-1580): a frozen request's count (`featureFreeze`)
 * and the request a queued one waits behind (`queuedBehind*`; `queuedNext*` names the other way).
 * qits-1673: what a request carries is its `items` (one per explicit source: the work item its
 * branch names, else the branch's label) and who asked is its `participants`; `summary` and
 * `requester` are no longer read, as qits-projects deprecated them and will drop them. An older
 * answer without `items` or `participants` falls back to the source names (`requestItems`).
 * qits-3953: the answer comes in the order the platform runs the work (running, next, waiting,
 * ended), which every reader keeps, and each request's `queue` says where it stands: `running`,
 * `next #2`, `waiting` with its reason, and the predicted finish. qits-3961: `placement` says
 * where it runs and what it does there: its node and its container's memory, and the step it runs
 * or what it waits for (`placementNode`, `placementNow`).
 */
export const LIST_PROJECT_RELEASE_REQUESTS = [
  'requests[].id',
  'requests[].repoId',
  'requests[].qualifiedId',
  'requests[].repoName',
  'requests[].state',
  'requests[].gates[].kind',
  'requests[].gates[].state',
  'requests[].priority',
  'requests[].version',
  'requests[].mergedSha',
  'requests[].participants[]',
  'requests[].items[].source',
  'requests[].items[].label',
  'requests[].items[].workItem.qualifiedId',
  'requests[].items[].workItem.title',
  'requests[].detail',
  'requests[].unattended',
  'requests[].approvalRequired',
  'requests[].approvalState',
  'requests[].updatedAt',
  'requests[].mergedToMainAt',
  'requests[].backingBranch',
  'requests[].sources[].name',
  'requests[].conflict.conflicts[].path',
  'requests[].approvedBy',
  'requests[].approvedAt',
  'requests[].approvalNote',
  'requests[].releasedSha',
  'requests[].automations[].kind',
  'requests[].automations[].label',
  'requests[].automations[].state',
  'requests[].automations[].detail',
  'requests[].pipeline.phases[].phase',
  'requests[].pipeline.phases[].state',
  'requests[].pipeline.phases[].runId',
  'requests[].pipeline.phases[].detail',
  'requests[].pipeline.gates[].between',
  'requests[].pipeline.gates[].kind',
  'requests[].pipeline.gates[].state',
  'requests[].pipeline.gates[].detail',
  'requests[].qualityGates[].kind',
  'requests[].qualityGates[].label',
  'requests[].qualityGates[].position',
  'requests[].qualityGates[].state',
  'requests[].qualityGates[].detail',
  'requests[].qualityGates[].checks[].name',
  'requests[].qualityGates[].checks[].state',
  'requests[].qualityGates[].checks[].detail',
  'requests[].qualityGates[].runId',
  'requests[].featureFreeze.features',
  'requests[].featureFreeze.threshold',
  'requests[].featureFreeze.frozen',
  'requests[].featureFreeze.source',
  'requests[].queuedBehind',
  'requests[].queuedBehindQualifiedId',
  'requests[].queuedNext',
  'requests[].queuedNextQualifiedId',
  'requests[].queue.group',
  'requests[].queue.position',
  'requests[].queue.reason',
  'requests[].queue.predictedStartAt',
  'requests[].queue.predictedFinishAt',
  'requests[].placement.targetId',
  'requests[].placement.node',
  'requests[].placement.memoryMb',
  'requests[].placement.requestedMb',
  'requests[].placement.phase',
  'requests[].placement.step',
  'requests[].placement.since',
  'requests[].placement.wait',
  'requests[].placement.waitNode',
  'requests[].placement.detail',
  'requests[].placement.stepRunId',
  'requests[].releaseSeconds',
  'requests[].p95ReleaseSeconds',
  'requests[].timing.elapsedSeconds',
  'requests[].timing.activeStartedAt',
] as const;

/**
 * The paths of {@link LIST_PROJECT_RELEASE_REQUESTS} the pact never binds, although the app reads
 * them: an item's `workItem` is null where its branch names no work item, and pact cannot match "an
 * object or null" (see `release-requests-pact.ts`).
 */
export const UNBOUND_RELEASE_REQUESTS = [
  'requests[].items[].workItem.qualifiedId',
  'requests[].items[].workItem.title',
] as const;

/** One release request, cut to what the menu, the sidebar and the page read. */
export type ReleaseRequestEntry = NonNullable<
  Consumed<
    ListProjectReleaseRequestsResponses[200],
    typeof LIST_PROJECT_RELEASE_REQUESTS
  >['requests']
>[number];

/**
 * The states in which a release request is still open work: qits-projects' own open set
 * (`ReleaseRequestRepository.OPEN`). RELEASED is in it — the tag is cut but the release has still to
 * publish, deploy and reach `main` — and FINALIZED, WITHDRAWN and OBSOLETE are not.
 */
const PENDING_RELEASE_STATES: ReadonlySet<string> = new Set([
  'PENDING',
  'FOLDED',
  'READY',
  'RELEASED',
  'FAILED',
  'REJECTED',
  'CONFLICTED',
]);

/** Whether the release menu lists this request: it is still open work. */
export function isPendingRelease(entry: ReleaseRequestEntry): boolean {
  return entry.state !== undefined && PENDING_RELEASE_STATES.has(entry.state);
}

/** A project as the list answer gives it, cut to what the store reads. */
export type ListedProject = NonNullable<
  NonNullable<
    Consumed<ListProjectsResponses[200], typeof LIST_PROJECTS>['entries']
  >[number]['project']
>;

/** A project as the detail answer gives it, cut to what the store reads. */
export type FetchedProject = NonNullable<
  Consumed<GetProjectResponses[200], typeof GET_PROJECT>['project']
>;
