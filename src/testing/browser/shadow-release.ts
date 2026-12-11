import type { HttpTestingController } from '@angular/common/http/testing';
import { goldenMaster } from './golden-master';

/**
 * The new release service's reads (qits-3380) in a page spec: the shadow run's pairs, the mirror
 * request and the targets that name it. A page that shows a release request, or a list of them,
 * now makes them; these helpers answer them from qits-release's golden masters
 * (`@qits/release-golden-masters`, qits-3669), registered like any golden master.
 */

/** No mirror: the repository's pairs, empty. */
export const NO_MIRROR = 'no mirrored release request';
/** A mirror with a green build, of qits-projects' "a project with release requests in every state". */
export const GREEN_MIRROR = 'a mirrored release request with a green build';

/**
 * The state that records the whole run's pairs (no `repoId`) for each state of the repository's:
 * qits-release records the two forms in states of their own.
 */
const WHOLE_RUN: Readonly<Record<string, string>> = {
  [NO_MIRROR]: 'a shadow run with no mirrored release request',
  [GREEN_MIRROR]: 'a shadow run with a mirrored release request with a green build',
};

const PAIRS = '/release/api/shadow/requests';

/**
 * Answers every open read of the shadow run's pairs with `state`'s recording: a repository's
 * (`?repoId=`) with its own, the whole run's with its whole-run state's ({@link WHOLE_RUN}). How
 * many it answered.
 */
export async function answerShadowPairs(
  http: HttpTestingController,
  state: string = NO_MIRROR,
): Promise<number> {
  // The generated client writes the query into the URL.
  const calls = http.match((r) => r.url === PAIRS || r.url.startsWith(`${PAIRS}?`));
  for (const call of calls) {
    const whole = !call.request.urlWithParams.includes('repoId=');
    const recorded = whole ? WHOLE_RUN[state] : state;
    if (!recorded) throw new Error(`qits-release records no whole-run pairs for '${state}'`);
    call.flush(await goldenMaster(recorded, 'listShadowPairs', 'qits-release'));
  }
  return calls.length;
}

/** Answers the mirror request's read and the targets' read of `state`. */
export async function answerMirror(
  http: HttpTestingController,
  state: string = GREEN_MIRROR,
): Promise<void> {
  for (const call of http.match((r) =>
    /^\/release\/api\/repositories\/[^/]+\/release-requests\/[^/]+$/.test(r.url),
  )) {
    call.flush(await goldenMaster(state, 'getReleaseRequest', 'qits-release'));
  }
  for (const call of http.match((r) => r.url === '/system/api/targets')) {
    call.flush(await goldenMaster('a connected target with leases', 'listTargets', 'qits-system'));
  }
}

/** Answers every open read of the new release service with an error: the service is down. */
export function failShadow(http: HttpTestingController): number {
  const calls = http.match((r) => r.url.startsWith('/release/api/shadow/'));
  for (const call of calls) call.flush(null, { status: 503, statusText: 'Service Unavailable' });
  return calls.length;
}
