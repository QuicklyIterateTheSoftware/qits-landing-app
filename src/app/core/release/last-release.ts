import { payloadField, type WithPayload } from '$core/events/refresh-on';
import { requestTone, type ReleaseTone } from '$core/projects/release-requests';
import type { RepositoryRelease } from './repository-releases.consumes';

/** The states of a request whose release is cut: RELEASED (tagged), FINALIZED (on main). */
const RELEASED_STATES: ReadonlySet<string> = new Set(['RELEASED', 'FINALIZED']);

/** The states of a request that will not release: refused for good or taken back. */
const CLOSED_STATES: ReadonlySet<string> = new Set(['WITHDRAWN', 'SUPERSEDED', 'DECLINED']);

/**
 * A repository's release request as its Components tile shows it (qits-3653): its open request,
 * else its last released one.
 */
export interface LastRelease {
  /** The request's version; its id without the repository's name (`rr-4`) while it has none. */
  readonly label: string;
  /** Its state's colour (`requestTone`). */
  readonly tone: ReleaseTone;
  /** Its release time in seconds (`releaseSeconds`); undefined while its attempt runs. */
  readonly seconds: number | undefined;
}

/** Milliseconds of an ISO instant; undefined for none or one that does not parse. */
function millis(instant: string | undefined | null): number | undefined {
  if (!instant) return undefined;
  const at = Date.parse(instant);
  return Number.isNaN(at) ? undefined : at;
}

/**
 * A request's release time in seconds, as qits-release-service measures it (qits-3996): its
 * latest attempt only (a fold, a rerun or a retry starts it again), with queue waits and waits on
 * people left out. Undefined while the attempt runs.
 */
export function releaseSeconds(request: RepositoryRelease): number | undefined {
  return request.releaseSeconds ?? undefined;
}

/**
 * The release request repository `repoId`'s Components tile shows (qits-3653): its newest (by
 * `createdAt`) request that is still open, else its newest released one (RELEASED or FINALIZED,
 * with a version). A request is open in every state but those two and the closed ones (withdrawn,
 * superseded, declined); a REJECTED request counts as open, as a push brings it back. None:
 * undefined.
 */
export function lastRelease(
  requests: readonly RepositoryRelease[],
  repoId: string | undefined,
): LastRelease | undefined {
  if (!repoId) return undefined;
  const own = requests.filter((request) => request.repoId === repoId);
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
      seconds: releaseSeconds(open),
    };
  }
  const released = newest(
    own.filter((request) => !!request.version && RELEASED_STATES.has(request.state ?? '')),
  );
  return released
    ? {
        label: released.version ?? '',
        tone: requestTone(released.state),
        seconds: releaseSeconds(released),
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
function newest(requests: readonly RepositoryRelease[]): RepositoryRelease | undefined {
  return requests.reduce<RepositoryRelease | undefined>(
    (best, request) =>
      !best || (millis(request.createdAt) ?? 0) > (millis(best.createdAt) ?? 0) ? request : best,
    undefined,
  );
}

/** State moves that can cut a release or bring it to main. */
export const RELEASE_STATE_EVENTS = ['ReleaseRequestStateChanged'] as const;

/**
 * Whether `event` can move the last release of one of `repoIds`: a release state move of a
 * request in one of them, or one naming no repository.
 */
export function movesLastRelease(event: WithPayload, repoIds: ReadonlySet<string>): boolean {
  if (event.name !== 'ReleaseRequestStateChanged') return false;
  const repoId = payloadField(event, 'repoId');
  return repoId === undefined || repoIds.has(repoId);
}
