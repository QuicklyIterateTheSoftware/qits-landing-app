import type { ChipTone } from '$ui/components/chip/chip';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { durationBetween, elapsedSince } from '$core/time/duration';
import type { PreparerCommand, ReleasePreparer } from './preparers.consumes';
import { stepStateLabel } from './release-steps';

/**
 * A target's release preparer in words (qits-4253): pure, so its block on the target's card only
 * draws. Most of what runs there lasts about a second, so an idle preparer is told by its last step.
 */

/** What a preparer is, in one sentence. */
export const PREPARER_PURPOSE =
  'Checks out code and runs the platform’s own steps for every release request on this target.';

/**
 * How often an open block reads the preparers. They belong to no one release request, so no live
 * stream and no event tells what they run; qits-release reads qits-system as often.
 */
export const PREPARERS_EVERY_MS = 5_000;

/** How a preparer's state reads, and its chip's tone. */
export interface PreparerState {
  readonly label: string;
  readonly tone: ChipTone;
}

/** The preparer's state as its chip says it; one this app does not know by its own name. */
export function preparerState(state: string | null | undefined): PreparerState {
  switch (state) {
    case 'QUEUED':
      return { label: 'Queued', tone: 'waiting' };
    case 'GRANTED':
      return { label: 'Granted', tone: 'ok' };
    case 'RUNNING':
      return { label: 'Running', tone: 'ok' };
    case 'ENDING':
      return { label: 'Ending', tone: 'neutral' };
    case 'FAILED':
      return { label: 'Failed', tone: 'failed' };
    case 'EXITED':
      return { label: 'Exited', tone: 'neutral' };
    case 'ENDED':
      return { label: 'Ended', tone: 'neutral' };
    default:
      return { label: state || 'Unknown', tone: 'neutral' };
  }
}

const holds = (preparer: ReleasePreparer) => (preparer.memoryHeldMb ?? 0) > 0;
const asks = (preparer: ReleasePreparer) => (preparer.memoryAskedMb ?? 0) > 0;

/**
 * Its memory: `idle, limit 128 MB`, `320 MB held, limit 448 MB`, `1000 MB held, waits for
 * 2000 MB, limit 1000 MB`. Idle is only one that runs, holds and awaits nothing and has no step.
 */
export function preparerMemory(preparer: ReleasePreparer): string {
  const idle =
    preparer.state === 'RUNNING' &&
    !holds(preparer) &&
    !asks(preparer) &&
    !preparer.commands?.length;
  return [
    holds(preparer) ? `${preparer.memoryHeldMb} MB held` : idle ? 'idle' : 'none held',
    ...(asks(preparer) ? [`waits for ${preparer.memoryAskedMb} MB`] : []),
    ...(typeof preparer.memoryLimitMb === 'number' ? [`limit ${preparer.memoryLimitMb} MB`] : []),
  ].join(', ');
}

/**
 * What the Now line says when no step runs or waits there. The push of a release image runs there
 * without being a step, so memory without a step is named, never called nothing.
 */
export function preparerWithoutStep(preparer: ReleasePreparer): string {
  if (holds(preparer)) return 'no step, but it holds memory, as while it pushes a release image';
  if (asks(preparer))
    return 'no step, but it waits for memory, as before it pushes a release image';
  return 'nothing';
}

/**
 * One step there: `checkout · qdegs-rr-30 · running 1s`, `… · running since <instant>` past a day,
 * `… · waits for its turn`, or `… · waits: <the service's reason>`.
 */
export function preparerCommand(command: PreparerCommand, nowMs = Date.now()): string {
  return [command.step, command.requestQualifiedId, standing(command, nowMs)].join(' · ');
}

function standing(command: PreparerCommand, nowMs: number): string {
  if (command.state !== 'RUNNING') {
    const why = (command.detail ?? '').replace(/^Waiting: /, '');
    return why ? `waits: ${why}` : 'waits for its turn';
  }
  if (!command.startedAt) return 'running';
  const elapsed = elapsedSince(command.startedAt, nowMs);
  return elapsed ? `running ${elapsed}` : `running since ${formatInstant(command.startedAt)}`;
}

/** The last step that ended there: `checkout · qbuio-rr-120 · 5m ago, took 1s`; `failed 5m ago`. */
export function preparerLast(preparer: ReleasePreparer, nowMs = Date.now()): string {
  const last = preparer.lastCommand;
  if (!last) return 'none among the platform’s newest steps';
  const ended = formatRelativeTime(last.finishedAt, nowMs);
  const took = durationBetween(last.startedAt, last.finishedAt);
  const how = last.state === 'SUCCEEDED' ? ended : `${stepStateLabel(last.state)} ${ended}`;
  return [last.step, last.requestQualifiedId, took === '–' ? how : `${how}, took ${took}`].join(
    ' · ',
  );
}
