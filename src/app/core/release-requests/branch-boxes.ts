/**
 * A release request's fold as boxes, one per branch, from its commits and their parents
 * (`listReleaseRequestCommits`) and the commit the fold took of each source branch:
 *
 * - The first box is the backing branch: what no source branch brought, newest first. That is the
 *   fold's own merges and what the platform's automations committed on top of them (dependency
 *   bumps, regenerated recordings and screenshots).
 * - Then one box per source that owns a commit of the list, in the sources' order. A commit
 *   belongs to the innermost source whose tip reaches it, walking parents but never through a fold
 *   merge: of the sources that reach it, the one that reaches the fewest, or the first of those. So
 *   a branch merged into another keeps its commits, and its box says `into` which one.
 * - Then a box without commits per source that owns none (main, say, whose tip is the base).
 *
 * A source tip the fold does not hold (pushed after it) is `notYetFolded`, its box `pending`.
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
  readonly kind: 'backing' | 'source';
}

/** A branch with the commits it brings, newest first. */
export interface BranchBox extends BranchLane {
  readonly hashes: readonly string[];
  /** Its commits are the request's fold merges, one per re-fold, and nothing else. */
  readonly folds?: boolean;
  /** The source it was merged into, by name; without one it is folded into the backing branch. */
  readonly into?: string;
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

  /** The listed commits a commit reaches, itself included, never through a fold merge. */
  const reachedFrom = (start: string | null | undefined): ReadonlySet<string> => {
    const reached = new Set<string>();
    const stack = start ? [start] : [];
    while (stack.length > 0) {
      const hash = stack.pop()!;
      if (reached.has(hash) || !listed.has(hash) || foldSet.has(hash)) continue;
      reached.add(hash);
      stack.push(...(byHash.get(hash)?.parents ?? []));
    }
    return reached;
  };
  const reaches = sources.map((source) => reachedFrom(source.tipSha));
  // The innermost sources first; the sort keeps the sources' order among equals.
  const inwards = sources
    .map((_, index) => index)
    .sort((a, b) => reaches[a].size - reaches[b].size);
  const owner = new Map<string, number>();
  for (const index of inwards) {
    for (const hash of reaches[index]) if (!owner.has(hash)) owner.set(hash, index);
  }
  const containerOf = (index: number): string | undefined => {
    const tip = sources[index].tipSha;
    const container = inwards.find(
      (other) => tip && reaches[other].size > reaches[index].size && reaches[other].has(tip),
    );
    return container === undefined ? undefined : sources[container].name;
  };

  const folded = new Set<string>();
  const open = [input.mergedSha];
  while (open.length > 0) {
    const hash = open.pop()!;
    if (folded.has(hash) || !listed.has(hash)) continue;
    folded.add(hash);
    open.push(...(byHash.get(hash)?.parents ?? []));
  }
  const notYetFolded = new Set(
    sources.flatMap(({ tipSha }) =>
      tipSha && folded.size > 0 && listed.has(tipSha) && !folded.has(tipSha) ? [tipSha] : [],
    ),
  );

  const ownedBy = (index: number | undefined) =>
    commits.flatMap(({ hash }) => (owner.get(hash) === index ? [hash] : []));
  const branches = sources.map((source, index): BranchBox => {
    const hashes = ownedBy(index);
    return {
      label: source.name,
      kind: 'source',
      hashes,
      into: containerOf(index),
      pending: hashes.some((hash) => notYetFolded.has(hash)),
    };
  });
  const own = ownedBy(undefined);
  return {
    boxes: [
      {
        label: input.backingBranch,
        kind: 'backing',
        hashes: own,
        folds: own.every((hash) => foldSet.has(hash)),
      },
      ...branches.filter((box) => box.hashes.length > 0),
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
