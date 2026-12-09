import { payloadField, type WithPayload } from '$core/events/refresh-on';
import type { ProjectRelease } from './shadow-release.consumes';
import { isShadowEvent, SHADOW_PREFIX } from './shadow-release-events';

/** The states of a request whose release is cut: RELEASED (tagged), FINALIZED (on main). */
const RELEASED_STATES: ReadonlySet<string> = new Set(['RELEASED', 'FINALIZED']);

/** A repository's last release, as its Components tile shows it (qits-3653). */
export interface LastRelease {
  /** The released version. */
  readonly version: string;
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
 * The last release of repository `repoId` among a project's requests (qits-3653): the newest
 * (by `createdAt`) request that is RELEASED or FINALIZED with a version. None: undefined.
 */
export function lastRelease(
  requests: readonly ProjectRelease[],
  repoId: string | undefined,
): LastRelease | undefined {
  if (!repoId) return undefined;
  const newest = requests
    .filter(
      (request) =>
        request.repoId === repoId && !!request.version && RELEASED_STATES.has(request.state ?? ''),
    )
    .reduce<ProjectRelease | undefined>(
      (best, request) =>
        !best || (millis(request.createdAt) ?? 0) > (millis(best.createdAt) ?? 0) ? request : best,
      undefined,
    );
  return newest ? { version: newest.version ?? '', seconds: releaseSeconds(newest) } : undefined;
}

/** The new service's state move, the one event that can cut a release or bring it to main. */
export const RELEASE_STATE_EVENTS = [`${SHADOW_PREFIX}ReleaseRequestStateChanged`] as const;

/**
 * Whether `event` can move the last release of one of `repoIds`: the new service's state move of
 * a request in one of them, or one naming no repository.
 */
export function movesLastRelease(event: WithPayload, repoIds: ReadonlySet<string>): boolean {
  if (!isShadowEvent(event)) return false;
  const repoId = payloadField(event, 'repoId');
  return repoId === undefined || repoIds.has(repoId);
}
