import type { FoldBuild, ReleaseBuilds } from './release-builds.consumes';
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
