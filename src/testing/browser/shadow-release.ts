import type { HttpTestingController } from '@angular/common/http/testing';
import { goldenMaster } from './golden-master';

/**
 * The new release service's reads (qits-3380) in a page spec: the shadow run's pairs, the mirror
 * request and the targets that name it. A page that shows a release request, or a list of them,
 * now makes them; these helpers answer them from qits-release's stand-in recordings
 * (`src/testing/release-golden-masters.ts`), registered like any golden master.
 */

/** No mirror: the repository's pairs, empty. */
export const NO_MIRROR = 'no mirrored release request';
/** A mirror with a green build, of qits-projects' "a project with release requests in every state". */
export const GREEN_MIRROR = 'a mirrored release request with a green build';

const PAIRS = '/release/api/shadow/requests';

/**
 * Answers every open read of the shadow run's pairs with `state`'s recording: a repository's
 * (`?repoId=`) with its own, the whole run's with `qits-release-run`'s. How many it answered.
 */
export async function answerShadowPairs(
  http: HttpTestingController,
  state: string = NO_MIRROR,
): Promise<number> {
  // The generated client writes the query into the URL.
  const calls = http.match((r) => r.url === PAIRS || r.url.startsWith(`${PAIRS}?`));
  for (const call of calls) {
    const whole = !call.request.urlWithParams.includes('repoId=');
    call.flush(
      await goldenMaster(state, 'listShadowPairs', whole ? 'qits-release-run' : 'qits-release'),
    );
  }
  return calls.length;
}

/** Answers the mirror request's read and the targets' read of `state`. */
export async function answerMirror(
  http: HttpTestingController,
  state: string = GREEN_MIRROR,
): Promise<void> {
  for (const call of http.match((r) => r.url.startsWith('/release/api/repositories/'))) {
    call.flush(await goldenMaster(state, 'getReleaseRequest', 'qits-release'));
  }
  for (const call of http.match((r) => r.url === '/system/api/targets')) {
    call.flush(await goldenMaster('a connected target with leases', 'listTargets', 'qits-system'));
  }
}

/** Answers every open read of the new release service with an error: the service is down. */
export function failShadow(http: HttpTestingController): number {
  const calls = http.match((r) => r.url.startsWith('/release/'));
  for (const call of calls) call.flush(null, { status: 503, statusText: 'Service Unavailable' });
  return calls.length;
}
