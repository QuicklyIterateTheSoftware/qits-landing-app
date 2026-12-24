import { addressOf } from '$core/release-requests/release-request-writes';
import type { ChipTone } from '$ui/components/chip/chip';
import { formatDuration, formatSeconds } from '$core/time/duration';

/**
 * The Builds pages' reading of qits-release's step runs (qits-3953): pure, so the pages only draw.
 * The service answers the steps in the order the platform runs them; nothing here sorts them.
 */

/**
 * Where a step or a request stands in the platform's order. STOPPED (qits-3973) is a step that
 * has not started and whose request does not move by itself (REJECTED, for one): it is not part
 * of the queue, so it is shown and counted apart from Waiting.
 */
export type QueueGroup = 'RUNNING' | 'NEXT' | 'WAITING' | 'STOPPED' | 'FINISHED';

/** A place in the queue as the service answers it (`ReleaseQueueDto`). */
export interface QueueFields {
  readonly group?: string | null;
  readonly position?: number | null;
  readonly reason?: string | null;
  readonly predictedStartAt?: string | null;
  readonly predictedFinishAt?: string | null;
}

/** The groups in the order the service answers them, each with its heading. */
export const QUEUE_GROUPS: readonly { readonly group: QueueGroup; readonly label: string }[] = [
  { group: 'RUNNING', label: 'Running now' },
  { group: 'NEXT', label: 'Next' },
  { group: 'WAITING', label: 'Waiting' },
  { group: 'STOPPED', label: 'Stopped' },
  { group: 'FINISHED', label: 'Finished' },
];

/** One group of the answer and its steps, in the answer's order. */
export interface StepSection<T> {
  readonly group: QueueGroup;
  readonly label: string;
  readonly steps: readonly T[];
}

/**
 * `steps` cut into their groups (`queue.group`), each group's steps in the answer's order, the
 * groups in {@link QUEUE_GROUPS}' order. A group with no step is left out. A step of a group this
 * app does not know is put with the finished ones.
 */
export function stepSections<T extends { readonly queue?: QueueFields | null }>(
  steps: readonly T[],
): readonly StepSection<T>[] {
  const known = new Set<string>(QUEUE_GROUPS.map((entry) => entry.group));
  const groupOf = (step: T) => {
    const group = step.queue?.group ?? '';
    return known.has(group) ? group : 'FINISHED';
  };
  return QUEUE_GROUPS.flatMap(({ group, label }) => {
    const inGroup = steps.filter((step) => groupOf(step) === group);
    return inGroup.length ? [{ group, label, steps: inGroup }] : [];
  });
}

/** Step states that are still going: what Cancel can stop. */
const LIVE_STATES: ReadonlySet<string> = new Set([
  'QUEUED',
  'STARTING',
  'LEASED',
  'RUNNING',
  'ENDING',
  'OWED',
]);

/** Whether a step in `state` has not ended. */
export function isLiveStep(state: string | null | undefined): boolean {
  return LIVE_STATES.has(state ?? '');
}

/** A step's state as its chip's tone: going, done, failed, or other. */
export function stepTone(state: string | null | undefined): ChipTone {
  switch (state) {
    case 'SUCCEEDED':
      return 'ok';
    case 'FAILED':
      return 'failed';
    case 'STARTING':
    case 'LEASED':
    case 'RUNNING':
    case 'ENDING':
      return 'waiting';
    default:
      return 'neutral';
  }
}

/** A step's state as its chip says it: `running`, `failed`, …; `unknown` when missing. */
export function stepStateLabel(state: string | null | undefined): string {
  return (state || 'unknown').toLowerCase();
}

/**
 * A place in the queue as a short chip: `running`, `next #2` (`next` without a position),
 * `waiting`, `stopped`; null once ended or when the answer has no queue.
 */
export function queueChip(
  queue: QueueFields | null | undefined,
): { readonly label: string; readonly tone: ChipTone } | null {
  switch (queue?.group) {
    case 'RUNNING':
      return { label: 'running', tone: 'ok' };
    case 'NEXT':
      return {
        label: queue.position ? `next #${queue.position}` : 'next',
        tone: 'waiting',
      };
    case 'WAITING':
      return { label: 'waiting', tone: 'neutral' };
    case 'STOPPED':
      return { label: 'stopped', tone: 'neutral' };
    default:
      return null;
  }
}

/**
 * When a predicted instant is, from `nowMs`: `in 4m 10s`, `in 1h 3m`; `any moment` once it has
 * passed; `''` when missing or unreadable.
 */
export function formatUntil(iso: string | null | undefined, nowMs = Date.now()): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(at)) return '';
  const ms = at - nowMs;
  return ms <= 0 ? 'any moment' : `in ${formatDuration(ms)}`;
}

/**
 * What the queue predicts, as one line: `starts in 2m · done in 6m`; `done in 6m` while it runs;
 * `''` when nothing is predicted or it has ended.
 */
export function queueForecast(queue: QueueFields | null | undefined, nowMs = Date.now()): string {
  if (!queue || queue.group === 'FINISHED' || queue.group === 'STOPPED') return '';
  const parts: string[] = [];
  const start = formatUntil(queue.predictedStartAt, nowMs);
  const finish = formatUntil(queue.predictedFinishAt, nowMs);
  if (start && queue.group !== 'RUNNING') parts.push(`starts ${start}`);
  if (finish) parts.push(`done ${finish}`);
  return parts.join(' · ');
}

/** An instant's time of day in UTC, `14:05 UTC`; `''` when missing or unreadable. */
export function clockTime(iso: string | null | undefined): string {
  const at = iso ? new Date(iso) : undefined;
  if (!at || Number.isNaN(at.getTime())) return '';
  return `${at.toISOString().slice(11, 16)} UTC`;
}

/**
 * What the queue predicts, by the clock, for a list that does not tick: `starts 14:05 UTC · done
 * 14:12 UTC`; only the finish while it runs; `''` when nothing is predicted or it has ended.
 */
export function queueForecastAt(queue: QueueFields | null | undefined): string {
  if (!queue || queue.group === 'FINISHED') return '';
  const parts: string[] = [];
  const start = clockTime(queue.predictedStartAt);
  const finish = clockTime(queue.predictedFinishAt);
  if (start && queue.group !== 'RUNNING') parts.push(`starts ${start}`);
  if (finish) parts.push(`done ${finish}`);
  return parts.join(' · ');
}

/** Where a request runs and what it does there, as the service answers it (`ReleasePlacementDto`). */
export interface PlacementFields {
  readonly node?: string | null;
  readonly memoryMb?: number | null;
  readonly requestedMb?: number | null;
  readonly phase?: string | null;
  readonly step?: string | null;
  readonly since?: string | null;
  readonly wait?: string | null;
  readonly waitNode?: string | null;
  readonly detail?: string | null;
}

/** The fields {@link worktreeAndPlace} reads. */
export interface WorktreeFields {
  readonly worktreeKind?: string | null;
  readonly worktree?: string | null;
  readonly place?: string | null;
}

/**
 * A step's worktree by its kind, and where its job runs (qits-4253): `fold build · in the request’s
 * container`, `release 2026.1222.2044 · on the preparer`, `automation pacts-go`, `source <branch>`.
 * Without a place for a step older than jobs; a kind this app does not know shows the name alone.
 */
export function worktreeAndPlace(step: WorktreeFields): string {
  const name = step.worktree ?? '';
  const named = (kind: string) => `${kind} ${name}`.trim();
  const what: Readonly<Record<string, string>> = {
    FOLD: 'fold build',
    SOURCE: named('source'),
    AUTOMATION: named('automation'),
    RELEASE: named('release'),
    RELEASE_COMMIT: named('release commit'),
  };
  const where: Readonly<Record<string, string>> = {
    PREPARER: 'on the preparer',
    CONTAINER: 'in the request’s container',
  };
  return [what[step.worktreeKind ?? ''] ?? name, where[step.place ?? '']]
    .filter(Boolean)
    .join(' · ');
}

/** How a wait's kind reads in a sentence: `memory on laptop`, `approval`. */
const WAIT_WORDS: Readonly<Record<string, string>> = {
  MEMORY: 'memory',
  NODE: 'a node',
  BUILDER: 'an image builder',
  PREPARER: 'the preparer',
  TURN: 'its turn',
  STEP: 'the step before it',
  REQUEST: 'the request ahead of it',
  FOLD: 'its fold',
  SOURCES: 'its sources',
  BUILD: 'its build',
  GATE: 'a gate',
  UPSTREAM: 'an upstream release',
  APPROVAL: 'approval',
  RELEASE: 'its release',
  DEPLOY: 'its deploy',
  PUSH: 'a push or a rerun',
  RETRY: 'a retry',
};

/**
 * Where a request runs (qits-3961): its node and the release memory its container holds, `laptop ·
 * 6000 MB`, or `laptop · 1000 → 6000 MB` while it waits for more; the memory alone while the node's
 * name is not known; `''` when it runs nowhere yet.
 */
export function placementNode(placement: PlacementFields | null | undefined): string {
  const node = placement?.node || '';
  const held = placement?.memoryMb;
  const asked = placement?.requestedMb;
  let memory = '';
  if (typeof held === 'number') {
    memory = typeof asked === 'number' && asked > held ? `${held} → ${asked} MB` : `${held} MB`;
  } else if (typeof asked === 'number') {
    memory = `0 → ${asked} MB`;
  }
  return [node, memory].filter(Boolean).join(' · ');
}

/**
 * What a request does now (qits-3961): `runs build/npm test since 14:05 UTC`, or `waits for memory
 * on laptop`, with the reason as `detail`; null when the service says neither (an ended request, an
 * older answer).
 */
export function placementNow(
  placement: PlacementFields | null | undefined,
): { readonly label: string; readonly detail: string; readonly running: boolean } | null {
  if (!placement) return null;
  const step = [placement.phase, placement.step].filter(Boolean).join('/');
  if (placement.wait) {
    const what = WAIT_WORDS[placement.wait] ?? placement.wait.toLowerCase();
    const on = placement.waitNode ? ` on ${placement.waitNode}` : '';
    return { label: `waits for ${what}${on}`, detail: placement.detail ?? '', running: false };
  }
  if (step) {
    const since = clockTime(placement.since);
    return { label: `runs ${step}${since ? ` since ${since}` : ''}`, detail: '', running: true };
  }
  return null;
}

/** Memory in MB as a person reads it: `4000 MB`; `–` when missing. */
export function formatMb(mb: number | null | undefined): string {
  return typeof mb === 'number' && Number.isFinite(mb) ? `${mb} MB` : '–';
}

/** The fields {@link stepDuration} reads. */
export interface DurationFields {
  readonly state?: string | null;
  readonly startedAt?: string | null;
  readonly durationSeconds?: number | null;
  readonly expectedSeconds?: number | null;
}

/**
 * How long a step ran, against what it usually takes: `3m 5s of ~4m 0s`. A running step counts
 * from `startedAt` to `nowMs` (the page's clock ticks it); an ended one shows its
 * `durationSeconds`. Only the expected time when it has not started (`~4m 0s`); `–` when nothing
 * is known.
 */
export function stepDuration(step: DurationFields, nowMs = Date.now()): string {
  const expected =
    typeof step.expectedSeconds === 'number' ? `~${formatSeconds(step.expectedSeconds)}` : '';
  const started = step.startedAt ? Date.parse(step.startedAt) : NaN;
  let ran: string;
  if (isLiveStep(step.state) && !Number.isNaN(started)) {
    ran = formatDuration(nowMs - started);
  } else if (typeof step.durationSeconds === 'number') {
    ran = formatSeconds(step.durationSeconds);
  } else {
    return expected || '–';
  }
  return expected ? `${ran} of ${expected}` : ran;
}

/**
 * Whether a running step has gone past what it usually takes (`expectedSeconds`), by `nowMs`: the
 * row says so in the warning colour.
 */
export function overdue(step: DurationFields, nowMs = Date.now()): boolean {
  if (!isLiveStep(step.state) || typeof step.expectedSeconds !== 'number') return false;
  const started = step.startedAt ? Date.parse(step.startedAt) : NaN;
  return !Number.isNaN(started) && nowMs - started > step.expectedSeconds * 1000;
}

/** What a failure code means, in words. */
const FAILURES: Readonly<Record<string, string>> = {
  MEMORY: 'not enough memory',
  STEP_FAILED: 'the step failed',
  LEASE_REFUSED: 'no target took it',
  LEASE_LOST: 'its target went away',
  PLAN: 'its plan could not be made',
  BUILDKIT: 'the image build failed',
  LEASE_NOT_STARTED: 'its container did not start',
  TIMEOUT: 'it ran out of time',
  CANCELLED: 'cancelled',
};

/** The fields {@link endedAs} reads. */
export interface EndFields {
  readonly state?: string | null;
  readonly exitCode?: number | null;
  readonly oomKilled?: boolean | null;
  readonly failure?: string | null;
}

/**
 * How a step ended, as one line: `exit 1 · the step failed`, `exit 137 · killed: out of memory`,
 * `cancelled`; `''` while it runs, or when it succeeded with exit 0.
 */
export function endedAs(step: EndFields): string {
  if (isLiveStep(step.state)) return '';
  // A step that succeeded with exit 0 has nothing to add to its chip.
  if (step.state === 'SUCCEEDED' && !step.exitCode && !step.failure) return '';
  const parts: string[] = [];
  if (typeof step.exitCode === 'number') parts.push(`exit ${step.exitCode}`);
  if (step.oomKilled) parts.push('killed: out of memory');
  // An OOM kill already says the memory ran out.
  const said = step.oomKilled && step.failure === 'MEMORY';
  if (step.failure && !said) parts.push(FAILURES[step.failure] ?? step.failure.toLowerCase());
  return parts.join(' · ');
}

/** The Builds page's filters, as the query names them. */
export interface StepFilters {
  /** A repository's name (or id); `''` for every repository. */
  readonly repository: string;
  /** A request's qualified id (or id); `''` for every request. */
  readonly request: string;
  /** One of {@link STATE_FILTERS}' keys; `''` for every step. */
  readonly state: string;
}

/** The state filters the page offers, in order, with their words. The service reads the key. */
export const STATE_FILTERS: readonly { readonly key: string; readonly label: string }[] = [
  { key: '', label: 'All' },
  { key: 'LIVE', label: 'Live' },
  { key: 'RUNNING', label: 'Running' },
  { key: 'NEXT', label: 'Next' },
  { key: 'WAITING', label: 'Waiting' },
  { key: 'STOPPED', label: 'Stopped' },
  { key: 'FINISHED', label: 'Finished' },
  { key: 'FAILED', label: 'Failed' },
];

/** The filters `query` names; an unknown `state` is none. */
export function stepFiltersOf(query: { get(name: string): string | null }): StepFilters {
  const state = (query.get('state') ?? '').toUpperCase();
  return {
    repository: (query.get('repository') ?? '').trim(),
    request: (query.get('request') ?? '').trim(),
    state: STATE_FILTERS.some((filter) => filter.key === state) ? state : '',
  };
}

/** The query `filters` ask the service, leaving out what is not set. */
export function stepQueryOf(filters: StepFilters): {
  state?: string;
  repository?: string;
  request?: string;
} {
  return {
    ...(filters.state ? { state: filters.state } : {}),
    ...(filters.repository ? { repository: filters.repository } : {}),
    ...(filters.request ? { request: filters.request } : {}),
  };
}

/** Whether any filter is set. */
export function filtered(filters: StepFilters): boolean {
  return !!(filters.state || filters.repository || filters.request);
}

/**
 * Why Cancel was refused, in words: a 409 is a step that ended already or a publish step, which is
 * left to finish (the service's own message, as it is, when it sends one); a 503 a busy checkout.
 */
export function cancelRefusal(status: number, message: string | undefined): string {
  if (status === 409) {
    return message
      ? message
      : 'This step cannot be cancelled: it has ended, or it is a publish step, which is left to finish.';
  }
  if (status === 503) return 'The checkout is busy. Try again in a moment.';
  return refusal('cancel this step', status, message);
}

/**
 * Why Rerun was refused, in words: a 409 is a pipeline that still runs, a step of an older move of
 * its worktree, or a request that is queued or ended (the service's own message when it sends one).
 */
export function rerunRefusal(status: number, message: string | undefined): string {
  if (status === 409) {
    return message
      ? message
      : 'This step cannot run again: its pipeline still runs, it is from an older fold, or its request is queued or ended.';
  }
  return refusal('run this step again', status, message);
}

/** A write's refusal in words: 403 is a permission, 0 no answer, else the status and message. */
function refusal(what: string, status: number, message: string | undefined): string {
  if (status === 403) return `You may not ${what} (403).`;
  if (status === 0) return `Could not ${what}: qits-release did not answer.`;
  return `Could not ${what}: ${status}${message ? ` ${message}` : ''}.`;
}

/** What a rerun runs again, in words. */
const SCOPES: Readonly<Record<string, string>> = {
  QA: 'the fold’s pipeline',
  AUTOMATION: 'the automation',
  PUBLISH: 'the release’s publish phase',
  SOURCE: 'the branch’s pipeline',
};

/** What a rerun said it does: `Running again: the fold’s pipeline. <detail>`. */
export function rerunNote(scope: string | null | undefined, detail: string | null | undefined) {
  const what = (scope && SCOPES[scope]) || (scope ? scope.toLowerCase() : 'the pipeline');
  return `Running again: ${what}.${detail ? ` ${detail}` : ''}`;
}

/** How a step's own doors are addressed (its log, a rerun, a cancel): under its request. */
export function stepParams(step: {
  readonly id?: number | null;
  readonly requestQualifiedId?: string | null;
  readonly projectSlug?: string | null;
}) {
  const { path, query } = addressOf({
    qualifiedId: step.requestQualifiedId,
    projectSlug: step.projectSlug,
  });
  return { path: { ...path, stepRunId: step.id ?? 0 }, query };
}

/** The request of the step a page shows, as its page is addressed: its qualified id. */
export function requestRefOf(step: { readonly requestQualifiedId?: string | null }): string {
  return step.requestQualifiedId ?? '';
}

/**
 * Where a step runs or ran: its target's name. A step that has started was placed, so without a name
 * its target is one that qits-system does not name (any more); one that has not is `unplaced`.
 */
export function stepTarget(
  step: { readonly targetName?: string | null; readonly startedAt?: string | null },
  unplaced: string,
): string {
  return step.targetName || (step.startedAt ? 'a target without a known name' : unplaced);
}
