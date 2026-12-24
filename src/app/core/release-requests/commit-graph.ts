/**
 * The commits a release request's fold brought in, laid out as a commit graph: one lane (column)
 * per line of history, a commit per level (row) of its lane, newest at the top, with a link from
 * each commit down to each of its parents. Pure; `ui-commit-graph` draws what this answers.
 *
 * Lanes come from the parent graph when the commits carry `parents`. For commits without them
 * `inferLanes` stands in: the fold's own merge commits ("Release request …") in one lane, every
 * other commit in a lane per author, each lane a straight line.
 */

/** A commit as the layout needs it. */
export interface GraphCommit {
  readonly hash: string;
  /** Full shas, first parent first; undefined when the answer does not say. */
  readonly parents?: readonly string[];
}

/** A commit placed in a lane. */
export interface PlacedCommit {
  readonly hash: string;
  readonly lane: number;
  readonly parents: readonly string[];
}

/** Where one commit stands in the graph. */
export interface GraphRow {
  readonly hash: string;
  /** The commit's column. */
  readonly lane: number;
  /** The commit's row, from 0 at the top: below its children and every newer commit of its lane. */
  readonly level: number;
}

/** A line from a commit down to one of its parents, by their hashes. */
export interface GraphLink {
  readonly from: string;
  readonly to: string;
}

/** The graph: its commits, in the order given, their links, and how many lanes wide it is. */
export interface CommitGraph {
  readonly rows: readonly GraphRow[];
  readonly links: readonly GraphLink[];
  readonly width: number;
}

/**
 * Gives commits in fixed lanes (newest first, each before its parents) their levels and links.
 * Commits of different lanes that do not descend from one another may share a level. A parent that
 * is not in the list, or is listed before the commit, gets no link.
 */
export function placeCommits(commits: readonly PlacedCommit[], width: number): CommitGraph {
  const indexOf = new Map(commits.map((commit, index) => [commit.hash, index]));
  const levels = commits.map(() => 0);
  const nextOfLane = new Map<number, number>();
  const links: GraphLink[] = [];
  commits.forEach((commit, index) => {
    const level = Math.max(levels[index], nextOfLane.get(commit.lane) ?? 0);
    levels[index] = level;
    nextOfLane.set(commit.lane, level + 1);
    for (const parent of new Set(commit.parents)) {
      const at = indexOf.get(parent);
      if (at === undefined || at <= index) continue;
      levels[at] = Math.max(levels[at], level + 1);
      links.push({ from: commit.hash, to: parent });
    }
  });
  return {
    rows: commits.map(({ hash, lane }, index) => ({ hash, lane, level: levels[index] })),
    links,
    width,
  };
}

/**
 * Lays `commits` (newest first, each before its parents) out in lanes. A parent outside the list
 * ends its line at the commit; a lane whose line ended is free for the next commit that needs one.
 */
export function layoutGraph(commits: readonly GraphCommit[]): CommitGraph {
  const known = new Set(commits.map((commit) => commit.hash));
  const active: (string | null)[] = [];
  const free = (avoid: number) => {
    const slot = active.findIndex((hash, index) => hash === null && index !== avoid);
    if (slot >= 0) return slot;
    active.push(null);
    return active.length - 1;
  };
  let width = 0;
  const placed = commits.map((commit): PlacedCommit => {
    let lane = active.indexOf(commit.hash);
    if (lane < 0) lane = free(-1);
    active.forEach((hash, index) => {
      if (index !== lane && hash === commit.hash) active[index] = null;
    });
    const parents = (commit.parents ?? []).filter((parent) => known.has(parent));
    active[lane] = parents[0] ?? null;
    for (const parent of parents.slice(1)) {
      if (!active.includes(parent)) active[free(lane)] = parent;
    }
    width = Math.max(width, active.length);
    return { hash: commit.hash, lane, parents };
  });
  return placeCommits(placed, width);
}

/** A commit as `inferLanes` reads it. */
export interface InferredCommit {
  readonly hash: string;
  readonly author?: string;
  readonly message?: string;
}

/** Lanes guessed without parents: each commit's stand-in parent, and each lane's label. */
export interface InferredLanes {
  readonly commits: readonly GraphCommit[];
  /** Each lane's label, by the hash of its newest commit. */
  readonly labels: ReadonlyMap<string, string>;
}

/** The fold's own merge commits: "Release request <id>: …". */
const FOLD_MESSAGE = /^Release request \S+:/;

/**
 * Lanes for commits that carry no parents: the fold's merge commits in the first lane (labelled
 * `foldLabel`), every other commit in a lane per author (labelled "by <author>"). Within a lane,
 * each commit's stand-in parent is the next older commit of the lane, so a lane is a straight line;
 * nothing is drawn between lanes, because nothing says where they meet.
 */
export function inferLanes(commits: readonly InferredCommit[], foldLabel: string): InferredLanes {
  const laneOf = (commit: InferredCommit) =>
    FOLD_MESSAGE.test(commit.message ?? '') ? '\u0000fold' : (commit.author ?? '');
  const next = new Map<string, string>();
  const labels = new Map<string, string>();
  const newest = new Map<string, string>();
  for (let index = commits.length - 1; index >= 0; index--) {
    const commit = commits[index];
    const lane = laneOf(commit);
    const older = newest.get(lane);
    if (older) next.set(commit.hash, older);
    newest.set(lane, commit.hash);
  }
  for (const lane of newest.keys()) {
    labels.set(newest.get(lane)!, lane === '\u0000fold' ? foldLabel : `by ${lane || 'unknown'}`);
  }
  return {
    commits: commits.map((commit) => ({
      hash: commit.hash,
      parents: next.has(commit.hash) ? [next.get(commit.hash)!] : [],
    })),
    labels,
  };
}

/**
 * Lane labels from the parent graph: the fold commit's first parent is the backing branch, and
 * each further parent the source of the same position (an octopus merge of the sources in order).
 * Answers the label for the hash of the commit that opens each lane.
 */
export function sourceLabels(
  fold: GraphCommit | undefined,
  backingBranch: string,
  sources: readonly string[],
): ReadonlyMap<string, string> {
  const labels = new Map<string, string>();
  if (fold) labels.set(fold.hash, backingBranch);
  (fold?.parents ?? []).slice(1).forEach((parent, index) => {
    const source = sources[index];
    if (source) labels.set(parent, source);
  });
  return labels;
}
