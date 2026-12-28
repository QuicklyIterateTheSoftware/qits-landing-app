import type {
  BackupSyncProjectRepositoriesResponses,
  CreateProjectRepositoryResponses,
  GetProjectBackupAddressResponses,
  SetProjectBackupAddressResponses,
  ReconcileProjectRepositoriesResponses,
} from '../../api/githost';
import type { Consumed } from '@qits/angular';

/**
 * What the app reads from the githost's answers to its repository writes (epic qits-112), which
 * were qits-projects' until qits-3388 (qits-3841). Every read of a project's repositories is the
 * githost's too (`repository-records.consumes.ts`; qits-3387, and the docs reader's since
 * qits-3753). Each
 * operation of `repositories.operations.ts` reads its list through `consume(...)`, and
 * `repositories.operations.pact.spec.ts` binds the same lists.
 */

/**
 * `BACKUP_SYNC` (the githost's `backupSyncProjectRepositories`, qits-2146): the Repositories
 * page nudges every repository's backup after the backup sign-in ends, and Setup's Sync backups
 * does the same; both read how many were scheduled. A refusal is read by its status only.
 */
export const BACKUP_SYNC_PROJECT = ['scheduled'] as const;

/** A scheduled backup sync, cut to what the store reads. */
export type BackupSync = Consumed<
  BackupSyncProjectRepositoriesResponses[202],
  typeof BACKUP_SYNC_PROJECT
>;

/**
 * `CREATE_REPOSITORY` (the githost's `createProjectRepository`, qits-3054): the new repository
 * page reads where the wrapper mounted it, which it says before it opens the Components page.
 */
export const CREATE_PROJECT_REPOSITORY = ['repository.name', 'wrapperPath'] as const;

/** A created repository, cut to what the page reads. */
export type CreatedRepository = Consumed<
  CreateProjectRepositoryResponses[200],
  typeof CREATE_PROJECT_REPOSITORY
>;

/**
 * A refused create's body: the service's own sentence (`detail`: a name taken, a reserved name, a
 * wrapper that moved).
 */
export const CREATE_REPOSITORY_REFUSAL = ['detail'] as const;

/**
 * `RECONCILE_REPOSITORIES` (the githost's `reconcileProjectRepositories`, qits-3054): Setup's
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
  ReconcileProjectRepositoriesResponses[200],
  typeof RECONCILE_PROJECT_REPOSITORIES
>;

/**
 * `BACKUP_ADDRESS` (the githost's `getProjectBackupAddress`, qits-5776): Setup shows where the
 * project's wrapper is backed up, with which sign-in, and who decided that, when and why.
 */
export const GET_BACKUP_ADDRESS = [
  'wrapper',
  'backupUrl',
  'signIn.detail',
  'changes[].repository',
  'changes[].backupUrl',
  'changes[].previousBackupUrl',
  'changes[].decidedBy',
  'changes[].decidedAt',
  'changes[].reason',
] as const;

/** Where a project's wrapper is backed up, cut to what Setup reads. */
export type BackupAddress = Consumed<
  GetProjectBackupAddressResponses[200],
  typeof GET_BACKUP_ADDRESS
>;

/**
 * `SET_BACKUP_ADDRESS` and `REMOVE_BACKUP_ADDRESS` (the githost's `setProjectBackupAddress` and
 * `removeProjectBackupAddress`, qits-5776): what happens to each repository of the project, whether
 * that is only a preview, and with which sign-in the copies are made.
 */
export const CHANGE_BACKUP_ADDRESS = [
  'preview',
  'backupUrl',
  'signIn.detail',
  'repositories[].repository',
  'repositories[].outcome',
  'repositories[].backupUrl',
  'repositories[].previousBackupUrl',
  'repositories[].detail',
] as const;

/** What a change of the address does, cut to what Setup reads. */
export type BackupAddressChanged = Consumed<
  SetProjectBackupAddressResponses[200],
  typeof CHANGE_BACKUP_ADDRESS
>;

/** A refused change's body: the service's own sentence. */
export const BACKUP_ADDRESS_REFUSAL = ['detail'] as const;
