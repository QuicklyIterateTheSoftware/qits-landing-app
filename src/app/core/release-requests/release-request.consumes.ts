import type {
  GetReleaseRequestArtifactsResponses,
  ListReleaseRequestAutomationsResponses,
  ListReleaseRequestCommitsResponses,
  GetReleaseRequestResponses,
  GetReleaseRequestByRefResponses,
  GetReleaseRequestApprovalEligibilityResponses,
  MoveReleaseRequestSourceResponses,
} from '../../api/release';
import type { Consumed } from '@qits/angular';

/**
 * What the app reads from each qits-release answer about one release request:
 * `release-request.operations.ts` declares these lists as its operations' `consumes`, so nothing
 * else can be read, and their pact spec binds exactly these fields. To read another field, add it here.
 */

/**
 * The request itself, as its page shows it: the head (state, priority, what it carries), the facts,
 * the sources, the conflict, the pipeline with its gates, the quality gates, the approval and the
 * release. What the request carries is its `sources` (`requestItems`, qits-5158), who asked is its
 * `participantDetails`, and `automatic` says that nobody did. Its automations have a door of their own
 * ({@link LIST_RELEASE_REQUEST_AUTOMATIONS}).
 * Epic qits-1580 (the soft feature freeze): the freeze in force (`featureFreeze`), the request it
 * is queued behind or the one queued behind it (`queuedBehindQualifiedId`, `queuedNextQualifiedId`,
 * null otherwise),
 * per source the commit the newest fold took of it (`headSha`), which sorts the commits into their
 * branches,
 * and per source whether it counts toward the freeze (`feature`) or joined a frozen request by name
 * (`explicitJoin`).
 * qits-3087: whether it is deployed by hand (`deployHold`), and who last switched that, when
 * and why (`deployHoldBy`, `deployHoldAt`, `deployHoldReason`).
 * qits-1665: the sources moved into or out of the request (`sourceMoves`: which branch, from which
 * request to which, by whom, why and when). An older qits-projects answers none, and the page then
 * lists none; the pact binds them only where a recording holds them (`heldBy`).
 * qits-3953: where the request stands in the order the platform runs work (`queue`: running, next
 * `#n`, waiting with the reason, finished; and the predicted start and finish). qits-3961: where it
 * runs and what it does there (`placement`: node, memory, the step it runs or what it waits for).
 * qits-5228: how many tests that step ran so far (`placement.tests`; an older qits-release answers none).
 * qits-4026: what failed in a red build, read from the failed step's log (`failures` of the build
 * gate and of `buildVerdict`: each failing test or compiler error with its first error lines). An
 * older qits-release answers none; the pact binds them only where a recording holds them.
 * qits-4032: what the approval that satisfied a requirement holds for (`satisfiedBy.kind`: SHA, the
 * fold alone, or REQUEST, every later fold too) and the fold it was given at
 * (`satisfiedBy.mergedSha`), which differs from the request's own `mergedSha` when a REQUEST
 * approval was carried from an earlier fold. An older qits-release answers neither.
 * qits-5274: beside each name of who acted, the id of the agent it names (`…AgentId`), null for a
 * person, a service and an entry from before the service stored it. `app-agent-name` shows them.
 */
export const GET_RELEASE_REQUEST = [
  'request.qualifiedId',
  'request.projectSlug',
  'request.repoName',
  'request.backingBranch',
  'request.sources[].kind',
  'request.sources[].name',
  'request.sources[].ref',
  'request.sources[].headSha',
  'request.sources[].implicit',
  'request.sources[].priority',
  'request.sources[].addedBy',
  'request.sources[].addedByAgentId',
  'request.sources[].feature',
  'request.sources[].explicitJoin',
  'request.priority',
  'request.mergedSha',
  'request.state',
  'request.participantDetails[].name',
  'request.participantDetails[].agentId',
  'request.automatic',
  'request.detail',
  'request.approvalRequired',
  'request.approvalState',
  'request.approvedBy',
  'request.approvedByAgentId',
  'request.approvedAt',
  'request.approvalNote',
  'request.approvedKind',
  'request.approvalRequirements[].id',
  'request.approvalRequirements[].reason',
  'request.approvalRequirements[].admits',
  'request.approvalRequirements[].excludesAuthors',
  'request.approvalRequirements[].detail',
  'request.approvalRequirements[].satisfied',
  'request.approvalRequirements[].satisfiedBy.approver',
  'request.approvalRequirements[].satisfiedBy.approverAgentId',
  'request.approvalRequirements[].satisfiedBy.roles',
  'request.approvalRequirements[].satisfiedBy.at',
  'request.approvalRequirements[].satisfiedBy.kind',
  'request.approvalRequirements[].satisfiedBy.mergedSha',
  'request.conflict.target',
  'request.conflict.conflicts[].path',
  'request.conflict.conflicts[].head',
  'request.conflict.conflicts[].headSha',
  'request.conflict.conflicts[].reason',
  'request.conflict.conflicts[].kind',
  'request.conflict.conflicts[].ours',
  'request.conflict.conflicts[].theirs',
  'request.version',
  'request.supersededByQualifiedId',
  'request.releasedSha',
  'request.mergedToMainAt',
  'request.retryable',
  'request.createdAt',
  'request.updatedAt',
  'request.pipeline.phases[].phase',
  'request.pipeline.phases[].state',
  'request.pipeline.phases[].runId',
  'request.pipeline.phases[].startedAt',
  'request.pipeline.phases[].finishedAt',
  'request.pipeline.phases[].detail',
  'request.pipeline.gates[].between',
  'request.pipeline.gates[].kind',
  'request.pipeline.gates[].state',
  'request.pipeline.gates[].detail',
  'request.qualityGates[].kind',
  'request.qualityGates[].label',
  'request.qualityGates[].position',
  'request.qualityGates[].state',
  'request.qualityGates[].detail',
  'request.qualityGates[].checks',
  'request.qualityGates[].runId',
  'request.qualityGates[].failures[].kind',
  'request.qualityGates[].failures[].name',
  'request.qualityGates[].failures[].lines',
  'request.featureFreeze.features',
  'request.featureFreeze.threshold',
  'request.featureFreeze.frozen',
  'request.featureFreeze.source',
  'request.queuedBehindQualifiedId',
  'request.queuedNextQualifiedId',
  'request.sourceMoves[].branch',
  'request.sourceMoves[].fromQualifiedId',
  'request.sourceMoves[].toQualifiedId',
  'request.sourceMoves[].movedBy',
  'request.sourceMoves[].movedByAgentId',
  'request.sourceMoves[].reason',
  'request.sourceMoves[].movedAt',
  'request.deployHold',
  'request.deployHoldBy',
  'request.deployHoldByAgentId',
  'request.deployHoldAt',
  'request.deployHoldReason',
  'request.queue.group',
  'request.queue.position',
  'request.queue.reason',
  'request.queue.predictedStartAt',
  'request.queue.predictedFinishAt',
  'request.placement.node',
  'request.placement.memoryMb',
  'request.placement.requestedMb',
  'request.placement.phase',
  'request.placement.step',
  'request.placement.since',
  'request.placement.wait',
  'request.placement.waitNode',
  'request.placement.detail',
  'request.placement.stepRunId',
  'request.placement.tests.run',
  'request.placement.tests.failed',
  'request.placement.tests.skipped',
  'request.placement.tests.expected',
  'request.buildVerdict.state',
  'request.buildVerdict.stepRunId',
  'request.buildVerdict.failures[].kind',
  'request.buildVerdict.failures[].name',
  'request.buildVerdict.failures[].lines',
  'request.releaseSeconds',
  'request.p95ReleaseSeconds',
  'request.timing.elapsedSeconds',
  'request.timing.activeStartedAt',
] as const;

/**
 * The request read through its project by the reference the page's URL names (its uuid or its
 * logical id): the same fields as {@link GET_RELEASE_REQUEST}.
 */
export const GET_PROJECT_RELEASE_REQUEST = GET_RELEASE_REQUEST;

/**
 * The automations of the request's current fold (`foldSha`), one row per kind the service knows,
 * the ones that do not apply included (qits-5158: the request itself no longer carries them). A
 * failed one says which step stopped, by its name.
 */
export const LIST_RELEASE_REQUEST_AUTOMATIONS = [
  'foldSha',
  'automations[].kind',
  'automations[].label',
  'automations[].state',
  'automations[].detail',
  'automations[].failure.step',
  'automations[].failure.image',
  'automations[].failure.exitCode',
  'automations[].failure.excerpt',
] as const;

/**
 * The commits the request's fold brought in (`mergedSha^1..mergedSha`), with their parents and
 * which of them are fold merges, and each source's tip: what the branch graph lays out.
 */
export const LIST_RELEASE_REQUEST_COMMITS = [
  'commits[].hash',
  'commits[].shortHash',
  'commits[].author',
  'commits[].date',
  'commits[].message',
  'commits[].parents',
  'commits[].fold',
  'sources[].name',
  'sources[].tipSha',
  'detail',
] as const;

/** What the release published and whether anything deploys it; read once a tag is cut. */
export const GET_RELEASE_ARTIFACTS = [
  'deployable',
  'artifacts[].type',
  'artifacts[].name',
  'artifacts[].version',
  'detail',
] as const;

/** One release request, cut to what its page reads. */
export type ReleaseRequest = NonNullable<
  Consumed<GetReleaseRequestResponses[200], typeof GET_RELEASE_REQUEST>['request']
>;

/** One release request as its project answers it. */
export type ProjectReleaseRequest = NonNullable<
  Consumed<GetReleaseRequestByRefResponses[200], typeof GET_PROJECT_RELEASE_REQUEST>['request']
>;

/**
 * One approval requirement of a request's current fold (epic qits-1038): why it holds, the approval
 * roles that may satisfy it (`person`, `agent`, `agent@<project slug>`), whether the request's own
 * authors are shut out, and who satisfied it. Every field may be absent: an older qits-projects
 * answers none of them.
 */
export type ApprovalRequirement = NonNullable<ReleaseRequest['approvalRequirements']>[number];

/**
 * What the viewer may approve on a request (`GET …/{requestId}/approval-eligibility`, epic
 * qits-1038, qits-6100): the ids of the requirements on its current fold whose roles the viewer
 * holds, and the approval roles the viewer holds on the request (for pre-approval when no
 * requirement is open yet). The door answers them under `eligibility`.
 */
export const GET_APPROVAL_ELIGIBILITY = [
  'eligibility.eligibleRequirementIds',
  'eligibility.heldRoles',
] as const;

/** The eligibility answer's `eligibility`, cut to what the page reads. */
export type ApprovalEligibility = NonNullable<
  Consumed<
    GetReleaseRequestApprovalEligibilityResponses[200],
    typeof GET_APPROVAL_ELIGIBILITY
  >['eligibility']
>;

/** One source branch of a request. */
export type ReleaseSource = NonNullable<ReleaseRequest['sources']>[number];

/** One move of a source into or out of a request (qits-1665). */
export type ReleaseSourceMove = NonNullable<ReleaseRequest['sourceMoves']>[number];

/** The automations answer. */
export type ReleaseAutomationsAnswer = Consumed<
  ListReleaseRequestAutomationsResponses[200],
  typeof LIST_RELEASE_REQUEST_AUTOMATIONS
>;

/** One automation row of a request's fold. */
export type ReleaseAutomation = ReleaseAutomationsAnswer['automations'][number];

/** The conflict a request's fold ran into. */
export type ReleaseConflict = NonNullable<ReleaseRequest['conflict']>;

/** One conflicted path of a fold. */
export type ConflictedPath = NonNullable<ReleaseConflict['conflicts']>[number];

/** One phase of a request's release pipeline. */
export type ReleasePhase = NonNullable<NonNullable<ReleaseRequest['pipeline']>['phases']>[number];

/** One gate of a request's release pipeline. */
export type ReleasePipelineGate = NonNullable<
  NonNullable<ReleaseRequest['pipeline']>['gates']
>[number];

/** The commits answer. */
export type ReleaseCommits = Consumed<
  ListReleaseRequestCommitsResponses[200],
  typeof LIST_RELEASE_REQUEST_COMMITS
>;

/** The artifacts answer. */
export type ReleaseArtifacts = Consumed<
  GetReleaseRequestArtifactsResponses[200],
  typeof GET_RELEASE_ARTIFACTS
>;

/** One published artifact. */
export type ReleaseArtifact = NonNullable<ReleaseArtifacts['artifacts']>[number];

/**
 * A change's answer (approve, decline, withdraw, rerun a phase, set a priority, waive): the whole
 * request, which takes the shown one's place, so the same fields as {@link GET_RELEASE_REQUEST}.
 */
export const CHANGED_RELEASE_REQUEST = GET_RELEASE_REQUEST;

/** `paths` under `request.` moved under `to.` instead, element for element. */
type Rebased<P extends readonly string[], To extends string> = {
  readonly [K in keyof P]: P[K] extends `request.${infer Rest}` ? `${To}.${Rest}` : never;
};

function rebased<const P extends readonly string[], const To extends string>(
  paths: P,
  to: To,
): Rebased<P, To> {
  return paths.map((path) => path.replace(/^request\./, `${to}.`)) as unknown as Rebased<P, To>;
}

/**
 * A source move's answer (`POST …/{requestId}/sources/move`, qits-1665): both requests, `from`
 * (the one the branch left, folded again) and `to` (the one queued after it, which now carries
 * the branch), each read as {@link CHANGED_RELEASE_REQUEST} reads the request.
 */
export const MOVED_RELEASE_REQUEST_SOURCE = [
  ...rebased(CHANGED_RELEASE_REQUEST, 'from'),
  ...rebased(CHANGED_RELEASE_REQUEST, 'to'),
] as const;

/** The move's answer, cut to what the store reads. */
export type MovedReleaseRequestSource = Consumed<
  MoveReleaseRequestSourceResponses[200],
  typeof MOVED_RELEASE_REQUEST_SOURCE
>;
