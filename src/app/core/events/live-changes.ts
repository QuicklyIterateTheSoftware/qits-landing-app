import { assertInInjectionContext, effect, inject, untracked, type Signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, filter, switchMap, throttleTime } from 'rxjs';
import { owedReload, type Reloadable } from '$core/resources/owed-reload';
import type { LiveMode } from './live-stream';
import type { Followed, LiveChanges } from './live-subjects';
import { heldWhileHidden, PageVisibility } from './page-visibility';

/** At most this often a read is made again for what a project's stream names. */
export const LIVE_READ_EVERY_MS = 2_000;

/** The part of a `qitsOperation` that reads. */
export interface ReadOperation<P, D> {
  readonly fetch: (params: P) => Promise<{ readonly data?: D }>;
}

/**
 * `operation`, whose reads wait until the stream is settled: what the stream tells from then on is
 * newer than the answer, and what changed before it is in it.
 */
export function readSettled<P, D, O extends ReadOperation<P, D>>(
  operation: O & ReadOperation<P, D>,
  followed: () => Followed<unknown> | undefined,
): O {
  return {
    ...operation,
    fetch: async (params: P) => {
      await untracked(followed)?.settled();
      return operation.fetch(params);
    },
  };
}

/**
 * Reads `resource` again while a stream names something `when` counts, at most every
 * {@link LIVE_READ_EVERY_MS} and not in a hidden tab; and once each time the stream is ready again
 * or was lost, for what was missed. Its reads wait for the stream ({@link readSettled}).
 */
export function followChanged<T>(
  followed: Signal<Followed<LiveChanges<T>> | undefined>,
  resource: Reloadable,
  when?: (changed: readonly T[]) => boolean,
): void {
  assertInInjectionContext(followChanged);
  followChanges(followed, owedReload(resource), when);
}

/** {@link followChanged} for a page that reads again by a function of its own. */
export function followChanges<T>(
  followed: Signal<Followed<LiveChanges<T>> | undefined>,
  again: () => void,
  when: (changed: readonly T[]) => boolean = () => true,
): void {
  assertInInjectionContext(followChanges);
  const page = inject(PageVisibility);
  toObservable(followed)
    .pipe(
      switchMap((subject) => subject?.live.changed ?? EMPTY),
      filter((changed) => untracked(() => when(changed))),
      throttleTime(LIVE_READ_EVERY_MS, undefined, { leading: true, trailing: true }),
      heldWhileHidden<T>(page),
      takeUntilDestroyed(),
    )
    .subscribe(() => again());
  onMissedOrMoved(followed, (live) => live.readies(), again);
}

/**
 * Runs `again` when `count` moved, or the stream was lost. Not for the first `ready`: the reads
 * waited for it ({@link readSettled}).
 */
export function onMissedOrMoved<T>(
  followed: Signal<Followed<T> | undefined>,
  count: (live: T) => number,
  again: () => void,
): void {
  let before:
    { readonly subject: unknown; readonly mode: LiveMode; readonly moved: number } | undefined;
  effect(() => {
    const subject = followed();
    const mode = subject?.mode() ?? 'away';
    const moved = subject ? count(subject.live) : 0;
    const same = before?.subject === subject ? before : undefined;
    before = { subject, mode, moved };
    if (!same || same.mode === 'connecting') return;
    if (moved !== same.moved || (same.mode === 'live' && mode === 'away')) untracked(again);
  });
}
