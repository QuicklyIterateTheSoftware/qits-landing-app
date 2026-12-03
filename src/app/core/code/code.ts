import type {
  RepositoryBranches,
  RepositoryFile,
  RepositoryTags,
  RepositoryTree,
} from './code.consumes';

/**
 * The Code page's pure part (qits-3051): which rev the address names, and the githost answers the
 * client types `unknown` (no schema in qits-githost's OpenAPI document), checked into their shape.
 */

/** How a tag is asked for: the one spelling the service cannot read as a branch of that name. */
export const TAG_REF_PREFIX = 'refs/tags/';

/** The service's content cap: over it, the answer is `binary` with the real size. */
export const FILE_CONTENT_CAP_BYTES = 2 * 1024 * 1024;

/**
 * The rev the Code page's query names: `?branch=`, `?tag=` or `?commit=` (the first set, in that
 * order); none is the default branch.
 */
export type CodeRev =
  | { readonly kind: 'branch'; readonly name: string }
  | { readonly kind: 'tag'; readonly name: string }
  | { readonly kind: 'commit'; readonly name: string }
  | { readonly kind: 'default'; readonly name: '' };

/** Reads the rev from the page's query. */
export function codeRev(query: { get(name: string): string | null }): CodeRev {
  const branch = query.get('branch');
  if (branch) return { kind: 'branch', name: branch };
  const tag = query.get('tag');
  if (tag) return { kind: 'tag', name: tag };
  const commit = query.get('commit');
  if (commit) return { kind: 'commit', name: commit };
  return { kind: 'default', name: '' };
}

/**
 * What the tree and file reads ask for: a branch by its name, a tag as `refs/tags/<tag>` (so a tag
 * sharing a branch's name is the tag), a commit by its sha, and the default branch by its name
 * once known (`undefined` until then).
 */
export function requestedRev(rev: CodeRev, defaultBranch: string | undefined): string | undefined {
  switch (rev.kind) {
    case 'tag':
      return `${TAG_REF_PREFIX}${rev.name}`;
    case 'default':
      return defaultBranch || undefined;
    default:
      return rev.name;
  }
}

/** The query of the Code page at `rev` (each key it does not set is cleared). */
export function revQuery(rev: CodeRev): Record<string, string | null> {
  return {
    branch: rev.kind === 'branch' ? rev.name : null,
    tag: rev.kind === 'tag' ? rev.name : null,
    commit: rev.kind === 'commit' ? rev.name : null,
  };
}

/** One choice in the Rev select: what it shows, and the value that names it (`branch:<name>`). */
export interface RevOption {
  readonly label: string;
  readonly value: string;
}

/** The select's value for `rev`. */
export function revValue(rev: CodeRev): string {
  return rev.kind === 'default' ? '' : `${rev.kind}:${rev.name}`;
}

/** The rev a select value names. */
export function revOf(value: string): CodeRev {
  const at = value.indexOf(':');
  const kind = value.slice(0, at);
  const name = value.slice(at + 1);
  if (at > 0 && name && (kind === 'branch' || kind === 'tag' || kind === 'commit')) {
    return { kind, name };
  }
  return { kind: 'default', name: '' };
}

/**
 * The Rev select's branch choices, the shown rev first when it is no listed branch (a deleted
 * branch, a commit), so the select always shows what the page shows.
 */
export function branchOptions(branches: readonly string[], shown: CodeRev): readonly RevOption[] {
  const options = branches.map((name) => ({ label: name, value: `branch:${name}` }));
  if (shown.kind === 'branch' && !branches.includes(shown.name)) {
    return [{ label: shown.name, value: revValue(shown) }, ...options];
  }
  if (shown.kind === 'commit') {
    return [{ label: shown.name.slice(0, 10), value: revValue(shown) }, ...options];
  }
  return options;
}

/** The Rev select's tag choices, the shown tag first when the list does not hold it. */
export function tagOptions(tags: readonly string[], shown: CodeRev): readonly RevOption[] {
  const options = tags.map((name) => ({ label: name, value: `tag:${name}` }));
  if (shown.kind === 'tag' && !tags.includes(shown.name)) {
    return [{ label: shown.name, value: revValue(shown) }, ...options];
  }
  return options;
}

/** One drawn line of a file: its number and text. */
export interface FileLine {
  readonly number: number;
  readonly text: string;
}

/**
 * A file's lines. A last empty piece is dropped: a file that ends with a newline splits into one
 * more piece than it has lines.
 */
export function fileLines(content: string | null | undefined): readonly FileLine[] {
  if (!content) return [];
  const pieces = content.split('\n');
  if (pieces.length > 1 && pieces[pieces.length - 1] === '') pieces.pop();
  return pieces.map((text, at) => ({ number: at + 1, text }));
}

/** Why a `binary` answer shows no text: over the read limit, or really binary. */
export function unrenderable(size: number | undefined): string {
  return (size ?? 0) > FILE_CONTENT_CAP_BYTES
    ? `This file is ${((size ?? 0) / 1024 / 1024).toFixed(1)} MB, over the 2 MB read limit, so it was not sent.`
    : 'This file is binary, so there is nothing to show.';
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object';

const strings = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/** `getRepository`'s answer, checked; empty when it is not one. */
export function asBranches(value: unknown): RepositoryBranches {
  if (!isObject(value)) return {};
  const defaultBranch = typeof value['defaultBranch'] === 'string' ? value['defaultBranch'] : null;
  return { defaultBranch, branches: strings(value['branches']) };
}

/** `listTags`'s answer, checked. */
export function asTags(value: unknown): RepositoryTags {
  if (!isObject(value) || !Array.isArray(value['tags'])) return { tags: [] };
  return {
    tags: value['tags']
      .filter(isObject)
      .map((tag) => ({ name: typeof tag['name'] === 'string' ? tag['name'] : undefined })),
  };
}

/** `getRepositoryTree`'s answer, checked. */
export function asTree(value: unknown): RepositoryTree {
  if (!isObject(value)) return { paths: [] };
  return {
    rev: typeof value['rev'] === 'string' ? value['rev'] : undefined,
    commitSha: typeof value['commitSha'] === 'string' ? value['commitSha'] : undefined,
    paths: strings(value['paths']),
  };
}

/** `getRepositoryFile`'s answer, checked. */
export function asFile(value: unknown): RepositoryFile {
  if (!isObject(value)) return {};
  return {
    path: typeof value['path'] === 'string' ? value['path'] : undefined,
    binary: value['binary'] === true,
    size: typeof value['size'] === 'number' ? value['size'] : undefined,
    content: typeof value['content'] === 'string' ? value['content'] : null,
  };
}
