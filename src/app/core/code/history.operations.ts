import { qitsOperation } from '@qits/angular';
import { listBranchCommits, listRepositories } from '../../api/projects';
import { LIST_BRANCH_COMMITS, LIST_PLATFORM_REPOSITORIES } from './history.consumes';

/**
 * qits-projects' reads for the code pages (qits-3051): a branch's commits, computed off its mirror
 * (`BRANCH_COMMITS`), and every repository the platform knows (`PLATFORM_REPOSITORIES`).
 * `history.operations.pact.spec.ts` binds each.
 */

/** A branch's commits (`?branch=`). */
export const BRANCH_COMMITS = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'listBranchCommits',
  method: 'GET',
  call: listBranchCommits,
  consumes: LIST_BRANCH_COMMITS,
});

/** Every repository of every project. */
export const PLATFORM_REPOSITORIES = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'listRepositories',
  method: 'GET',
  call: listRepositories,
  consumes: LIST_PLATFORM_REPOSITORIES,
});
