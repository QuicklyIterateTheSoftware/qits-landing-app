import type { RepositoriesResponse } from '../../api/githost';
import type { Consumed } from '@qits/angular';

/**
 * What the code pages read from qits-githost (qits-3051, ported from qits-githost-frontend): the
 * repository's branches, its tags, its tree at a rev, one file, and every stored repository.
 * `code.operations.ts` declares these lists as its operations' `consumes`, and
 * `code.operations.pact.spec.ts` binds exactly them.
 *
 * qits-githost's OpenAPI document gives `getRepository`, `listTags`, `getRepositoryTree` and
 * `getRepositoryFile` no response schema, so the client types those answers `unknown`. The
 * interfaces below state the shape the service sends, cut to these lists, and `code.ts` checks an
 * answer into it.
 */

/** `REPOSITORY_BRANCHES`: the default branch and every branch. */
export const DESCRIBE_REPOSITORY = ['defaultBranch', 'branches'] as const;

/** `REPOSITORY_TAGS`: each tag's name, newest first. */
export const LIST_TAGS = ['tags[].name'] as const;

/** `REPOSITORY_TREE`: the rev asked for, the commit it resolved to, and every file path. */
export const GET_REPOSITORY_TREE = ['rev', 'commitSha', 'paths'] as const;

/** `REPOSITORY_FILE`: one file's text, or `binary` with its size. */
export const GET_REPOSITORY_FILE = ['path', 'binary', 'size', 'content'] as const;

/**
 * `STORED_REPOSITORIES`: every repository the git host stores, by its storage id. `unreadable` marks
 * one whose files it cannot read (qits-4766).
 */
export const LIST_STORED_REPOSITORIES = [
  'repositories[].id',
  'repositories[].protectDefaultBranch',
  'repositories[].unreadable',
] as const;

/**
 * What a pact binds of `LIST_STORED_REPOSITORIES` where every repository is readable: qits-githost
 * leaves the mark out of the answer for those.
 */
export const LIST_READABLE_REPOSITORIES = LIST_STORED_REPOSITORIES.filter(
  (path) => path !== 'repositories[].unreadable',
);

/** A repository's branches (`getRepository`). */
export interface RepositoryBranches {
  readonly defaultBranch?: string | null;
  readonly branches?: readonly string[];
}

/** A repository's tags (`listTags`). */
export interface RepositoryTags {
  readonly tags?: readonly { readonly name?: string }[];
}

/** The tree at a rev (`getRepositoryTree`). */
export interface RepositoryTree {
  readonly rev?: string;
  readonly commitSha?: string;
  readonly paths?: readonly string[];
}

/** One file at a rev (`getRepositoryFile`). */
export interface RepositoryFile {
  readonly path?: string;
  readonly binary?: boolean;
  readonly size?: number;
  readonly content?: string | null;
}

/** Every stored repository (`listRepositories`). */
export type StoredRepositories = Consumed<RepositoriesResponse, typeof LIST_STORED_REPOSITORIES>;

/** One stored repository. */
export type StoredRepository = NonNullable<StoredRepositories['repositories']>[number];
