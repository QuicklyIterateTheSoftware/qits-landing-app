import { assertInInjectionContext, effect, inject, untracked, type Signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, filter, switchMap, throttleTime } from 'rxjs';
import { heldWhileHidden, PageVisibility } from '$core/events/page-visibility';
import { owedReload, type Reloadable } from '$core/resources/owed-reload';
import type { LiveMode } from '$core/events/live-stream';
import type { Followed, ProjectLive, RequestLive } from './release-live';

/** At most this often a read is made again for what a project's stream names. */
export const LIVE_READ_EVERY_MS = 2_000;

/** The part of a `qitsOperation` that reads. */
interface ReadOperation<P, D> {
  readonly fetch: (params: P) => Promise<{ readonly data?: D }>;
}

/**
 * `operation`, answered from the request's live stream while there is one (qits-5566): its first
 * read waits for the stream's `ready`, and no read goes to the door beside the stream. `answer`
 * makes the door's answer of the stream's rows. While the stream is away the door is read, as
 * before.
 */
export function answeredLive<P, D, O extends ReadOperation<P, D>>(
  operation: O & ReadOperation<P, D>,
  followed: () => Followed<RequestLive> | undefined,
  answer: (live: RequestLive) => NoInfer<D> | undefined,
): O {
  return {
    ...operation,
    fetch: async (params: P) => {
      const subject = untracked(followed);
      await subject?.settled();
      const data = untracked(() => (subject?.mode() === 'live' ? answer(subject.live) : undefined));
      return data === undefined ? operation.fetch(params) : { data };
    },
  };
}

/**
 * Keeps a read of {@link answeredLive} current: again when the stream holds another row than the
 * one shown, and once from the door when the stream was lost, for what was missed since.
 */
export function followRows(
  followed: Signal<Followed<RequestLive> | undefined>,
  resource: Reloadable,
  held: (live: RequestLive) => unknown,
  shown: () => unknown,
): void {
  assertInInjectionContext(followRows);
  const reload = owedReload(resource);
  let before: { readonly subject: unknown; readonly live: boolean } | undefined;
  effect(() => {
    const subject = followed();
    const live = subject?.mode() === 'live';
    const row = live ? held(subject.live) : undefined;
    const lost = !live && before?.subject === subject && before?.live === true;
    before = { subject, live };
    untracked(() => {
      if (lost || (live && row !== shown())) reload();
    });
  });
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

/** What a step's own page shows of it, as far as the stream's row can be held against it. */
interface ShownStep {
  readonly state?: string | null;
  readonly attempt?: number | null;
  readonly startedAt?: string | null;
}

/**
 * Reads the step run `id` again (its own door, which has more than the stream's row) when its row
 * changed, when its request's did while the step has not started, which moves its place in the
 * queue, and once when the stream was lost. The page knows the request only from its first read, so
 * the first row is held against what that read showed.
 */
export function followStep(
  followed: Signal<Followed<RequestLive> | undefined>,
  resource: Reloadable,
  id: () => string,
  shown: () => ShownStep | undefined,
): void {
  assertInInjectionContext(followStep);
  const reload = owedReload(resource);
  let before:
    | {
        readonly subject: unknown;
        readonly id: string;
        readonly live: boolean;
        readonly step: unknown;
        readonly request: unknown;
      }
    | undefined;
  effect(() => {
    const subject = followed();
    const live = subject?.mode() === 'live';
    const step = live ? subject.live.steps().get(id()) : undefined;
    const request = live ? subject.live.request() : undefined;
    const same = before?.subject === subject && before?.id === id() ? before : undefined;
    before = { subject, id: id(), live, step, request };
    untracked(() => {
      const on = shown();
      if (!live) {
        if (same?.live) reload();
      } else if (!same?.live) {
        const isShown =
          !!on &&
          !!step &&
          on.state === step.state &&
          (on.attempt ?? step.attempt) === step.attempt &&
          (on.startedAt ?? null) === step.startedAt;
        if (step && !isShown) reload();
      } else if (step !== same.step || (request !== same.request && !step?.startedAt)) {
        reload();
      }
    });
  });
}

/** Reads `resource` again after a step of the request ended, and once when the stream was lost. */
export function followStepEnds(
  followed: Signal<Followed<RequestLive> | undefined>,
  resource: Reloadable,
): void {
  assertInInjectionContext(followStepEnds);
  onMissedOrMoved(followed, (live) => live.stepsEnded(), owedReload(resource));
}

/**
 * Reads `resource` again while a project's stream names a request `when` counts, at most every
 * {@link LIVE_READ_EVERY_MS} and not in a hidden tab; and once each time the stream is ready again
 * or was lost, for what was missed.
 */
export function followChanged(
  followed: Signal<Followed<ProjectLive> | undefined>,
  resource: Reloadable,
  when: (ids: readonly string[]) => boolean = () => true,
): void {
  assertInInjectionContext(followChanged);
  const reload = owedReload(resource);
  const page = inject(PageVisibility);
  toObservable(followed)
    .pipe(
      switchMap((subject) => subject?.live.changed ?? EMPTY),
      filter((ids) => untracked(() => when(ids))),
      throttleTime(LIVE_READ_EVERY_MS, undefined, { leading: true, trailing: true }),
      heldWhileHidden<string>(page),
      takeUntilDestroyed(),
    )
    .subscribe(() => reload());
  onMissedOrMoved(followed, (live) => live.readies(), reload);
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
