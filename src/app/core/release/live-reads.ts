import { assertInInjectionContext, effect, untracked, type Signal } from '@angular/core';
import { onMissedOrMoved, type ReadOperation } from '$core/events/live-changes';
import type { Followed } from '$core/events/live-subjects';
import { owedReload, type Reloadable } from '$core/resources/owed-reload';
import type { RequestLive } from './release-live';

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
