import type {
  GetCommitFileDiffResponses,
  ListBranchCommitsResponses,
  ListCommitChangesResponses,
  ListRepositoryRecordsResponses,
} from '../../api/githost';
import type { Consumed } from '@qits/angular';

/**
 * What the code pages read from the githost's history and repository rows (qits-3051; from the
 * githost since qits-3387, qits-projects' before): a branch's commits (the Commits page), one
 * commit's files and a file's patch (`app-commit-changes`), and the platform's repository
 * catalogue (the orphaned repositories page). `history.operations.ts` declares these lists as
 * `consumes`, and `history.operations.pact.spec.ts` binds exactly them.
 */

/**
 * A branch's commits: the whole history on the default branch (`parent` null), else only what its
 * parent does not hold yet. Per commit its sha, author, date, message, touched files and parents.
 * `truncated`: the githost gives at most 1000, and says when more were there.
 */
export const LIST_BRANCH_COMMITS = [
  'branch',
  'parent',
  'commits[].hash',
  'commits[].shortHash',
  'commits[].author',
  'commits[].date',
  'commits[].message',
  'commits[].files',
  'commits[].parents',
  'truncated',
] as const;

/** Every repository the platform knows, by id: what the git host stores beyond it is orphaned. */
export const LIST_PLATFORM_REPOSITORIES = ['repositories[].id'] as const;

/**
 * What a text calls a repository (`core/refs/ref-kinds.ts`, qits-5272): its short slug, which its
 * release requests start with (`qlana-rr-152`), its name, every name it had, and its project.
 */
export const LIST_NAMED_REPOSITORIES = [
  'repositories[].name',
  'repositories[].shortSlug',
  'repositories[].names[]',
  'repositories[].projectSlug',
] as const;

/**
 * A changed file. `oldSha` and `newSha` are its blobs before and after (null on the side an added
 * or deleted file lacks): an image shows only the sides it has. A gitlink carries `submodule`.
 */
const FILE_WITH_PIN = [
  'path',
  'oldPath',
  'changeType',
  'oldSha',
  'newSha',
  'submodule.name',
  'submodule.oldSha',
  'submodule.newSha',
  'submodule.detail',
] as const;

const files = <const T extends readonly string[]>(paths: T) =>
  paths.map((path) => `files[].${path}`) as { [K in keyof T]: `files[].${T[K] & string}` };

/**
 * The files one commit changes, against its first parent (`parent`, null for a root commit); a
 * changed image is read at the two. `truncated`: the githost lists at most 2000 files, and `total`
 * counts them all.
 */
export const LIST_COMMIT_CHANGES = [
  'commit',
  'parent',
  ...files(FILE_WITH_PIN),
  'truncated',
  'total',
] as const;

/** One file's patch in one commit. `truncated`: a patch over 1 MiB comes back empty. */
export const GET_COMMIT_FILE_DIFF = ['path', 'changeType', 'diff', 'truncated'] as const;

/**
 * Why the githost refused a history read: its `ErrorBody`'s `error`, a code such as
 * `no-such-repository` or `no-such-rev` (`githostRefusal`, `core/githost/githost-refusal.ts`).
 */
export const HISTORY_REFUSAL = ['error'] as const;

/** A branch's commits. */
export type BranchCommits = Consumed<ListBranchCommitsResponses[200], typeof LIST_BRANCH_COMMITS>;

/** One commit of a branch. */
export type BranchCommit = NonNullable<BranchCommits['commits']>[number];

/** The platform's repository catalogue. */
export type PlatformRepositories = Consumed<
  ListRepositoryRecordsResponses[200],
  typeof LIST_PLATFORM_REPOSITORIES
>;

/** The repositories, by what a text calls them. */
export type NamedRepositories = Consumed<
  ListRepositoryRecordsResponses[200],
  typeof LIST_NAMED_REPOSITORIES
>;

/** A commit's changes. */
export type CommitChanges = Consumed<ListCommitChangesResponses[200], typeof LIST_COMMIT_CHANGES>;

/** One file's patch in a commit. */
export type CommitFileDiff = Consumed<GetCommitFileDiffResponses[200], typeof GET_COMMIT_FILE_DIFF>;
