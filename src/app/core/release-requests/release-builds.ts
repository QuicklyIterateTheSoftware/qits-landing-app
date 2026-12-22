import type {
  FoldBuild,
  FoldPipeline,
  ReleaseBuilds,
  RunJob,
  RunStep,
} from './release-builds.consumes';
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

/** What a job's title calls the node's preparer: the word its tooltip explains. */
export const PREPARER = 'preparer';

/** What the preparer is, for the tooltip on the word. */
export const PREPARER_EXPLAINED =
  'One container per node that checks out code and runs the platform’s own steps for every request.';

/** Skipped steps the service gives the same sentence for. */
export interface SkippedSteps {
  /** The service's own sentence, as it is; empty when it gave none. */
  readonly why: string;
  readonly steps: readonly RunStep[];
}

/** One job as the Builds tab reads it (qits-4253). */
export interface JobReading {
  readonly id: RunJob['id'];
  /** What it does, by its phases: `Checkout`, `Dependencies and build`; its name without any. */
  readonly work: string;
  /** Where it runs, up to the word the tooltip explains: `on the node’s`; empty if unknown. */
  readonly where: string;
  /** Whether it runs in the node's preparer, so {@link where} ends in {@link PREPARER}. */
  readonly inPreparer: boolean;
  /** The whole title: `Checkout · on the node’s preparer`. */
  readonly title: string;
  /** The steps that ran, run or are to run: every step but the skipped ones, in order. */
  readonly steps: readonly RunStep[];
  /** The one line its skipped steps fold into: `3 steps kept from the fold build`; empty if none. */
  readonly skippedLine: string;
  /** The skipped steps by the service's sentence, in order. */
  readonly skipped: readonly SkippedSteps[];
}

/** How qits-release starts the sentence of a skipped step whose result the fold build left. */
const KEPT = 'Kept: ';
const isSkipped = (step: RunStep) => step.state === 'SKIPPED';
const isKept = (step: RunStep) => isSkipped(step) && !!step.detail?.startsWith(KEPT);

/** `Checkout`, `Dependencies and build`, `Dependencies, build and publish`. */
function phasesOf(steps: readonly RunStep[]): string {
  const phases = [...new Set(steps.map((step) => step.phase ?? '').filter(Boolean))];
  const last = phases.pop() ?? '';
  const words = phases.length ? `${phases.join(', ')} and ${last}` : last;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const counted = (count: number) => `${count} ${count === 1 ? 'step' : 'steps'}`;

/** `3 steps kept from the fold build`, `4 steps skipped`, or both; empty for no step. */
function skippedLineOf(skipped: readonly RunStep[]): string {
  const kept = skipped.filter(isKept).length;
  const others = skipped.length - kept;
  return [
    ...(kept ? [`${counted(kept)} kept from the fold build`] : []),
    ...(others ? [`${counted(others)} skipped`] : []),
  ].join(', ');
}

/**
 * A job as the Builds tab reads it (qits-4253). The title names the phases of the steps that were
 * not skipped, as the service names a job by its first phase only; a job whose every step was
 * skipped is named by all its phases. Only {@link KEPT} says that the fold build left the result:
 * any other sentence reads `skipped`.
 */
export function readJob(job: RunJob): JobReading {
  const all = job.steps ?? [];
  const steps = all.filter((step) => !isSkipped(step));
  const skipped = all.filter(isSkipped);
  const groups = new Map<string, RunStep[]>();
  for (const step of skipped) {
    const why = step.detail ?? '';
    const group = groups.get(why);
    if (group) group.push(step);
    else groups.set(why, [step]);
  }
  const work = phasesOf(steps.length ? steps : all) || job.name || 'Job';
  const inPreparer = job.place === 'PREPARER' && all.length > 0;
  const where = inPreparer
    ? 'on the node’s'
    : job.place === 'CONTAINER' && all.length > 0
      ? 'in the request’s own container'
      : '';
  return {
    id: job.id,
    work,
    where,
    inPreparer,
    title: where ? `${work} · ${where}${inPreparer ? ` ${PREPARER}` : ''}` : work,
    steps,
    skippedLine: skippedLineOf(skipped),
    skipped: [...groups].map(([why, steps]) => ({ why, steps })),
  };
}

/** The step by which a release takes over the fold build's folder (qits-4251). */
const RELEASE_MOVE = 'move to the release commit';

/** The states of a step that ended without having done its work. */
const UNDONE: ReadonlySet<string> = new Set(['FAILED', 'CANCELLED', 'SUPERSEDED', 'SKIPPED']);

/**
 * What a release's run says of the fold build's folder (qits-4253), empty for any other run. Holding
 * the step {@link RELEASE_MOVE} is not enough: a release that moved to another node, or whose
 * commit changes a dependency, has that step too and prepares again. So the steps kept decide:
 *
 * - some kept and no dependency step run again: nothing is prepared twice;
 * - some kept, but a dependency step runs again: only a part is kept;
 * - none kept: it prepares again.
 *
 * Nothing is said when the move ended without success (its run was superseded, say), as the release
 * never worked in the folder then, nor when it has nothing to prepare.
 */
export function foldFolderNote(run: FoldPipeline): string {
  const steps = (run.jobs ?? []).flatMap((job) => job.steps ?? []);
  const move = steps.find((step) => step.step === RELEASE_MOVE);
  if (!move || UNDONE.has(move.state ?? '')) return '';
  const again = steps.some((step) => step.phase === 'dependencies' && !isSkipped(step));
  if (steps.some(isKept)) {
    return again
      ? 'Works in the fold build’s folder and keeps a part of what was prepared there.'
      : 'Works in the fold build’s folder, so nothing is prepared twice.';
  }
  return again ? 'Nothing was kept from the fold build, so this release prepares again.' : '';
}
