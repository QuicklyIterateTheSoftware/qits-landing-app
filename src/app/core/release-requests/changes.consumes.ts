import type {
  ListCommitChangesResponses,
  GetCommitFileDiffResponses,
  ListReleaseRequestChangesResponses,
  ListReleaseRequestDependencyChangesResponses,
  GetReleaseRequestSubmoduleChangesResponses,
} from '../../api/projects';
import type { Consumed } from '@qits/angular';

/**
 * What the app reads from qits-projects' answers about changed files: a release request's fold, a
 * submodule pin it moves, and a single commit. `changes.operations.ts` declares these lists as its
 * operations' `consumes`, and their pact spec binds exactly them.
 */

/**
 * A changed file, as every file list reads it. `oldSha` and `newSha` are its blobs before and
 * after (null on the side an added or deleted file lacks): an image shows only the sides it has.
 */
const FILE = ['path', 'oldPath', 'changeType', 'oldSha', 'newSha'] as const;

/** A changed file that may be a submodule pin. */
const FILE_WITH_PIN = [
  ...FILE,
  'submodule.repositoryId',
  'submodule.name',
  'submodule.oldSha',
  'submodule.newSha',
  'submodule.detail',
] as const;

const files = <const T extends readonly string[]>(paths: T) =>
  paths.map((path) => `files[].${path}`) as { [K in keyof T]: `files[].${T[K] & string}` };

/**
 * The files a request's fold changes, against the newest release tag not holding it. `base` is
 * that tag's commit (null when the repository never released): a changed image is read there and
 * at `mergedSha`.
 */
export const LIST_RELEASE_REQUEST_CHANGES = [
  'mergedSha',
  'base',
  'baseTag',
  ...files(FILE_WITH_PIN),
  'truncated',
  'detail',
] as const;

/**
 * What the dependency bumps in a request's fold moved (qits-2913): per moved pin its manifest (the
 * Changes tab shows them when that file is chosen), name, the two versions and the upstream
 * repository (null for an external dependency), and per upstream release in between its version,
 * its release request with that request's project (null when unknown) and the tickets its
 * changelog names (each with its title and project, null when unknown; `ticketsRead` false when
 * they could not be read). `detail` says why the list is empty.
 */
export const LIST_RELEASE_REQUEST_DEPENDENCY_CHANGES = [
  'mergedSha',
  'dependencies[].manifestPath',
  'dependencies[].name',
  'dependencies[].from',
  'dependencies[].to',
  'dependencies[].upstreamRepository',
  'dependencies[].versions[].version',
  'dependencies[].versions[].releaseRequestQualifiedId',
  'dependencies[].versions[].releaseRequestProjectSlug',
  'dependencies[].versions[].ticketsRead',
  'dependencies[].versions[].tickets[].qualifiedId',
  'dependencies[].versions[].tickets[].title',
  'dependencies[].versions[].tickets[].projectSlug',
  'detail',
] as const;

/** One file's patch: the fold's, a submodule's, or a commit's. */
export const GET_FILE_DIFF = ['path', 'changeType', 'diff'] as const;

/**
 * A submodule pin the fold moves: the sibling's commits and changed files between the pins. A
 * changed image inside it is read from the sibling (`repositoryId`) at the two pins.
 */
export const GET_SUBMODULE_CHANGES = [
  'repositoryId',
  'name',
  'oldSha',
  'newSha',
  'commits[].hash',
  'commits[].shortHash',
  'commits[].author',
  'commits[].date',
  'commits[].message',
  ...files(FILE),
  'truncated',
  'detail',
] as const;

/**
 * The files one commit changes, against its first parent (`parent`, null for a root commit); a
 * changed image is read at the two.
 */
export const LIST_COMMIT_CHANGES = ['commit', 'parent', ...files(FILE_WITH_PIN)] as const;

/** The fold's changes. */
export type ReleaseChanges = Consumed<
  ListReleaseRequestChangesResponses[200],
  typeof LIST_RELEASE_REQUEST_CHANGES
>;

/** What the fold's dependency bumps moved. */
export type ReleaseDependencyChanges = Consumed<
  ListReleaseRequestDependencyChangesResponses[200],
  typeof LIST_RELEASE_REQUEST_DEPENDENCY_CHANGES
>;

/** One changed file, possibly a submodule pin. */
export type ChangedFile = NonNullable<ReleaseChanges['files']>[number];

/** A file's patch. */
export type FileDiff = Consumed<GetCommitFileDiffResponses[200], typeof GET_FILE_DIFF>;

/** A submodule pin move, expanded. */
export type SubmoduleChanges = Consumed<
  GetReleaseRequestSubmoduleChangesResponses[200],
  typeof GET_SUBMODULE_CHANGES
>;

/** A commit's changes. */
export type CommitChanges = Consumed<ListCommitChangesResponses[200], typeof LIST_COMMIT_CHANGES>;
