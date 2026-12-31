import { NOTHING, qitsOperation } from '@qits/angular';
import {
  approveReleaseRequest,
  declineReleaseRequest,
  getReleaseRequestApprovalEligibility,
  getReleaseRequestArtifacts,
  getReleaseRequestBuilds,
  getReleaseRequestByRef,
  listReleaseRequestAutomations,
  listReleaseRequestCommits,
  moveReleaseRequestSource,
  overrideReleaseRequestUpstream,
  relocateReleaseRequest,
  rerunReleasePipelinePhase,
  rerunReleaseRequestAutomation,
  revokeReleaseRequestApproval,
  setReleaseRequestDeployHold,
  setReleaseSourcePriority,
  waiveReleaseRequestAutomations,
  withdrawReleaseRequest,
} from '../../api/release';
import {
  CHANGED_RELEASE_REQUEST,
  GET_APPROVAL_ELIGIBILITY,
  GET_PROJECT_RELEASE_REQUEST,
  GET_RELEASE_ARTIFACTS,
  LIST_RELEASE_REQUEST_AUTOMATIONS,
  LIST_RELEASE_REQUEST_COMMITS,
  MOVED_RELEASE_REQUEST_SOURCE,
} from './release-request.consumes';
import { GET_RELEASE_REQUEST_BUILDS } from './release-builds.consumes';
import { RELOCATE_RELEASE_REQUEST } from './release-relocation.consumes';

/**
 * qits-release's doors about one release request, declared as operations (qits-2145, qits-3381):
 * the release request page's reads, which it makes through its own `qitsResource`s, and the
 * changes a person makes on it, made through `qitsMutation`.
 */

/**
 * The request, read by the reference the page's URL names, its uuid or its logical id, whatever its
 * project (`getReleaseRequestByRef`, qits-5892): the page's whole head, facts and lifecycle.
 */
export const RELEASE_REQUEST = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestByRef',
  method: 'GET',
  call: getReleaseRequestByRef,
  consumes: GET_PROJECT_RELEASE_REQUEST,
});

/**
 * The automations of the request's current fold (`listReleaseRequestAutomations`, qits-5158), read
 * by the request's page alone: a list of requests makes no call per row.
 */
export const RELEASE_AUTOMATIONS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listReleaseRequestAutomations',
  method: 'GET',
  call: listReleaseRequestAutomations,
  consumes: LIST_RELEASE_REQUEST_AUTOMATIONS,
});

/** The commits the request's fold brought in (`listReleaseRequestCommits`): the Commits tab's graph. */
export const RELEASE_COMMITS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listReleaseRequestCommits',
  method: 'GET',
  call: listReleaseRequestCommits,
  consumes: LIST_RELEASE_REQUEST_COMMITS,
});

/** What the release published (`getReleaseRequestArtifacts`), read once a tag is cut. */
export const RELEASE_ARTIFACTS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestArtifacts',
  method: 'GET',
  call: getReleaseRequestArtifacts,
  consumes: GET_RELEASE_ARTIFACTS,
});

/**
 * Every fold the request landed on and what ran for it (`getReleaseRequestBuilds`, qits-3929): the
 * Builds tab's list. The request's own read shows its current fold alone; earlier folds stay
 * readable here.
 */
export const RELEASE_BUILDS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestBuilds',
  method: 'GET',
  call: getReleaseRequestBuilds,
  consumes: GET_RELEASE_REQUEST_BUILDS,
});

/**
 * Which requirements on the fold the viewer may satisfy (`getReleaseRequestApprovalEligibility`,
 * epic qits-1038): the approval's offer.
 */
export const APPROVAL_ELIGIBILITY = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestApprovalEligibility',
  method: 'GET',
  call: getReleaseRequestApprovalEligibility,
  consumes: GET_APPROVAL_ELIGIBILITY,
});

/** Approve the fold on show (`approveReleaseRequest`); the answer is the request. */
export const APPROVE_RELEASE = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'approveReleaseRequest',
  method: 'POST',
  call: approveReleaseRequest,
  consumes: CHANGED_RELEASE_REQUEST,
});

/** Revoke standing approval(s) on the request (`revokeReleaseRequestApproval`, qits-6100). */
export const REVOKE_RELEASE_APPROVAL = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'revokeReleaseRequestApproval',
  method: 'DELETE',
  call: revokeReleaseRequestApproval,
  consumes: CHANGED_RELEASE_REQUEST,
});

/** Decline the fold on show (`declineReleaseRequest`); the answer is the request. */
export const DECLINE_RELEASE = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'declineReleaseRequest',
  method: 'POST',
  call: declineReleaseRequest,
  consumes: CHANGED_RELEASE_REQUEST,
});

/** Call the request off (`withdrawReleaseRequest`); the answer is the request. */
export const WITHDRAW_RELEASE = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'withdrawReleaseRequest',
  method: 'POST',
  call: withdrawReleaseRequest,
  consumes: CHANGED_RELEASE_REQUEST,
});

/**
 * Switch whether the release is deployed by hand (`setReleaseRequestDeployHold`,
 * qits-2268), with an optional reason; the answer is the request.
 */
export const SET_DEPLOY_HOLD = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'setReleaseRequestDeployHold',
  method: 'PUT',
  call: setReleaseRequestDeployHold,
  consumes: CHANGED_RELEASE_REQUEST,
});

/**
 * Start QA without waiting for one upstream request (`overrideReleaseRequestUpstream`, epic
 * qits-897); the answer is the request.
 */
export const OVERRIDE_UPSTREAM = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'overrideReleaseRequestUpstream',
  method: 'POST',
  call: overrideReleaseRequestUpstream,
  consumes: CHANGED_RELEASE_REQUEST,
});

/** Run a pipeline phase again (`rerunReleasePipelinePhase`); the answer is the request. */
export const RERUN_PHASE = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'rerunReleasePipelinePhase',
  method: 'POST',
  call: rerunReleasePipelinePhase,
  consumes: CHANGED_RELEASE_REQUEST,
});

/** Set a source branch's priority (`setReleaseSourcePriority`); the answer is the request. */
export const SET_SOURCE_PRIORITY = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'setReleaseSourcePriority',
  method: 'POST',
  call: setReleaseSourcePriority,
  consumes: CHANGED_RELEASE_REQUEST,
});

/**
 * Move a source branch to the request queued after this one (`moveReleaseRequestSource`,
 * qits-1665); the answer is both requests, `from` and `to`.
 */
export const MOVE_SOURCE = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'moveReleaseRequestSource',
  method: 'POST',
  call: moveReleaseRequestSource,
  consumes: MOVED_RELEASE_REQUEST_SOURCE,
});

/** Waive the automations gate for the fold (`waiveReleaseRequestAutomations`); the request. */
export const WAIVE_AUTOMATIONS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'waiveReleaseRequestAutomations',
  method: 'POST',
  call: waiveReleaseRequestAutomations,
  consumes: CHANGED_RELEASE_REQUEST,
});

/** Dispatch a run of one automation (`rerunReleaseRequestAutomation`): 202, no body read. */
export const RERUN_AUTOMATION = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'rerunReleaseRequestAutomation',
  method: 'POST',
  call: rerunReleaseRequestAutomation,
  consumes: NOTHING,
});

/**
 * Move the request to another node (`relocateReleaseRequest`, qits-3964): to the node named, or to
 * the one with the most room; with `force`, once the step that runs ended. 202: where it goes.
 */
export const RELOCATE_RELEASE = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'relocateReleaseRequest',
  method: 'POST',
  call: relocateReleaseRequest,
  consumes: RELOCATE_RELEASE_REQUEST,
});
