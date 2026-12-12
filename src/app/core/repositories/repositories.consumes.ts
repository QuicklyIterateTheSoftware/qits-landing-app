import type {
  CreateProjectRepositoryResponses,
  PostProjectsApiProjectsByProjectIdRepositoriesReconcileResponses,
  PostProjectsApiProjectsByProjectIdRepositoriesBackupSyncResponses,
} from '../../api/projects';
import type { Consumed } from '@qits/angular';

/**
 * What the app reads from qits-projects' answers to its repository writes (epic qits-112), which
 * stay on qits-projects until qits-3388. Every read of a project's repositories is the githost's
 * (`repository-records.consumes.ts`; qits-3387, and the docs reader's since qits-3753). Each
 * operation of `repositories.operations.ts` reads its list through `consume(...)`, and
 * `repositories.operations.pact.spec.ts` binds the same lists.
 */

/**
 * `BACKUP_SYNC` (qits-projects' `backupSyncProject`, qits-2146): the Repositories
 * page nudges every repository's backup after the backup sign-in ends, and reads how many were
 * scheduled. A refusal (404 for a project it does not know, 403 without the role) binds the status
 * only.
 */
export const BACKUP_SYNC_PROJECT = ['scheduled'] as const;

/** A scheduled backup sync, cut to what the store reads. */
export type BackupSync = Consumed<
  PostProjectsApiProjectsByProjectIdRepositoriesBackupSyncResponses[202],
  typeof BACKUP_SYNC_PROJECT
>;

/**
 * `CREATE_REPOSITORY` (qits-projects' `createProjectRepository`, qits-3054): the new repository
 * page reads where the wrapper mounted it, which it says before it opens the Components page.
 */
export const CREATE_PROJECT_REPOSITORY = ['repository.name', 'wrapperPath'] as const;

/** A created repository, cut to what the page reads. */
export type CreatedRepository = Consumed<
  CreateProjectRepositoryResponses[200],
  typeof CREATE_PROJECT_REPOSITORY
>;

/** A refused create's body: the service's own sentence (a name taken, a url it cannot clone). */
export const CREATE_REPOSITORY_REFUSAL = ['message'] as const;

/**
 * `RECONCILE_REPOSITORIES` (qits-projects' `reconcileProjectRepositories`, qits-3054): Setup's
 * Reconcile from the wrapper reports every wrapper entry it touched, by path (or by name for an
 * entry the wrapper does not name), with its outcome (KEPT, ADOPTED, CREATED, UNDECLARED, …), its
 * component and archetype, and a warning when one went wrong.
 */
export const RECONCILE_PROJECT_REPOSITORIES = [
  'entries[].path',
  'entries[].name',
  'entries[].outcome',
  'entries[].component',
  'entries[].archetype',
  'entries[].warning',
] as const;

/** A reconcile's report, cut to what Setup reads. */
export type ReconcileReport = Consumed<
  PostProjectsApiProjectsByProjectIdRepositoriesReconcileResponses[200],
  typeof RECONCILE_PROJECT_REPOSITORIES
>;
