import { payloadField, type WithPayload } from '$core/events/refresh-on';
import { requestTone, type ReleaseTone } from '$core/projects/release-requests';
import type { ProjectRelease } from './shadow-release.consumes';
import { isShadowEvent, SHADOW_PREFIX } from './shadow-release-events';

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
  /** Its release time in seconds, waits on people left out; undefined until it reached main. */
  readonly seconds: number | undefined;
}

/** Milliseconds of an ISO instant; undefined for none or one that does not parse. */
function millis(instant: string | undefined | null): number | undefined {
  if (!instant) return undefined;
  const at = Date.parse(instant);
  return Number.isNaN(at) ? undefined : at;
}

/**
 * A release's working time in seconds (qits-3653): from the request's opening (`createdAt`) until
 * its release reached main (`mergedToMainAt`), less the time it waited on people.
 *
 * What counts as a wait: the approval gate standing ungranted. That wait starts when the fold's
 * build verdict was set (`buildVerdict.updatedAt`: the fold is ready for a person from then on)
 * and ends when the request was approved (`approvedAt`). An approval given before the verdict, or
 * a request that needs none (`approvalRequired` false), waited nothing.
 *
 * Not left out, as the request does not record it: a deploy hold or a deployment held for
 * approval in qits-deployments, which happen between the tag and main (the release request
 * carries no time it was granted). Undefined until the release reached main.
 */
export function releaseSeconds(request: ProjectRelease): number | undefined {
  const opened = millis(request.createdAt);
  const merged = millis(request.mergedToMainAt);
  if (opened === undefined || merged === undefined || merged < opened) return undefined;
  let wait = 0;
  const approved = millis(request.approvedAt);
  const ready = millis(request.buildVerdict?.updatedAt);
  if (request.approvalRequired && approved !== undefined && ready !== undefined) {
    wait = Math.max(0, Math.min(approved, merged) - Math.max(ready, opened));
  }
  return Math.round((merged - opened - wait) / 1000);
}

/**
 * The release request repository `repoId`'s Components tile shows (qits-3653): its newest (by
 * `createdAt`) request that is still open, else its newest released one (RELEASED or FINALIZED,
 * with a version). A request is open in every state but those two and the closed ones (withdrawn,
 * superseded, declined); a REJECTED request counts as open, as a push brings it back. None:
 * undefined.
 */
export function lastRelease(
  requests: readonly ProjectRelease[],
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
      seconds: undefined,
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
function newest(requests: readonly ProjectRelease[]): ProjectRelease | undefined {
  return requests.reduce<ProjectRelease | undefined>(
    (best, request) =>
      !best || (millis(request.createdAt) ?? 0) > (millis(best.createdAt) ?? 0) ? request : best,
    undefined,
  );
}

/** State moves that can cut a release or bring it to main (prefixed before cutover, bare after). */
export const RELEASE_STATE_EVENTS = [
  `${SHADOW_PREFIX}ReleaseRequestStateChanged`,
  'ReleaseRequestStateChanged',
] as const;

/**
 * Whether `event` can move the last release of one of `repoIds`: a release state move of a
 * request in one of them, or one naming no repository.
 */
export function movesLastRelease(event: WithPayload, repoIds: ReadonlySet<string>): boolean {
  if (!isShadowEvent(event) && event.name !== 'ReleaseRequestStateChanged') return false;
  const repoId = payloadField(event, 'repoId');
  return repoId === undefined || repoIds.has(repoId);
}
