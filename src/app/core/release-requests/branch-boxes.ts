/**
 * A release request's fold as boxes, one per branch, from the commits' parents (qits-projects'
 * `listReleaseRequestCommits`: `commits[].parents` and `.fold`, `sources[].tipSha`):
 *
 * - The first box is the backing branch (`release/<id>`): the request's fold merges (`fold`), a
 *   chain of first parents from `mergedSha`, one per re-fold, the newest first.
 * - Then one box per source that owns a commit of the list, in the sources' order. A commit
 *   belongs to the first source (in that order) whose tip reaches it, walking parents but never
 *   through a fold merge. The commits no source reaches are in a box "other".
 * - Then a box without commits per source that owns none (main, say, whose tip is the base).
 *
 * A source tip no fold merged (pushed after the newest fold) is `notYetFolded`, its box `pending`.
 */

/** A commit as the branch layout reads it. */
export interface BranchCommit {
  readonly hash: string;
  readonly parents: readonly string[];
  /** The request's own fold merges; absent: the first-parent chain of merges decides. */
  readonly fold?: boolean;
}

/** A source branch of the request, as the commits answer names it, in source order. */
export interface BranchSource {
  readonly name: string;
  /** The branch's tip now (it may be newer than what the newest fold merged); null: unknown. */
  readonly tipSha?: string | null;
}

/** A branch, by its name, and what it is to the request. */
export interface BranchLane {
  readonly label: string;
  readonly kind: 'backing' | 'source' | 'other';
}

/** A branch with the commits it brings, newest first. */
export interface BranchBox extends BranchLane {
  readonly hashes: readonly string[];
  /** Its commits are the request's fold merges. */
  readonly folds?: boolean;
  /** Its tip is not in the newest fold. */
  readonly pending?: boolean;
}

/** The request's branches, the backing branch first. */
export interface BranchBoxes {
  readonly boxes: readonly BranchBox[];
  /** Source tips no fold has merged yet, by hash. */
  readonly notYetFolded: ReadonlySet<string>;
}

/** Whether the commits carry what the branch layout needs: parents on every commit. */
export function hasParents(
  commits: readonly { readonly parents?: readonly string[] | null }[],
): boolean {
  return commits.length > 0 && commits.every((commit) => Array.isArray(commit.parents));
}

/** The request's fold merges, newest first: the first-parent chain of merges from `mergedSha`. */
export function foldChain(commits: readonly BranchCommit[], mergedSha: string): readonly string[] {
  const byHash = new Map(commits.map((commit) => [commit.hash, commit]));
  const marked = commits.some((commit) => commit.fold !== undefined);
  const chain: string[] = [];
  let at = byHash.get(mergedSha);
  while (at && (marked ? at.fold === true : at.parents.length > 1)) {
    chain.push(at.hash);
    at = byHash.get(at.parents[0]);
  }
  return chain;
}

/**
 * Sorts the fold of a request into its branches: `commits` newest first with their parents, `mergedSha` the
 * newest fold, `backingBranch` its branch, `sources` its source branches in order.
 */
export function branchBoxes(input: {
  readonly commits: readonly BranchCommit[];
  readonly mergedSha: string;
  readonly backingBranch: string;
  readonly sources: readonly BranchSource[];
}): BranchBoxes {
  const { commits, sources } = input;
  const listed = new Set(commits.map((commit) => commit.hash));
  const byHash = new Map(commits.map((commit) => [commit.hash, commit]));
  const folds = foldChain(commits, input.mergedSha);
  const foldSet = new Set(folds);

  // The first source, in order, whose tip reaches a commit owns it.
  const owner = new Map<string, number>();
  sources.forEach((source, index) => {
    const start = source.tipSha;
    if (!start || !listed.has(start) || foldSet.has(start)) return;
    const stack = [start];
    while (stack.length > 0) {
      const hash = stack.pop()!;
      if (owner.has(hash)) continue;
      owner.set(hash, index);
      for (const parent of byHash.get(hash)?.parents ?? []) {
        if (listed.has(parent) && !foldSet.has(parent) && !owner.has(parent)) stack.push(parent);
      }
    }
  });

  // What the folds merged: every parent of a fold that is not the previous fold.
  const merged = new Set(
    folds.flatMap((fold) => (byHash.get(fold)?.parents ?? []).filter((p) => !foldSet.has(p))),
  );
  const reachable = new Set<string>();
  for (const start of merged) {
    const stack = [start];
    while (stack.length > 0) {
      const hash = stack.pop()!;
      if (reachable.has(hash) || !listed.has(hash)) continue;
      reachable.add(hash);
      stack.push(...(byHash.get(hash)?.parents ?? []));
    }
  }
  const notYetFolded = new Set(
    sources.flatMap((source) =>
      source.tipSha && listed.has(source.tipSha) && !reachable.has(source.tipSha)
        ? [source.tipSha]
        : [],
    ),
  );

  const ownedBy = (index: number | undefined) =>
    commits.flatMap(({ hash }) => (!foldSet.has(hash) && owner.get(hash) === index ? [hash] : []));
  const branches = sources.map((source, index): BranchBox => {
    const hashes = ownedBy(index);
    return {
      label: source.name,
      kind: 'source',
      hashes,
      pending: hashes.some((hash) => notYetFolded.has(hash)),
    };
  });
  const other = ownedBy(undefined);
  return {
    boxes: [
      { label: input.backingBranch, kind: 'backing', hashes: folds, folds: true },
      ...branches.filter((box) => box.hashes.length > 0),
      ...(other.length ? [{ label: 'other', kind: 'other', hashes: other } as const] : []),
      ...branches.filter((box) => box.hashes.length === 0),
    ],
    notYetFolded,
  };
}

/**
 * The boxes while the commits carry no parents: every commit in the backing branch's, newest first,
 * and one without commits per source (no commit can be placed on a branch without parents).
 */
export function unsortedBoxes(input: {
  readonly commits: readonly { readonly hash: string }[];
  readonly backingBranch: string;
  readonly sources: readonly BranchSource[];
}): BranchBoxes {
  return {
    boxes: [
      {
        label: input.backingBranch,
        kind: 'backing',
        hashes: input.commits.map((commit) => commit.hash),
      },
      ...input.sources.map(({ name }) => ({ label: name, kind: 'source', hashes: [] }) as const),
    ],
    notYetFolded: new Set(),
  };
}
