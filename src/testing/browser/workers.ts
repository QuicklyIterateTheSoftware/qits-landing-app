import { recorded } from '@qits/angular/testing/browser';
import { WORK_QUEUES, WORKER_LISTS, type WorkerListCase, type WorkQueueCase } from '../workers';

const provider = 'qits-projects-goservice';

/**
 * Answers of `getWorkQueue` and `listWorkers` for a browser spec (qits-5552), registered as
 * recordings. They start from no recording of qits-projects, so they name no state. Each goes, for
 * `goldenMaster(…)`, once qits-projects records its case.
 */
export const workQueueAnswer = (name: WorkQueueCase) =>
  recorded(WORK_QUEUES[name], { provider, operationId: 'getWorkQueue' });

export const workerListAnswer = (name: WorkerListCase) =>
  recorded(WORKER_LISTS[name], { provider, operationId: 'listWorkers' });
