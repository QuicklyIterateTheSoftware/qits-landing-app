import type { Consumed } from '@qits/angular';
import type {
  GetWorkQueueResponses,
  ListWorkersResponses,
  ListWorkLoadsResponses,
} from '../../api/projects';

/**
 * What the Workers page (qits-5552) reads from qits-projects. Each operation in
 * `workers.operations.ts` declares its list as its `consumes`, and
 * `workers.operations.pact.spec.ts` binds the same lists. To read another field, add it here.
 */

/** `WORK_QUEUE` and `WORK_QUEUE_SET`: the queue as its last pass saw it, and its settings. */
export const GET_WORK_QUEUE = [
  'mode',
  'passedAt',
  'open',
  'settings.perWorker',
  'settings.targetPerWorker',
  'settings.newWorkerAt',
  'settings.workersPerWorkspace',
  'settings.maxWorkerWorkspaces',
  'settings.changedBy',
  'settings.changedAt',
  'settings.harnesses',
  'nextWorker.harness',
  'nextWorker.itemsLeft',
  'nextWorker.reason',
  'nextWorker.passedOver[].harness',
  'nextWorker.passedOver[].reason',
  'quotas[].harness',
  'quotas[].group',
  'quotas[].counts',
  'quotas[].window',
  'quotas[].usedPercent',
  'quotas[].resetsAt',
  'quotas[].reportedAt',
  'quotas[].heldUntil',
  'quotas[].heldBecause',
  'note',
  'items[].qualifiedId',
  'items[].title',
  'items[].status',
  'items[].holder',
  'workers[].id',
  'workers[].had',
  'workers[].note',
  'workers[].waitsFor',
  'workers[].waitsSince',
  'workers[].transitionTarget',
  'workers[].transitionStatus',
  'next[].qualifiedId',
  'next[].title',
  'next[].status',
  'next[].returned',
  'next[].note',
  'waiting',
  'heldUp[].qualifiedId',
  'heldUp[].title',
  'heldUp[].status',
  'heldUp[].note',
  'actions[].at',
  'actions[].text',
] as const;

/** The queue, cut to what the page reads. */
export type WorkQueueView = Consumed<GetWorkQueueResponses[200], typeof GET_WORK_QUEUE>;

/** One usage limit of a harness's provider (qits-5705). */
export type WorkerQuota = WorkQueueView['quotas'][number];

/** What the queue knows of one worker: why it gets no more, and what it waits for. */
export type QueuedWorker = WorkQueueView['workers'][number];

/** `WORKER_LIST`: the workers that have not ended, each with the open items it holds. */
export const LIST_WORKERS = [
  'enabled',
  'workers[].id',
  'workers[].name',
  'workers[].harness',
  'workers[].state',
  'workers[].runState',
  'workers[].activity',
  'workers[].node',
  'workers[].createdAt',
  'workers[].createdBy',
  'workers[].endingAt',
  'workers[].endingBy',
  'workers[].heldBecause',
  'workers[].startRefusal',
  'workers[].lastActivityAt',
  'workers[].memoryMb',
  'workers[].memoryTargetMb',
  'workers[].oomKills',
  'workers[].lastOomMemoryMb',
  'workers[].waitsForQuota',
  'workers[].transitionTarget',
  'workers[].transitionStatus',
  'workers[].openItems[].qualifiedId',
  'workers[].openItems[].title',
  'workers[].openItems[].status',
] as const;

/** The workers, cut to what the page reads. */
export type WorkerList = Consumed<ListWorkersResponses[200], typeof LIST_WORKERS>;

/** One of them. */
export type WorkerEntry = WorkerList['workers'][number];

/** `WORKER_CREATE`: the name of the new worker. */
export const CREATE_WORKER = ['name'] as const;

/** `WORKER_END`: what became of it, and the items that its end leaves to nobody. */
export const END_WORKER = [
  'name',
  'state',
  'leftOver',
  'openItems[].qualifiedId',
  'openItems[].title',
  'openItems[].status',
] as const;

/** `WORKER_TRANSITION`: the worker, now ending for transition, and the items moving over. */
export const TRANSITION_WORKER = [
  'name',
  'state',
  'transitionTarget',
  'transitionStatus',
  'openItems[].qualifiedId',
  'openItems[].title',
  'openItems[].status',
] as const;

/** What a refusal says: the service's own words, and the refusal's name where it has one. */
export const WORKERS_REFUSAL = ['message', 'error'] as const;

/** `WORK_LOADS`: open epics and tickets per holder across all projects, and the worker limit (qits-5414). */
export const LIST_WORK_LOADS = [
  'holders[].assigneeType',
  'holders[].assigneeId',
  'holders[].openItems',
  'perWorker',
] as const;

/** The work loads, cut to what the Assignee picker reads. */
export type WorkLoads = Consumed<ListWorkLoadsResponses[200], typeof LIST_WORK_LOADS>;
