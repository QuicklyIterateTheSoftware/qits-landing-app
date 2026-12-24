import { qitsOperation } from '@qits/angular';
import {
  getRepository,
  getRepositoryFile,
  getRepositoryTree,
  listRepositories,
  listTags,
} from '../../api/githost';
import {
  DESCRIBE_REPOSITORY,
  GET_REPOSITORY_FILE,
  GET_REPOSITORY_TREE,
  LIST_STORED_REPOSITORIES,
  LIST_TAGS,
} from './code.consumes';

/**
 * qits-githost's browse reads, for the Code page (`components/<repo>/code`) and the orphaned
 * repositories page (`setup/orphaned-repositories`), qits-3051. `code.operations.pact.spec.ts`
 * binds each with the same provider, operationId and `consumes`. A repository is addressed by its
 * name, with its project's slug as `project` (`githostAddress`, qits-4946).
 */

/** The repository's default branch and branches. */
export const REPOSITORY_BRANCHES = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'getRepository',
  method: 'GET',
  call: getRepository,
  consumes: DESCRIBE_REPOSITORY,
});

/** The repository's tags, newest first. */
export const REPOSITORY_TAGS = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'listTags',
  method: 'GET',
  call: listTags,
  consumes: LIST_TAGS,
});

/** Every file path at a rev (a branch, `refs/tags/<tag>` or a commit sha). */
export const REPOSITORY_TREE = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'getRepositoryTree',
  method: 'GET',
  call: getRepositoryTree,
  consumes: GET_REPOSITORY_TREE,
});

/** One file's text at a rev; over 2 MB or binary, only its size. */
export const REPOSITORY_FILE = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'getRepositoryFile',
  method: 'GET',
  call: getRepositoryFile,
  consumes: GET_REPOSITORY_FILE,
});

/** Every repository the git host stores. */
export const STORED_REPOSITORIES = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'listRepositories',
  method: 'GET',
  call: listRepositories,
  consumes: LIST_STORED_REPOSITORIES,
});
