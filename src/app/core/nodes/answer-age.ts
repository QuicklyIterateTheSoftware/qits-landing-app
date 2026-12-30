import { computed, effect, linkedSignal, signal, type Signal } from '@angular/core';
import type { NodeResourcesEntry } from './nodes.consumes';

/** A moment, by both of the browser's clocks. */
interface Moment {
  readonly wall: number;
  readonly steady: number;
}

const moment = (): Moment => ({ wall: Date.now(), steady: performance.now() });

/**
 * The seconds from `from` to `to`, by the clock that counted more: one may stand still while the
 * machine sleeps, the other may be set back. A value too old for a moment is right again after the
 * next read; one that looks current for too long is not.
 */
const secondsBetween = (from: Moment, to: Moment): number =>
  Math.max(0, to.wall - from.wall, to.steady - from.steady) / 1000;

/** The last answer, and when it came. */
interface Answer {
  readonly nodes: readonly NodeResourcesEntry[];
  readonly at: Moment;
}

/** The last answer of a read of the nodes' values, and how long ago it came. */
export interface AnswerAge {
  /** Kept when a read again fails, whatever its status; undefined before the first answer. */
  readonly nodes: Signal<readonly NodeResourcesEntry[] | undefined>;
  /** The seconds from that answer to the last {@link count}, for `resourcesView`. */
  readonly passed: Signal<number>;
  /** Counts the age to now: at each attempt to read again, also one that fails or gets no answer. */
  count(): void;
}

/**
 * Follows the answers of `read` (undefined while there is none), so that values do not stay current
 * when no newer ones come (qits-5331, qits-5959). Called in an injection context.
 */
export function answerAge(read: () => readonly NodeResourcesEntry[] | undefined): AnswerAge {
  const last = linkedSignal<readonly NodeResourcesEntry[] | undefined, Answer | null>({
    source: read,
    computation: (nodes, previous) => {
      const kept = previous?.value ?? null;
      return nodes === undefined || nodes === kept?.nodes ? kept : { nodes, at: moment() };
    },
  });
  // An answer is stamped when it comes, not when a value of it is first shown.
  effect(() => void last());
  const counted = signal(moment());
  return {
    nodes: computed(() => last()?.nodes),
    passed: computed(() => {
      const answer = last();
      return answer ? secondsBetween(answer.at, counted()) : 0;
    }),
    count: () => counted.set(moment()),
  };
}
