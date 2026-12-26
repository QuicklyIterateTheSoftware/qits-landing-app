import { qitsOperation } from '@qits/angular';
import {
  getReleaseRequestChangeDiff,
  getReleaseRequestContractChanges,
  getReleaseRequestSubmoduleChangeDiff,
  getReleaseRequestSubmoduleChanges,
  listReleaseRequestChanges,
  listReleaseRequestDependencyChanges,
} from '../../api/release';
import {
  GET_CONTRACT_CHANGES,
  GET_FILE_DIFF,
  GET_SUBMODULE_CHANGES,
  LIST_RELEASE_REQUEST_CHANGES,
  LIST_RELEASE_REQUEST_DEPENDENCY_CHANGES,
} from './changes.consumes';

/**
 * qits-release's change reads declared as operations (qits-2145, qits-3381): what a release
 * request's fold changes, read by the Changes tab (`app-release-changes`) through its own
 * `qitsResource`s. `changes.operations.pact.spec.ts` binds each with the same provider,
 * operationId and `consumes`. Each answer is a fact about a fold, so no event reads one again: a
 * re-fold is a new fold, so new params.
 */

/** The files the fold changes, one page from `?offset=` on (`release-change-pages.ts` reads all). */
export const RELEASE_CHANGES = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listReleaseRequestChanges',
  method: 'GET',
  call: listReleaseRequestChanges,
  consumes: LIST_RELEASE_REQUEST_CHANGES,
});

/**
 * What the dependency bumps in the fold moved (qits-2913): the Changes tab shows a manifest's
 * moved pins, with the upstream releases and tickets they pull in, instead of its text diff.
 */
export const RELEASE_DEPENDENCY_CHANGES = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listReleaseRequestDependencyChanges',
  method: 'GET',
  call: listReleaseRequestDependencyChanges,
  consumes: LIST_RELEASE_REQUEST_DEPENDENCY_CHANGES,
});

/** One file's patch in the fold (`?path=`). */
export const RELEASE_FILE_DIFF = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestChangeDiff',
  method: 'GET',
  call: getReleaseRequestChangeDiff,
  consumes: GET_FILE_DIFF,
});

/** A submodule pin the fold moves: the two pins and the sibling's commits between them. */
export const SUBMODULE_CHANGES = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestSubmoduleChanges',
  method: 'GET',
  call: getReleaseRequestSubmoduleChanges,
  consumes: GET_SUBMODULE_CHANGES,
});

/** One file's patch inside a moved pin, in the sibling. */
export const SUBMODULE_FILE_DIFF = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestSubmoduleChangeDiff',
  method: 'GET',
  call: getReleaseRequestSubmoduleChangeDiff,
  consumes: GET_FILE_DIFF,
});

/** The pacts and provider states the fold adds, removes and changes, on the Reports tab (qits-5227). */
export const CONTRACT_CHANGES = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestContractChanges',
  method: 'GET',
  call: getReleaseRequestContractChanges,
  consumes: GET_CONTRACT_CHANGES,
});
