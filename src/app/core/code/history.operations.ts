import { qitsOperation } from '@qits/angular';
import {
  getCommitFileDiff,
  listBranchCommits,
  listCommitChanges,
  listRepositoryRecords,
} from '../../api/githost';
import {
  GET_COMMIT_FILE_DIFF,
  HISTORY_REFUSAL,
  LIST_BRANCH_COMMITS,
  LIST_COMMIT_CHANGES,
  LIST_NAMED_REPOSITORIES,
  LIST_PLATFORM_REPOSITORIES,
} from './history.consumes';

/**
 * The githost's history reads and its repository catalogue (qits-3051; the githost's since
 * qits-3387, qits-projects' before): a branch's commits (`BRANCH_COMMITS`), one commit's files
 * (`COMMIT_CHANGES`) and a file's patch (`COMMIT_FILE_DIFF`), read straight from git, and every
 * repository row the platform knows (`PLATFORM_REPOSITORIES`). `history.operations.pact.spec.ts`
 * binds each. A commit is a fact, so no event reads its changes again.
 */

/** A branch's commits (`?branch=`). */
export const BRANCH_COMMITS = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'listBranchCommits',
  method: 'GET',
  call: listBranchCommits,
  consumes: LIST_BRANCH_COMMITS,
  errorConsumes: HISTORY_REFUSAL,
});

/** The files one commit changes against its first parent. */
export const COMMIT_CHANGES = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'listCommitChanges',
  method: 'GET',
  call: listCommitChanges,
  consumes: LIST_COMMIT_CHANGES,
  errorConsumes: HISTORY_REFUSAL,
});

/** One file's patch in one commit (`?path=`). */
export const COMMIT_FILE_DIFF = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'getCommitFileDiff',
  method: 'GET',
  call: getCommitFileDiff,
  consumes: GET_COMMIT_FILE_DIFF,
  errorConsumes: HISTORY_REFUSAL,
});

/** Every repository row of every project (`listRepositoryRecords`). */
export const PLATFORM_REPOSITORIES = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'listRepositoryRecords',
  method: 'GET',
  call: listRepositoryRecords,
  consumes: LIST_PLATFORM_REPOSITORIES,
});

/** The same rows, by what a text calls each repository (`RefKinds`, qits-5272). */
export const NAMED_REPOSITORIES = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'listRepositoryRecords',
  method: 'GET',
  call: listRepositoryRecords,
  consumes: LIST_NAMED_REPOSITORIES,
});
