import { computed, effect, untracked } from '@angular/core';
import type { Rereadable } from './reread-after-follow-lag';

/**
 * How long after a stream tells of something that a read lacks it is read again (nodes-153): the service
 * of the read hears of it a moment later than the stream. After the last one it stays as it is.
 */
export const REREAD_FOR_STREAM_MS = [2_000, 10_000, 60_000] as const;

/**
 * Staleness (qits-1270) for a read that a live stream of another service completes: it is read again when
 * `missing` names something that the stream tells and the read lacks, at most
 * {@link REREAD_FOR_STREAM_MS} times for the same; and once when `told` ends, as what was read is
 * from before the stream then. No poll: a stream that tells nothing new reads nothing. Call it in an
 * injection context.
 */
export function rereadForStream(
  read: Rereadable,
  told: () => boolean,
  missing: () => string,
): void {
  let streaming = false;
  effect(() => {
    const now = told();
    if (streaming && !now) untracked(() => read.reload());
    streaming = now;
  });
  // The word alone: a stream's next row comes before the next read is due, and must not start the wait again.
  const lacks = computed(() => (told() ? missing() : ''));
  let asked = '';
  let tries = 0;
  effect((onCleanup) => {
    const what = lacks();
    if (!what) return;
    if (what !== asked) tries = 0;
    asked = what;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const next = () => {
      const wait = REREAD_FOR_STREAM_MS[tries];
      if (wait === undefined) return;
      waiting = setTimeout(() => {
        tries++;
        read.reload();
        next();
      }, wait);
    };
    next();
    onCleanup(() => clearTimeout(waiting));
  });
}
