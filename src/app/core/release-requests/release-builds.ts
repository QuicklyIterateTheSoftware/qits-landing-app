import type { FoldBuild, FoldPipeline, ReleaseBuilds } from './release-builds.consumes';
import { stepStateOf, type StepState } from './release-lifecycle';

/**
 * The Builds tab's reading of `getReleaseRequestBuilds` (qits-3929): the request's folds in the
 * order the tab lists them, and the words and timings it shows for each. Pure;
 * `app-release-builds` draws it.
 */

/** When a fold landed, as a number to sort by; an unknown time sorts last. */
const landed = (fold: FoldBuild): number => {
  const at = fold.foldedAt ? Date.parse(fold.foldedAt) : NaN;
  return Number.isNaN(at) ? -Infinity : at;
};

/**
 * The folds as the tab lists them: the current one first, then the earlier ones newest first.
 * The service answers them so already; folds that landed at the same time keep its order.
 */
export function foldsInOrder(answer: ReleaseBuilds | undefined): readonly FoldBuild[] {
  const folds = answer?.folds ?? [];
  const isCurrent = (fold: FoldBuild) =>
    fold.current === true || (!!answer?.currentFoldSha && fold.foldSha === answer.currentFoldSha);
  return folds
    .map((fold, index) => ({ fold, index }))
    .sort(
      (a, b) =>
        Number(isCurrent(b.fold)) - Number(isCurrent(a.fold)) ||
        landed(b.fold) - landed(a.fold) ||
        a.index - b.index,
    )
    .map(({ fold }) => fold);
}

/**
 * A word of the builds answer as a state: a verdict's `GREEN`/`RED`, a step's `SUCCEEDED` and its
 * in-between states, and every phase word the lifecycle knows (`stepStateOf`), `SKIPPED` and
 * `CANCELLED` included.
 */
export function buildStateOf(word: string | null | undefined): StepState {
  switch (word) {
    case 'GREEN':
    case 'SUCCEEDED':
      return 'passed';
    case 'RED':
      return 'failed';
    case 'QUEUED':
    case 'STARTING':
    case 'LEASED':
    case 'ENDING':
      return 'running';
    case 'OWED':
      return 'pending';
    default:
      return stepStateOf(word ?? undefined);
  }
}

/** A backend word for reading: `NOT_REQUIRED` → `not required`. */
export function buildWord(word: string | null | undefined, fallback = 'pending'): string {
  return (word || fallback).toLowerCase().replace(/_/g, ' ');
}

/** How long something ran, from its start to its end: `45s`, `3m 05s`, `1h 02m`; null if unknown. */
export function durationOf(
  startedAt: string | null | undefined,
  finishedAt: string | null | undefined,
): string | null {
  if (!startedAt || !finishedAt) return null;
  const ms = Date.parse(finishedAt) - Date.parse(startedAt);
  if (Number.isNaN(ms) || ms < 0) return null;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

/** A release's tries, as the fold's line says them: `1 attempt`, `3 attempts`. */
export function attemptsOf(attempts: number | null | undefined): string {
  const count = attempts ?? 0;
  return `${count} ${count === 1 ? 'attempt' : 'attempts'}`;
}

/** Where a worktree's run stands: a step runs, a step waits to run, or every step ended. */
export type RunStanding = 'running' | 'queued' | 'ended';

/** One worktree's runs at one commit of a fold: the newest, and the earlier ones (reruns). */
export interface WorktreeRun {
  /** The worktree and the commit: what the tab keeps a run's disclosure open by. */
  readonly key: string;
  /** What a person calls the worktree: `Fold build`, `Automation: CLI tapes`, `Release 2026.x`. */
  readonly label: string;
  /** The newest run (move) of the worktree at that commit. */
  readonly newest: FoldPipeline;
  /** The earlier runs at that commit, newest first; empty when it ran once. */
  readonly earlier: readonly FoldPipeline[];
  /** How many times it ran at that commit. */
  readonly runs: number;
  readonly standing: RunStanding;
}

/** The step states of a run that still runs, or waits to. */
const RUNNING: ReadonlySet<string> = new Set(['STARTING', 'LEASED', 'RUNNING', 'ENDING']);
const QUEUED: ReadonlySet<string> = new Set(['QUEUED', 'OWED']);

/** Where `run` stands, by its steps' states. */
export function standingOf(run: FoldPipeline): RunStanding {
  const states = (run.jobs ?? []).flatMap((job) =>
    (job.steps ?? []).map((step) => step.state ?? ''),
  );
  if (states.some((state) => RUNNING.has(state))) return 'running';
  if (states.some((state) => QUEUED.has(state))) return 'queued';
  return 'ended';
}

/**
 * The worktree's name as a person reads it (qits-4009), by its kind: the fold's build, an
 * automation by its label, a source by its branch, a release by its version. A run read from a
 * service that names no worktree is called by its id.
 */
export function worktreeLabelOf(run: FoldPipeline): string {
  const name = run.worktreeName || run.worktreeLabel || '';
  switch (run.worktreeKind) {
    case 'FOLD':
      return 'Fold build';
    case 'AUTOMATION':
      return `Automation: ${run.worktreeLabel || name}`;
    case 'SOURCE':
      return `Source ${name}`;
    case 'RELEASE':
      return `Release ${name}`;
    case 'RELEASE_COMMIT':
      return `Release commit ${name}`;
    default:
      return `Worktree ${run.worktreeId ?? ''}`.trim();
  }
}

const ORDER: Readonly<Record<RunStanding, number>> = { running: 0, queued: 1, ended: 2 };
const created = (run: FoldPipeline) => {
  const at = run.createdAt ? Date.parse(run.createdAt) : NaN;
  return Number.isNaN(at) ? 0 : at;
};

/**
 * A fold's runs (`pipelines`, one per move of a worktree) as the Builds tab lists them
 * (qits-4009): one row per worktree and commit, its newest run with the earlier ones (reruns)
 * under it; the rows running first, then those waiting to run, in the order they were made, then
 * the ended ones, newest first.
 */
export function worktreeRuns(
  runs: readonly FoldPipeline[] | null | undefined,
): readonly WorktreeRun[] {
  const groups = new Map<string, FoldPipeline[]>();
  for (const run of runs ?? []) {
    const key = `${run.worktreeId ?? ''}@${run.sha ?? ''}`;
    const group = groups.get(key);
    if (group) group.push(run);
    else groups.set(key, [run]);
  }
  const rows = [...groups.entries()].map(([key, group]): WorktreeRun => {
    const sorted = [...group].sort(
      (a, b) => (b.generation ?? 0) - (a.generation ?? 0) || created(b) - created(a),
    );
    const [newest, ...earlier] = sorted;
    return {
      key,
      label: worktreeLabelOf(newest),
      newest,
      earlier,
      runs: sorted.length,
      standing: standingOf(newest),
    };
  });
  return rows.sort((a, b) => {
    const byStanding = ORDER[a.standing] - ORDER[b.standing];
    if (byStanding) return byStanding;
    return a.standing === 'ended'
      ? created(b.newest) - created(a.newest)
      : created(a.newest) - created(b.newest);
  });
}
