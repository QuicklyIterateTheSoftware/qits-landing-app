import { branchBoxes, type BranchCommit } from '$core/release-requests/branch-boxes';

/**
 * A default branch's history by release: which release brought each commit to it, and which branch
 * of that release. The releases are the platform's release requests, by the commit each put on the
 * branch, not by commit messages: not every repository has release commits.
 *
 * A release brought what its commit reaches and no earlier release does. Its commits are sorted into
 * the branches it carried (`branchBoxes`) by the commit it took of each; what no branch brought (the
 * merge, bumps, the release's own commit) is the platform's. Older requests did not keep the
 * branches' commits: such a release has all its commits in one stack, `unsorted`, under its
 * branches' names.
 */

/** A release request as the history reads it. */
export interface MergedRequest {
  readonly qualifiedId?: string;
  readonly version?: string | null;
  readonly mergedSha?: string | null;
  readonly releasedSha?: string | null;
  readonly sources?: readonly { readonly name?: string; readonly headSha?: string | null }[];
}

/** Commits that came together, newest first. */
export interface CommitStack {
  /** The branches they came from, by name; none are known: empty. */
  readonly branches: readonly string[];
  readonly hashes: readonly string[];
  /** The branch it was merged into before the release, by name. */
  readonly into?: string;
}

export interface HistoryRow<R extends MergedRequest = MergedRequest> {
  /** The release; none for the commits newer than every release, and those older than the list. */
  readonly release?: R;
  /** The platform's own commits of the release. */
  readonly own: readonly string[];
  readonly stacks: readonly CommitStack[];
}

/** `commits` newest first with their parents; `mainBranch`, which is a source of every release. */
export function releaseHistory<R extends MergedRequest>(
  commits: readonly BranchCommit[],
  releases: readonly R[],
  mainBranch: string,
): readonly HistoryRow<R>[] {
  const byHash = new Map(commits.map((commit) => [commit.hash, commit]));
  const releaseAt = new Map<string, R>();
  for (const release of releases) {
    const at = release.releasedSha || release.mergedSha;
    if (at && byHash.has(at) && !releaseAt.has(at)) releaseAt.set(at, release);
  }

  // The oldest release first: each takes what is not taken yet.
  const taken = new Set<string>();
  const rows: HistoryRow<R>[] = [];
  for (const { hash } of [...commits].reverse()) {
    const release = releaseAt.get(hash);
    if (!release) continue;
    const brought = new Set<string>();
    const open = [hash];
    while (open.length > 0) {
      const next = open.pop()!;
      if (taken.has(next) || brought.has(next) || !byHash.has(next)) continue;
      brought.add(next);
      open.push(...byHash.get(next)!.parents);
    }
    // A release whose commit an earlier one already holds brought nothing of its own.
    if (brought.size === 0) continue;
    brought.forEach((next) => taken.add(next));
    rows.unshift(
      rowOf(
        release,
        hash,
        commits.filter((commit) => brought.has(commit.hash)),
        mainBranch,
      ),
    );
  }
  const rest = commits.filter((commit) => !taken.has(commit.hash)).map((commit) => commit.hash);
  return rest.length > 0 ? [{ own: [], stacks: [{ branches: [], hashes: rest }] }, ...rows] : rows;
}

function rowOf<R extends MergedRequest>(
  release: R,
  at: string,
  commits: readonly BranchCommit[],
  mainBranch: string,
): HistoryRow<R> {
  const listed = new Set(commits.map((commit) => commit.hash));
  const sources = (release.sources ?? []).filter((source) => source.name !== mainBranch);
  const [own, ...branches] = branchBoxes({
    commits,
    mergedSha: at,
    backingBranch: '',
    sources: sources.map(({ name, headSha }) => ({ name: name ?? '', tipSha: headSha })),
  }).boxes;
  // Without every branch's commit, the rest could be a branch's or the platform's: not told apart.
  if (sources.some(({ headSha }) => !headSha || !listed.has(headSha))) {
    const known = new Set(branches.filter((box) => box.hashes.length).map((box) => box.label));
    const unknown = sources.flatMap(({ name }) => (name && !known.has(name) ? [name] : []));
    const rest = own.hashes.filter((hash) => hash !== at || own.hashes.length === 1);
    return {
      release,
      own: rest.length < own.hashes.length ? [at] : [],
      stacks: [...stacksOf(branches), { branches: unknown, hashes: rest }],
    };
  }
  return { release, own: own.hashes, stacks: stacksOf(branches) };
}

function stacksOf(boxes: ReturnType<typeof branchBoxes>['boxes']): readonly CommitStack[] {
  return boxes
    .filter((box) => box.hashes.length > 0)
    .map(({ label, hashes, into }) => ({ branches: [label], hashes, into }));
}
