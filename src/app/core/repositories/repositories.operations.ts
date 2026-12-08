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
  DOCS_READER_NAMES,
  RECONCILE_PROJECT_REPOSITORIES,
} from './repositories.consumes';

/**
 * qits-projects' repository writes declared as operations (qits-2145);
 * `repositories.operations.pact.spec.ts` binds each with the same provider, operationId and
 * `consumes`. They stay on qits-projects until the githost becomes the writer of repositories
 * (qits-3388); the reads moved to the githost (`repository-records.operations.ts`, qits-3387), but
 * the docs reader's (`DOCS_READER_REPOSITORIES`).
 */

/**
 * The project's repositories (`listProjectRepositories`), as far as the docs reader reads them
 * (`DOCS_READER_NAMES`): each one's name, and the wrapper and its main branch. The one read of a
 * project's repositories left on qits-projects (qits-3387): see `DOCS_READER_NAMES`.
 */
export const DOCS_READER_REPOSITORIES = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'listProjectRepositories',
  method: 'GET',
  call: listProjectRepositories,
  consumes: DOCS_READER_NAMES,
});

/**
 * Pushes every repository of the project to its backup remote (`backupSyncProject`): the
 * Repositories page's nudge after the backup sign-in ends, which reads how many were scheduled.
 * A write: stays on qits-projects until qits-3388.
 */
export const BACKUP_SYNC = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'backupSyncProject',
  method: 'POST',
  call: postProjectsApiProjectsByProjectIdRepositoriesBackupSync,
  consumes: BACKUP_SYNC_PROJECT,
});

/**
 * Adds a repository to the project (`createProjectRepository`, qits-3054): born blank on the git
 * host (`name`) or attached from a clone url (`url`), never both, with its archetype and an
 * optional component. A 400 carries the service's reason as `message`. A write: stays on
 * qits-projects until qits-3388.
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
 * Deletes a repository (`deleteRepository`, qits-3087): its row, workspaces, mirror, wrapper entry
 * and its bare repository on the git host. Setup offers it only for a repository the wrapper does
 * not name. Nothing of the answer is read. A write: stays on qits-projects until qits-3388.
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
 * name comes back UNDECLARED). A write: stays on qits-projects until qits-3388.
 */
export const RECONCILE_REPOSITORIES = qitsOperation({
  provider: 'qits-projects-service',
  operationId: 'reconcileProjectRepositories',
  method: 'POST',
  call: postProjectsApiProjectsByProjectIdRepositoriesReconcile,
  consumes: RECONCILE_PROJECT_REPOSITORIES,
});
