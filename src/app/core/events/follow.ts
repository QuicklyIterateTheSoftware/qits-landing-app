/**
 * What a log follower needs besides its reads (qits-4008): a running step's log grows with no event
 * of its own, so the step log follows it by asking qits-release again as soon as each answer
 * arrives, with `wait` (`FOLLOW_WAIT_SECONDS`): the service holds an empty page until the step
 * writes lines, its container goes or the wait ends. That is a chain of awaited reads, not a timer,
 * and it runs only while a person watches it: while the step lives and the page is visible
 * (`whenVisible`).
 *
 * The one timer here is the breather: an empty answer that came back at once (a service without
 * `wait`, or one that refused to hold) is followed by a pause of `FOLLOW_BREATHER_MS`, so a
 * follower never asks in a tight loop. Timers live in `core/events/` alone (qits-1270).
 */

/** How long qits-release may hold an empty page of a live step's log (its `wait`, at most 20). */
export const FOLLOW_WAIT_SECONDS = 20;

/** The pause after an empty answer that came back sooner than {@link FOLLOW_QUICK_MS}. */
export const FOLLOW_BREATHER_MS = 2_000;

/** An empty answer sooner than this was not held: the follower pauses before it asks again. */
export const FOLLOW_QUICK_MS = 1_000;

/** Resolves after `ms`. */
export function breather(ms: number = FOLLOW_BREATHER_MS): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Resolves at once when `document` is visible, else on the `visibilitychange` that makes it
 * visible again, or when `stop` aborts.
 */
export function whenVisible(document: Document, stop: AbortSignal): Promise<void> {
  if (document.visibilityState !== 'hidden' || stop.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      document.removeEventListener('visibilitychange', seen);
      stop.removeEventListener('abort', done);
      resolve();
    };
    const seen = () => {
      if (document.visibilityState !== 'hidden') done();
    };
    document.addEventListener('visibilitychange', seen);
    stop.addEventListener('abort', done);
  });
}
