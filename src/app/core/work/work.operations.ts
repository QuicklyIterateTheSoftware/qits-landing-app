import { qitsOperation } from '@qits/angular';
import {
  addWorkComment,
  getWork,
  listProjectWork,
  listWork,
  patchWork,
  setWorkStatus,
} from '../../api/projects';
import { GET_ITEM_NEEDS, GET_WORK, WORK_COMMENT } from './work-detail.consumes';
import { PATCH_WORK_INSPIRATION, WORK_REFUSAL } from './work-writes.consumes';
import {
  LIST_ERROR_ISSUE_TICKETS,
  LIST_OPEN_ISSUES,
  PROJECT_CARD_WORK as PROJECT_CARD_WORK_PATHS,
  SET_WORK_STATUS,
} from './work.consumes';

/**
 * qits-projects' work reads and writes declared as operations (qits-2145), for the components that
 * read through `qitsResource` and write through `qitsMutation` instead of `WorkStore`,
 * `WorkDetailStore` and `WorkWritesStore` (qits-2146); `work.operations.pact.spec.ts` binds each
 * with the same provider, operationId and `consumes`, except `SET_WORK_INSPIRATION`, which no
 * recording holds yet (see there).
 */

/**
 * A project's work (`listProjectWork`), as a project card reads it: its REFINED items
 * (`REFINED_WORK`, qits-5108), of which it counts those that count as work (`countsAsWork`).
 */
export const PROJECT_CARD_WORK = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listProjectWork',
  method: 'GET',
  call: listProjectWork,
  consumes: PROJECT_CARD_WORK_PATHS,
});

/**
 * The OPEN issues of all projects (`listWork` with `archetype=ISSUE&status=OPEN`,
 * `OPEN_ISSUES_ONLY`, qits-5417), as the Desk's open issues read them (qits-1819) and the desk icon
 * counts them (`AllOpenIssues`), which `openIssues` still narrows to the OPEN issues.
 */
export const OPEN_ISSUES = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listWork',
  method: 'GET',
  call: listWork,
  consumes: LIST_OPEN_ISSUES,
});

/**
 * The tickets made from one error issue (`listProjectWork` with `errorIssue`, its fingerprint,
 * qits-2538), as the issue page lists them: each by its qualified id, status and title.
 */
export const ERROR_ISSUE_TICKETS = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listProjectWork',
  method: 'GET',
  call: listProjectWork,
  consumes: LIST_ERROR_ISSUE_TICKETS,
});

/**
 * One work item (`getWork`, by qualified id), as the work item page reads it (`GET_WORK`): the
 * Desk's open issues show each issue's description from it.
 */
export const WORK_ITEM = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'getWork',
  method: 'GET',
  call: getWork,
  consumes: GET_WORK,
});

/** One work item's needs (`getWork`, by qualified id), for what its agent waits on (qits-2494). */
export const ITEM_NEEDS = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'getWork',
  method: 'GET',
  call: getWork,
  consumes: GET_ITEM_NEEDS,
});

/** A comment on a work item's thread (`addWorkComment`): the comment as written. */
export const ADD_WORK_COMMENT = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'addWorkComment',
  method: 'POST',
  call: addWorkComment,
  consumes: WORK_COMMENT,
});

/** A work item's move to another status (`setWorkStatus`): the status it now holds. */
export const MOVE_WORK = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'setWorkStatus',
  method: 'POST',
  call: setWorkStatus,
  consumes: SET_WORK_STATUS,
});

/**
 * Names an idea as a work item's inspiration, or clears it with `null` (`patchWork`, a JSON merge
 * patch of `inspiredBy` alone; every archetype, qits-1792); a refusal carries the service's
 * `message`.
 */
export const SET_WORK_INSPIRATION = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'patchWork',
  method: 'PATCH',
  call: patchWork,
  consumes: PATCH_WORK_INSPIRATION,
  errorConsumes: WORK_REFUSAL,
});
