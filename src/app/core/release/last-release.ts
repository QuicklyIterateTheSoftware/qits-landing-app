import { isProject, type ProjectRef } from '$core/events/project-ref';
import { payloadField, type WithPayload } from '$core/events/refresh-on';
import { requestTone, type ReleaseTone } from '$core/projects/release-requests';
import { releaseEventName } from './release-step-events';
import type { ProjectRelease } from './project-releases.consumes';

/** The states of a request whose release is cut: RELEASED (tagged), FINALIZED (on main). */
const RELEASED_STATES: ReadonlySet<string> = new Set(['RELEASED', 'FINALIZED']);

/** The states of a request that will not release: refused for good or taken back. */
const CLOSED_STATES: ReadonlySet<string> = new Set(['WITHDRAWN', 'SUPERSEDED', 'DECLINED']);

/** A day in ms: past it, a live active timestamp is omitted (matches `elapsedSince`). */
const DAY_MS = 86_400_000;

/**
 * Timing facts of one release request (qits-3996, qits-4160): either its finalized duration
 * (`seconds` alone), or for an in-progress attempt its accumulated non-wait work seconds
 * (`seconds`) plus the start of its current active work segment (`activeStartedAtMs`, undefined
 * while paused in a queue wait, approval wait, or deploy hold), alongside its repository's
 * historical p95 release duration (`p95Seconds`).
 */
export interface ReleaseTiming {
  /** Finalized duration, or accumulated non-wait work seconds so far while in progress. */
  readonly seconds: number | undefined;
  /** Epoch ms when the current active work segment began; undefined when ended or paused. */
  readonly activeStartedAtMs?: number | undefined;
  /** Historical p95 release duration of the repository in seconds; undefined when none yet. */
  readonly p95Seconds?: number | undefined;
  /** True when the request has live timing and is currently paused (queue/approval/hold). */
  readonly paused?: boolean;
}

/**
 * A repository's release request as its Components tile shows it (qits-3653, qits-4160): its open
 * request, else its last released one, with its finalized or live timing and historical p95.
 */
export interface LastRelease extends ReleaseTiming {
  /** The request's version; its id without the repository's name (`rr-4`) while it has none. */
  readonly label: string;
  /** Its state's colour (`requestTone`). */
  readonly tone: ReleaseTone;
}

/** Shape shared by any release request answer carrying timing fields. */
export interface TimedReleaseRequest {
  readonly releaseSeconds?: number | null;
  readonly p95ReleaseSeconds?: number | null;
  readonly timing?: {
    readonly elapsedSeconds?: number | null;
    readonly activeStartedAt?: string | null;
  } | null;
}

/** Milliseconds of an ISO instant; undefined for none or one that does not parse. */
function millis(instant: string | undefined | null): number | undefined {
  if (!instant) return undefined;
  const at = Date.parse(instant);
  return Number.isNaN(at) ? undefined : at;
}

/**
 * A request's finalized release time in seconds, as qits-release-service measures it (qits-3996):
 * its latest attempt only (a fold, a rerun or a retry starts it again), with queue waits and waits
 * on people left out. Undefined while the attempt runs.
 */
export function releaseSeconds(request: TimedReleaseRequest): number | undefined {
  return request.releaseSeconds ?? undefined;
}

/**
 * Extracts finalized or in-progress live timing and historical p95 from a release request
 * (qits-4160). Backwards compatible with older answers that omit `timing` or `p95ReleaseSeconds`.
 */
export function releaseTimingOf(request: TimedReleaseRequest): ReleaseTiming {
  const p95Seconds = request.p95ReleaseSeconds ?? undefined;
  const finalized = request.releaseSeconds ?? undefined;
  if (finalized !== undefined) {
    return { seconds: finalized, activeStartedAtMs: undefined, p95Seconds, paused: false };
  }
  const elapsed = request.timing?.elapsedSeconds ?? undefined;
  const activeStartedAtMs = millis(request.timing?.activeStartedAt);
  if (elapsed !== undefined || activeStartedAtMs !== undefined) {
    return {
      seconds: elapsed ?? 0,
      activeStartedAtMs,
      p95Seconds,
      paused: activeStartedAtMs === undefined,
    };
  }
  return { seconds: undefined, activeStartedAtMs: undefined, p95Seconds, paused: false };
}

/**
 * Whether an active work segment should tick live at `nowMs`: running and started within a day.
 * Past a day (such as a recorded fixture from an earlier date), ticking stops (matches
 * `elapsedSince` in `$core/time/duration`).
 */
export function isLiveTicking(activeStartedAtMs: number | undefined, nowMs = Date.now()): boolean {
  return activeStartedAtMs !== undefined && nowMs - activeStartedAtMs <= DAY_MS;
}

/**
 * Effective release duration in whole seconds at `nowMs` (qits-4160):
 * - Finalized request: `seconds` (`releaseSeconds`).
 * - In-progress & paused: `seconds` (frozen accumulated non-wait seconds).
 * - In-progress & active: `seconds + max(0, round((nowMs - activeStartedAtMs) / 1000))`, or
 *   `undefined` if `activeStartedAtMs` is more than a day old.
 */
export function liveReleaseSeconds(
  timing: Pick<ReleaseTiming, 'seconds' | 'activeStartedAtMs'>,
  nowMs = Date.now(),
): number | undefined {
  if (timing.activeStartedAtMs !== undefined) {
    const deltaMs = nowMs - timing.activeStartedAtMs;
    if (deltaMs > DAY_MS) return undefined;
    return (timing.seconds ?? 0) + Math.max(0, Math.round(deltaMs / 1000));
  }
  return timing.seconds;
}

/**
 * The release request the Components tile of the project's repository `repoName` shows (qits-3653, qits-4160): its
 * newest (by `createdAt`) request that is still open, else its newest released one (RELEASED or
 * FINALIZED, with a version). A request is open in every state but those two and the closed ones
 * (withdrawn, superseded, declined); a REJECTED request counts as open, as a push brings it back.
 * None: undefined.
 */
export function lastRelease(
  requests: readonly ProjectRelease[],
  repoName: string | null | undefined,
): LastRelease | undefined {
  if (!repoName) return undefined;
  const own = requests.filter((request) => request.repoName === repoName);
  const open = newest(
    own.filter(
      (request) =>
        !RELEASED_STATES.has(request.state ?? '') && !CLOSED_STATES.has(request.state ?? ''),
    ),
  );
  if (open) {
    return {
      label: open.version || shortId(open.qualifiedId),
      tone: requestTone(open.state),
      ...releaseTimingOf(open),
    };
  }
  const released = newest(
    own.filter((request) => !!request.version && RELEASED_STATES.has(request.state ?? '')),
  );
  return released
    ? {
        label: released.version ?? '',
        tone: requestTone(released.state),
        ...releaseTimingOf(released),
      }
    : undefined;
}

/**
 * A request's id without its repository's name, which its tile already shows: `rr-4` of
 * `contract-ui-jslib-rr-4`. An id of another form stays whole.
 */
function shortId(qualifiedId: string | undefined): string {
  const id = qualifiedId ?? '';
  const at = id.lastIndexOf('-rr-');
  return at < 0 ? id : id.slice(at + 1);
}

/** The newest of `requests` by `createdAt`; undefined for none. */
function newest(requests: readonly ProjectRelease[]): ProjectRelease | undefined {
  return requests.reduce<ProjectRelease | undefined>(
    (best, request) =>
      !best || (millis(request.createdAt) ?? 0) > (millis(best.createdAt) ?? 0) ? request : best,
    undefined,
  );
}

/**
 * Release events that can cut a release, bring it to main, or pause/resume an in-progress
 * request's live timer (qits-4160).
 */
export const RELEASE_STATE_EVENTS = [
  'ReleaseRequestStateChanged',
  'ReleaseRequestChanged',
  'ReleaseRequestStepChanged',
] as const;

const LAST_RELEASE_EVENT_SET: ReadonlySet<string> = new Set(RELEASE_STATE_EVENTS);

/**
 * Whether `event` can move the last release or live timing of one of the repositories `names` of
 * `project`: a release state, request, or step event of the project naming one of them, or naming no
 * repository.
 */
export function movesLastRelease(
  event: WithPayload,
  names: ReadonlySet<string>,
  project: ProjectRef | undefined,
): boolean {
  if (!LAST_RELEASE_EVENT_SET.has(releaseEventName(event))) return false;
  const named = payloadField(event, 'projectSlug') ?? payloadField(event, 'projectId');
  if (named !== undefined && !isProject(named, project)) return false;
  const repoName = payloadField(event, 'repoName');
  return repoName === undefined || names.has(repoName);
}
