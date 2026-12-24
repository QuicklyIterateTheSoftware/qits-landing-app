import type { ListProjectRepositoryRecordsResponses } from '../../api/githost';
import type { Consumed } from '@qits/angular';

/**
 * What the app reads from the githost's repository rows (qits-3387, epic qits-3368): a project's
 * rows, each with whether its wrapper declares it, and the wrapper's catalog
 * (`listProjectRepositoryRecords`, the same shape qits-projects' `listProjectRepositories`
 * answered). Each operation of `repository-records.operations.ts` reads its list through
 * `consume(...)`, so it cannot read any other field, and `repository-records.operations.pact.spec.ts`
 * binds the same lists. To read another field, add it here.
 *
 * `PROJECT_REPOSITORIES` (`repository-records.operations.ts`, qits-2146; the release request page
 * too):
 * - the Repositories page shows each repository as a card (name, archetype, backup state, when the
 *   last backup ran and last succeeded, and how many commits its twin misses after a failure; clone URL, backup URL and main branch in its expandable section), placed in a tree by the wrapper's paths
 *   (`components/<component>/<name>`), the wrapper itself at the top; above it, when a backup's
 *   token is missing or refused (`lastBackup.detail` tells a missing egress secret apart), a
 *   prefilled link to GitHub's token form for the backup organisation (qits-3838);
 * - the UI builder (qits-1951) reads each repository's `component`: a frontend other than the
 *   project's landing app shows only the calls to providers of its own component.
 */
export const LIST_PROJECT_REPOSITORIES = [
  'entries[].repository.id',
  'entries[].repository.name',
  'entries[].repository.projectSlug',
  'entries[].repository.archetype',
  'entries[].repository.component',
  'entries[].repository.mainBranch',
  'entries[].repository.backupUrl',
  'entries[].repository.cloneUrl',
  'entries[].repository.lastBackup.outcome',
  'entries[].repository.lastBackup.at',
  'entries[].repository.lastBackup.detail',
  'entries[].repository.lastBackup.succeededAt',
  'entries[].repository.lastBackup.unsyncedCommits',
  'wrapper.repositoryName',
  'wrapper.entries[].path',
  'wrapper.entries[].repositoryName',
] as const;

/**
 * `LIST_PROJECT_WRAPPER` (`repository-records.operations.ts`, qits-2143), the Agents page's own
 * read of the project's repositories: which repository is the wrapper (`wrapper.repositoryName`),
 * whose slots and agents the page then reads, and that repository's row (`entries[].repository`: its
 * `name`, its `projectSlug`, its `id` for a push that names no name) with its main branch, the branch
 * a commit to which reads the list again (`SCMPublishCommit`, `movesWrapper`). A part of `LIST_PROJECT_REPOSITORIES`, so its pact
 * interaction binds only these.
 */
export const PROJECT_WRAPPER = [
  'entries[].repository.id',
  'entries[].repository.name',
  'entries[].repository.projectSlug',
  'entries[].repository.mainBranch',
  'wrapper.repositoryName',
] as const satisfies readonly (typeof LIST_PROJECT_REPOSITORIES)[number][];

/**
 * `PROJECT_CARD_REPOSITORIES` (`repository-records.operations.ts`), a project card's read of the
 * project's repositories: what `PROJECT_WRAPPER` reads, and whether each repository is archived.
 * The card counts only the live ones as components and sums the archived ones' lines of code in a
 * row of their own.
 */
export const PROJECT_CARD = [...PROJECT_WRAPPER, 'entries[].repository.archived'] as const;

/**
 * `PROJECT_REPOSITORY_NAMES` (`repository-records.operations.ts`, qits-2336), the Docs pages' read
 * of the project's repositories: each one's name (a repository's Docs page finds the address's
 * name, the project's Docs page names a site's publisher only when the project holds it, and the
 * docs reader hands a contracts or routes site off only to a repository of the project, qits-3753),
 * and what `movesWrapper` reads to follow a commit to the wrapper's main branch. A part of
 * `LIST_PROJECT_REPOSITORIES`, so its pact interactions bind only these.
 */
export const REPOSITORY_NAMES = PROJECT_WRAPPER;

/**
 * `PROJECT_REPOSITORY_PAGE` (`repository-records.operations.ts`, qits-2478), a repository page's
 * read of the project's repositories: each one's name (the address's is found by it) and archetype
 * (which decides the page's links), and what `movesWrapper` reads. A part of
 * `LIST_PROJECT_REPOSITORIES`, so its pact interactions bind only these.
 */
export const REPOSITORY_PAGE = [
  ...REPOSITORY_NAMES,
  'entries[].repository.archetype',
] as const satisfies readonly (typeof LIST_PROJECT_REPOSITORIES)[number][];

/**
 * The project's repositories as Setup lists the ones its wrapper does not name (qits-3087): each
 * one's id, its name and whether the wrapper's `.gitmodules` names it (`declared`).
 */
export const UNDECLARED_REPOSITORIES = [
  'entries[].repository.id',
  'entries[].repository.name',
  'entries[].declared',
] as const;

type Answer = Consumed<
  ListProjectRepositoryRecordsResponses[200],
  typeof LIST_PROJECT_REPOSITORIES
>;

/** One repository entry, cut to what the store reads. */
export type RepositoryEntry = NonNullable<Answer['entries']>[number];

/** The wrapper's view, cut to what the store reads: its name, and its entries' paths and names. */
export type WrapperView = NonNullable<Answer['wrapper']>;

export type DeclaredEntries = Consumed<
  ListProjectRepositoryRecordsResponses[200],
  typeof UNDECLARED_REPOSITORIES
>;

/** One repository of {@link DeclaredEntries}. */
export type DeclaredEntry = NonNullable<DeclaredEntries['entries']>[number];
