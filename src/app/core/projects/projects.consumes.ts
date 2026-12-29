import type { GetProjectResponses, ListProjectsResponses } from '../../api/projects';
import type { ListReleaseRequestsResponses } from '../../api/release';
import type { Consumed } from '@qits/angular';
import { isUnfinishedState } from './release-request-states';

/**
 * What the app reads from each qits-projects answer about projects (epic qits-546):
 * `projects.operations.ts` declares these lists as its operations' `consumes`, so nothing else can
 * be read, and their pact spec binds exactly these fields. To read another field, add it here.
 */

/** `load()` / `refresh()`: the picker's cards show each project's name and link to its slug. */
export const LIST_PROJECTS = ['entries[].project.name', 'entries[].project.slug'] as const;

/** `refresh(id)`: the fetched project joins the list, so it needs the same fields. */
export const GET_PROJECT = ['project.name', 'project.slug'] as const;

/**
 * `loadReleaseRequests(projectId)`: one answer serves three readers. The top bar's release menu
 * lists each pending request by its logical id (`qualifiedId`, `<repository>-rr-<n>`; the
 * repository's name where an older answer has none), with what it carries, state and gates. The sidebar's Release
 * Requests entry shows the newest one (`updatedAt`). The Release Requests page lists them all, with
 * priority, version, merged commit, who asked, detail and whether a person must approve or nobody
 * is watching. The menu and the page draw each request's lifecycle as a
 * line (`lifecycleSummary`, `attentionOf`): its merge, phases and quality gates, the automations by
 * their gate (their rows have a door of their own, which only a request's page reads).
 * qits-projects answers the open requests plus the last few FINALIZED ones; the menu keeps the
 * pending ones ({@link isPendingRelease}). The line counts the sources and the conflicts; each
 * binds one field (`name`, `path`), because a pact cannot bind an element with none. The page
 * also shows the soft feature freeze (epic qits-1580): a frozen request's count (`featureFreeze`)
 * and the request a queued one waits behind (`queuedBehind*`; `queuedNext*` names the other way).
 * What a request carries is its `sources` (`requestItems`, qits-5158), who asked is its
 * `participantDetails` (each with the id of its agent, qits-5274), and `automatic` says that nobody
 * did. qits-3953: the answer comes in the order the platform runs the work (running, next, waiting,
 * ended), which every reader keeps, and each request's `queue` says where it stands: `running`,
 * `next #2`, `waiting` with its reason, and the predicted finish. qits-3961: `placement` says
 * where it runs and what it does there: its node and its container's memory, and the step it runs
 * or what it waits for (`placementNode`, `placementNow`), and how many tests that step ran so far
 * (`placement.tests`, qits-5228).
 */
export const LIST_PROJECT_RELEASE_REQUESTS = [
  'requests[].projectSlug',
  'requests[].qualifiedId',
  'requests[].repoName',
  'requests[].state',
  'requests[].priority',
  'requests[].version',
  'requests[].mergedSha',
  'requests[].participantDetails[].name',
  'requests[].participantDetails[].agentId',
  'requests[].detail',
  'requests[].automatic',
  'requests[].approvalRequired',
  'requests[].approvalState',
  'requests[].updatedAt',
  'requests[].mergedToMainAt',
  'requests[].backingBranch',
  'requests[].sources[].name',
  'requests[].conflict.conflicts[].path',
  'requests[].approvedBy',
  'requests[].approvedByAgentId',
  'requests[].approvedAt',
  'requests[].approvalNote',
  'requests[].releasedSha',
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
  'requests[].qualityGates[].checks',
  'requests[].qualityGates[].runId',
  'requests[].featureFreeze.features',
  'requests[].featureFreeze.threshold',
  'requests[].featureFreeze.frozen',
  'requests[].featureFreeze.source',
  'requests[].queuedBehindQualifiedId',
  'requests[].queuedNextQualifiedId',
  'requests[].queue.group',
  'requests[].queue.position',
  'requests[].queue.reason',
  'requests[].queue.predictedStartAt',
  'requests[].queue.predictedFinishAt',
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
  'requests[].placement.tests.run',
  'requests[].placement.tests.failed',
  'requests[].placement.tests.skipped',
  'requests[].placement.tests.expected',
  'requests[].releaseSeconds',
  'requests[].p95ReleaseSeconds',
  'requests[].timing.elapsedSeconds',
  'requests[].timing.activeStartedAt',
] as const;

/** One release request, cut to what the menu, the sidebar and the page read. */
export type ReleaseRequestEntry = NonNullable<
  Consumed<ListReleaseRequestsResponses[200], typeof LIST_PROJECT_RELEASE_REQUESTS>['requests']
>[number];

/**
 * Whether the release menu lists this request: it is still open work. RELEASED is too, as the
 * release has still to publish, deploy and reach `main`, and so is a state the app does not know.
 */
export function isPendingRelease(entry: ReleaseRequestEntry): boolean {
  return entry.state !== undefined && isUnfinishedState(entry.state);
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
