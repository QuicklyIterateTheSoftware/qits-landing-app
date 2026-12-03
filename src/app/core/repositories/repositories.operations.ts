import { NOTHING, qitsOperation } from '@qits/angular';
import {
  createProjectRepository,
  deleteProjectsApiRepositoriesByRepoId,
  listProjectRepositories,
  postProjectsApiProjectsByProjectIdRepositoriesBackupSync,
  postProjectsApiProjectsByProjectIdRepositoriesReconcile,
} from '../../api/projects';
import {
  BACKUP_SYNC_PROJECT,
  CREATE_PROJECT_REPOSITORY,
  CREATE_REPOSITORY_REFUSAL,
  LIST_PROJECT_REPOSITORIES,
  PROJECT_WRAPPER,
  RECONCILE_PROJECT_REPOSITORIES,
  REPOSITORY_NAMES,
  REPOSITORY_PAGE,
  UNDECLARED_REPOSITORIES,
} from './repositories.consumes';

/**
 * qits-projects' repository reads and writes declared as operations (qits-2145), for the pages
 * that read through `qitsResource` (qits-2143, qits-2146);
 * `repositories.operations.pact.spec.ts` binds each with the same provider, operationId and
 * `consumes`.
 */

/**
 * The project's repositories (`listProjectRepositories`), as far as the Agents page and a project
 * card read them (`PROJECT_WRAPPER`): which one is the wrapper, and its main branch (whose commits
 * read the list again), and each repository's id (the card counts them and sums their lines).
 */
export const LIST_PROJECT_WRAPPER = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'listProjectRepositories',
  method: 'GET',
  call: listProjectRepositories,
  consumes: PROJECT_WRAPPER,
});

/**
 * The project's repositories (`listProjectRepositories`) whole (`LIST_PROJECT_REPOSITORIES`): the
 * Repositories page's cards and tree, and the UI builder's scope (each repository's component).
 */
export const PROJECT_REPOSITORIES = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'listProjectRepositories',
  method: 'GET',
  call: listProjectRepositories,
  consumes: LIST_PROJECT_REPOSITORIES,
});

/**
 * The project's repositories (`listProjectRepositories`), as far as the Docs pages read them
 * (`REPOSITORY_NAMES`, qits-2336): each one's name, and the wrapper and its main branch.
 */
export const PROJECT_REPOSITORY_NAMES = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'listProjectRepositories',
  method: 'GET',
  call: listProjectRepositories,
  consumes: REPOSITORY_NAMES,
});

/**
 * Pushes every repository of the project to its backup remote (`backupSyncProject`): the
 * Repositories page's nudge after the backup sign-in ends, which reads how many were scheduled.
 */
export const BACKUP_SYNC = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'backupSyncProject',
  method: 'POST',
  call: postProjectsApiProjectsByProjectIdRepositoriesBackupSync,
  consumes: BACKUP_SYNC_PROJECT,
});

/**
 * The project's repositories (`listProjectRepositories`), as far as a repository's page reads them
 * (`REPOSITORY_PAGE`, qits-2478): each one's name and archetype, and the wrapper and its main branch.
 */
export const PROJECT_REPOSITORY_PAGE = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'listProjectRepositories',
  method: 'GET',
  call: listProjectRepositories,
  consumes: REPOSITORY_PAGE,
});

/**
 * Adds a repository to the project (`createProjectRepository`, qits-3054): born blank on the git
 * host (`name`) or attached from a clone url (`url`), never both, with its archetype and an
 * optional component. A 400 carries the service's reason as `message`.
 */
export const CREATE_REPOSITORY = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'createProjectRepository',
  method: 'POST',
  call: createProjectRepository,
  consumes: CREATE_PROJECT_REPOSITORY,
  errorConsumes: CREATE_REPOSITORY_REFUSAL,
});

/**
 * The project's repositories (`listProjectRepositories`), as Setup reads them for the ones its
 * wrapper does not name (`UNDECLARED_REPOSITORIES`, qits-3087).
 */
export const SETUP_REPOSITORIES = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'listProjectRepositories',
  method: 'GET',
  call: listProjectRepositories,
  consumes: UNDECLARED_REPOSITORIES,
});

/**
 * Deletes a repository (`deleteRepository`, qits-3087): its row, workspaces, mirror, wrapper entry
 * and its bare repository on the git host. Setup offers it only for a repository the wrapper does
 * not name. Nothing of the answer is read.
 */
export const DELETE_REPOSITORY = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'deleteRepository',
  method: 'DELETE',
  call: deleteProjectsApiRepositoriesByRepoId,
  consumes: NOTHING,
});

/**
 * Reconciles the project's repositories with its wrapper's `.gitmodules`
 * (`reconcileProjectRepositories`, qits-3054): adopts, creates and re-classifies, and reports each
 * entry. A per-entry failure is still a 200; it deletes nothing (a repository the wrapper does not
 * name comes back UNDECLARED).
 */
export const RECONCILE_REPOSITORIES = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'reconcileProjectRepositories',
  method: 'POST',
  call: postProjectsApiProjectsByProjectIdRepositoriesReconcile,
  consumes: RECONCILE_PROJECT_REPOSITORIES,
});
