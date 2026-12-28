import { NOTHING, qitsOperation } from '@qits/angular';
import {
  backupSyncProjectRepositories,
  createProjectRepository,
  deleteProjectRepository,
  getProjectBackupAddress,
  reconcileProjectRepositories,
  removeProjectBackupAddress,
  setProjectBackupAddress,
} from '../../api/githost';
import {
  BACKUP_ADDRESS_REFUSAL,
  BACKUP_SYNC_PROJECT,
  CHANGE_BACKUP_ADDRESS,
  CREATE_PROJECT_REPOSITORY,
  CREATE_REPOSITORY_REFUSAL,
  GET_BACKUP_ADDRESS,
  RECONCILE_PROJECT_REPOSITORIES,
} from './repositories.consumes';

/**
 * The githost's repository writes declared as operations (qits-2145);
 * `repositories.operations.pact.spec.ts` binds each with the same provider, operationId and
 * `consumes`. They were qits-projects' until the githost became the writer of repositories
 * (qits-3388), and qits-projects no longer serves them (qits-3841); every read of a project's
 * repositories is the githost's too (`repository-records.operations.ts`; qits-3387, qits-3753).
 * Each takes the project's slug as `project`, and a repository's name beside it (qits-4946).
 */

/**
 * Pushes every repository of the project to its backup remote (`backupSyncProjectRepositories`):
 * the Repositories page's nudge after the backup sign-in ends, and Setup's Sync backups, which read
 * how many were scheduled.
 */
export const BACKUP_SYNC = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'backupSyncProjectRepositories',
  method: 'POST',
  call: backupSyncProjectRepositories,
  consumes: BACKUP_SYNC_PROJECT,
});

/**
 * Adds a blank repository to the project and mounts it in the wrapper (`createProjectRepository`,
 * qits-3054): its name, its archetype and an optional component. The githost creates blank
 * repositories only (no clone url). A refusal carries the service's code as `error` and its
 * sentence as `detail`.
 */
export const CREATE_REPOSITORY = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'createProjectRepository',
  method: 'POST',
  call: createProjectRepository,
  consumes: CREATE_PROJECT_REPOSITORY,
  errorConsumes: CREATE_REPOSITORY_REFUSAL,
});

/**
 * Deletes a repository (`deleteProjectRepository`, qits-3087): its row, its names and its bare.
 * Setup offers it only for a repository the wrapper does not name (the githost refuses one it
 * still declares, `still-declared`). Nothing of the answer is read.
 */
export const DELETE_REPOSITORY = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'deleteProjectRepository',
  method: 'DELETE',
  call: deleteProjectRepository,
  consumes: NOTHING,
});

/**
 * Reconciles the project's repositories with its wrapper's `.gitmodules`
 * (`reconcileProjectRepositories`, qits-3054): adopts and re-classifies, and reports each entry. A
 * per-entry failure is still a 200; it deletes nothing (a repository the wrapper does not name
 * comes back UNDECLARED).
 */
export const RECONCILE_REPOSITORIES = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'reconcileProjectRepositories',
  method: 'POST',
  call: reconcileProjectRepositories,
  consumes: RECONCILE_PROJECT_REPOSITORIES,
});

/** Where the project's wrapper is backed up (`getProjectBackupAddress`, qits-5776). */
export const BACKUP_ADDRESS = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'getProjectBackupAddress',
  method: 'GET',
  call: getProjectBackupAddress,
  consumes: GET_BACKUP_ADDRESS,
});

/**
 * Sets where the project's wrapper is backed up, and so its other repositories
 * (`setProjectBackupAddress`, qits-5776). Without `confirm` it changes nothing and answers what
 * would be copied. A refusal carries the service's sentence as `detail`.
 */
export const SET_BACKUP_ADDRESS = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'setProjectBackupAddress',
  method: 'PUT',
  call: setProjectBackupAddress,
  consumes: CHANGE_BACKUP_ADDRESS,
  errorConsumes: BACKUP_ADDRESS_REFUSAL,
});

/**
 * Ends the project's copies (`removeProjectBackupAddress`, qits-5776); what is on the forge stays.
 * Without `confirm` it changes nothing and answers which would end.
 */
export const REMOVE_BACKUP_ADDRESS = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'removeProjectBackupAddress',
  method: 'DELETE',
  call: removeProjectBackupAddress,
  consumes: CHANGE_BACKUP_ADDRESS,
  errorConsumes: BACKUP_ADDRESS_REFUSAL,
});
