import type { ListBranchCommitsResponses, ListRepositoriesResponses } from '../../api/projects';
import type { Consumed } from '@qits/angular';

/**
 * What the code pages read from qits-projects (qits-3051): a branch's commits (the Commits page)
 * and the platform's repository catalogue (the orphaned repositories page). A commit's own files
 * and patches are `changes.operations.ts`' (`app-commit-changes`). `history.operations.ts`
 * declares these lists as `consumes`, and `history.operations.pact.spec.ts` binds exactly them.
 */

/**
 * A branch's commits: the whole history on the default branch (`parent` null), else only what its
 * parent does not hold yet. Per commit its sha, author, date, message and touched files.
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
] as const;

/** Every repository the platform knows, by id: what the git host stores beyond it is orphaned. */
export const LIST_PLATFORM_REPOSITORIES = ['repositories[].id'] as const;

/** A branch's commits. */
export type BranchCommits = Consumed<ListBranchCommitsResponses[200], typeof LIST_BRANCH_COMMITS>;

/** One commit of a branch. */
export type BranchCommit = NonNullable<BranchCommits['commits']>[number];

/** The platform's repository catalogue. */
export type PlatformRepositories = Consumed<
  ListRepositoriesResponses[200],
  typeof LIST_PLATFORM_REPOSITORIES
>;
