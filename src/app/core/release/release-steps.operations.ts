import { qitsOperation } from '@qits/angular';
import {
  cancelReleaseRequestStep,
  getReleaseRequestStepLog,
  getReleaseStep,
  listReleaseSteps,
  rerunReleaseRequestStep,
} from '../../api/release';
import {
  CANCELLED_RELEASE_STEP,
  GET_PROJECT_RELEASE_STEP,
  GET_RELEASE_STEP_LOG,
  LIST_PROJECT_RELEASE_STEPS,
  RERUN_RELEASE_STEP_ANSWER,
} from './release-steps.consumes';

/**
 * qits-release's step runs of a project (qits-3953), for the Builds page and one step's page.
 * `release-steps.operations.pact.spec.ts` binds each with the same provider, operationId and
 * `consumes`.
 */

/**
 * Every live step run of the projects that `project` names, or of all, and the newest ended ones, in
 * one queue (`listReleaseSteps`, qits-5892), in the
 * order the platform runs them: running, next (by position), waiting, finished. Never re-sorted.
 */
export const PROJECT_RELEASE_STEPS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listReleaseSteps',
  method: 'GET',
  call: listReleaseSteps,
  consumes: LIST_PROJECT_RELEASE_STEPS,
});

/** One step run of any project (`getReleaseStep`, qits-5892): the step's page. */
export const PROJECT_RELEASE_STEP = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseStep',
  method: 'GET',
  call: getReleaseStep,
  consumes: GET_PROJECT_RELEASE_STEP,
});

/** One page of a step's log (`getReleaseRequestStepLog`), read after `next`. */
export const RELEASE_STEP_LOG = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestStepLog',
  method: 'GET',
  call: getReleaseRequestStepLog,
  consumes: GET_RELEASE_STEP_LOG,
});

/** Stop a live step (`cancelReleaseRequestStep`), with an optional reason. */
export const CANCEL_RELEASE_STEP = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'cancelReleaseRequestStep',
  method: 'POST',
  call: cancelReleaseRequestStep,
  consumes: CANCELLED_RELEASE_STEP,
});

/** Run the pipeline that holds a step again (`rerunReleaseRequestStep`). */
export const RERUN_RELEASE_STEP = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'rerunReleaseRequestStep',
  method: 'POST',
  call: rerunReleaseRequestStep,
  consumes: RERUN_RELEASE_STEP_ANSWER,
});
