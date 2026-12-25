/**
 * A clock a browser spec moves on itself (ticket qits-5204), for what the app does after a time: a
 * poll, a debounce, the event stream's reopening. Waiting for such a time costs it in every run,
 * and on a busy machine a fixed wait may still end too early.
 *
 * Call it before the page opens, so the page's timers are on it. `setTimeout` and `setInterval` keep
 * running by themselves, and the function it returns moves them on by `ms` at once, running what is
 * due, in order; `Date` moves with them, which RxJS's `debounceTime` goes by. Animation frames are
 * the browser's own, so the page draws as ever. The real clock is back when the test ends.
 */
import { onTestFinished, vi } from 'vitest';

export function movableClock(): (ms: number) => Promise<void> {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    shouldAdvanceTime: true,
    advanceTimeDelta: 5,
  });
  onTestFinished(() => void vi.useRealTimers());
  return async (ms) => {
    await vi.advanceTimersByTimeAsync(ms);
  };
}
