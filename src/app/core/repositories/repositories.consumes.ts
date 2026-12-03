import type {
  CreateProjectRepositoryResponses,
  PostProjectsApiProjectsByProjectIdRepositoriesReconcileResponses,
  ListProjectRepositoriesResponses,
  PostProjectsApiProjectsByProjectIdRepositoriesBackupSyncResponses,
} from '../../api/projects';
import type { Consumed } from '@qits/angular';

/**
 * What the app reads from qits-projects' repositories answer (epic qits-112). Each operation of
 * `repositories.operations.ts` reads its list through `consume(...)`, so it cannot read any other
 * field, and `repositories.operations.pact.spec.ts` binds the same lists. To read another field,
 * add it here.
 *
 * `PROJECT_REPOSITORIES` (`repositories.operations.ts`, qits-2146; the release request page too):
 * - the Repositories page shows each repository as a card (name, archetype, backup state; clone URL, backup URL
 *   and main branch in its expandable section), placed in a tree by the wrapper's paths
 *   (`components/<component>/<name>`), the wrapper itself at the top;
 * - the UI builder (qits-1951) reads each repository's `component`: a frontend other than the
 *   project's landing app shows only the calls to providers of its own component.
 */
export const LIST_PROJECT_REPOSITORIES = [
  'entries[].repository.id',
  'entries[].repository.name',
  'entries[].repository.archetype',
  'entries[].repository.component',
  'entries[].repository.mainBranch',
  'entries[].repository.backupUrl',
  'entries[].repository.cloneUrl',
  'entries[].repository.lastBackup.outcome',
  'wrapper.repositoryId',
  'wrapper.entries[].path',
  'wrapper.entries[].repositoryId',
] as const;

/**
 * `LIST_PROJECT_WRAPPER` (`repositories.operations.ts`, qits-2143), the Agents page's own read of
 * the project's repositories: which repository is the wrapper (`wrapper.repositoryId`), whose slots
 * and agents the page then reads, and that repository's main branch (`entries[].repository.id`,
 * `mainBranch`), the branch a commit to which reads the list again (`SCMPublishCommit`,
 * `movesWrapper`). A part of `LIST_PROJECT_REPOSITORIES`, so its pact interaction
 * binds only these.
 *
 * A project card reads the same (qits-2146): it counts the entries and sums their lines of code by
 * repository id, and reads its count again after a commit to the wrapper's main branch.
 */
export const PROJECT_WRAPPER = [
  'entries[].repository.id',
  'entries[].repository.mainBranch',
  'wrapper.repositoryId',
] as const satisfies readonly (typeof LIST_PROJECT_REPOSITORIES)[number][];

/**
 * `PROJECT_REPOSITORY_NAMES` (`repositories.operations.ts`, qits-2336), the Docs pages' read of the
 * project's repositories: each one's name (a repository's Docs page finds the address's name, the
 * project's Docs page names a site's publisher only when the project holds it), and what
 * `movesWrapper` reads to follow a commit to the wrapper's main branch. A part of
 * `LIST_PROJECT_REPOSITORIES`, so its pact interactions bind only these.
 */
export const REPOSITORY_NAMES = [
  ...PROJECT_WRAPPER,
  'entries[].repository.name',
] as const satisfies readonly (typeof LIST_PROJECT_REPOSITORIES)[number][];

/**
 * `PROJECT_REPOSITORY_PAGE` (`repositories.operations.ts`, qits-2478), a repository page's read of
 * the project's repositories: each one's name (the address's is found by it) and archetype (which
 * decides the page's links), and what `movesWrapper` reads. A part of `LIST_PROJECT_REPOSITORIES`,
 * so its pact interactions bind only these.
 */
export const REPOSITORY_PAGE = [
  ...REPOSITORY_NAMES,
  'entries[].repository.archetype',
] as const satisfies readonly (typeof LIST_PROJECT_REPOSITORIES)[number][];

type Answer = Consumed<ListProjectRepositoriesResponses[200], typeof LIST_PROJECT_REPOSITORIES>;

/** One repository entry, cut to what the store reads. */
export type RepositoryEntry = NonNullable<Answer['entries']>[number];

/** The wrapper's view, cut to what the store reads: its id and its entries' paths. */
export type WrapperView = NonNullable<Answer['wrapper']>;

/**
 * `BACKUP_SYNC` (qits-projects' `backupSyncProject`, qits-2146): the Repositories
 * page nudges every repository's backup after the backup sign-in ends, and reads how many were
 * scheduled. A refusal (404 for a project it does not know, 403 without the role) binds the status
 * only.
 */
/**
 * The project's repositories as Setup lists the ones its wrapper does not name (qits-3087): each
 * one's id, its name and whether the wrapper's `.gitmodules` names it (`declared`).
 */
export const UNDECLARED_REPOSITORIES = [
  'entries[].repository.id',
  'entries[].repository.name',
  'entries[].declared',
] as const;

export type DeclaredEntries = Consumed<
  ListProjectRepositoriesResponses[200],
  typeof UNDECLARED_REPOSITORIES
>;

/** One repository of {@link DeclaredEntries}. */
export type DeclaredEntry = NonNullable<DeclaredEntries['entries']>[number];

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
