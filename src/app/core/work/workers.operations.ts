import { qitsOperation } from '@qits/angular';
import {
  createWorker,
  endWorker,
  getWorkQueue,
  listWorkers,
  listWorkLoads,
  setWorkQueue,
  transitionWorker,
} from '../../api/projects';
import {
  CREATE_WORKER,
  END_WORKER,
  GET_WORK_QUEUE,
  LIST_WORK_LOADS,
  LIST_WORKERS,
  TRANSITION_WORKER,
  WORKERS_REFUSAL,
} from './workers.consumes';

/**
 * The Workers page's reads and writes on qits-projects (qits-5552), which passes on to
 * qits-workspaces what is about a worker. Everybody who may read the work may read these; only
 * qits:admin, qits:admin-agent and the platform's desk may write (403).
 * `workers.operations.pact.spec.ts` binds them.
 */

/** The queue's settings, and what its last pass saw and did. Off, there is no pass: only settings. */
export const WORK_QUEUE = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'getWorkQueue',
  method: 'GET',
  call: getWorkQueue,
  consumes: GET_WORK_QUEUE,
});

/** Sets what the body names; it counts from the next pass on. Answers the queue as it is now. */
export const WORK_QUEUE_SET = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'setWorkQueue',
  method: 'PATCH',
  call: setWorkQueue,
  consumes: GET_WORK_QUEUE,
  errorConsumes: WORKERS_REFUSAL,
});

/** The workers that have not ended, with the items they hold; it works with the queue off, too. */
export const WORKER_LIST = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listWorkers',
  method: 'GET',
  call: listWorkers,
  consumes: LIST_WORKERS,
});

/** Makes a worker. The same `requestKey` again is answered with the same worker. */
export const WORKER_CREATE = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'createWorker',
  method: 'POST',
  call: createWorker,
  consumes: CREATE_WORKER,
  errorConsumes: WORKERS_REFUSAL,
});

/** Asks for a worker's orderly end, or ends it at once with `force`. */
export const WORKER_END = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'endWorker',
  method: 'POST',
  call: endWorker,
  consumes: END_WORKER,
  errorConsumes: WORKERS_REFUSAL,
});

/** Starts transitioning a live worker to another harness; its open items move to the replacement. */
export const WORKER_TRANSITION = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'transitionWorker',
  method: 'POST',
  call: transitionWorker,
  consumes: TRANSITION_WORKER,
  errorConsumes: WORKERS_REFUSAL,
});

/** Open epics and tickets per holder across all projects, and the worker limit (qits-5414). */
export const WORK_LOADS = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listWorkLoads',
  method: 'GET',
  call: listWorkLoads,
  consumes: LIST_WORK_LOADS,
});
