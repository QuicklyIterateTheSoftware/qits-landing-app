import { assertInInjectionContext, DestroyRef, inject } from '@angular/core';
import type { Subscription } from 'rxjs';
import type { QitsDomainEvent } from '@qits/angular';
import { refreshOn } from './refresh-on';

/**
 * How long the githost may lag behind qits-projects' repository rows (qits-3384): until the
 * cutover (qits-3388) qits-projects writes them and the githost follows within a minute.
 */
export const GITHOST_FOLLOW_LAG_MS = 60_000;

/** What reads a list again: a `qitsResource`. */
export interface Rereadable {
  reload(): unknown;
}

/** The events a list reads again after, as its `qitsResource`'s `refreshOn` names them. */
export interface FollowedEvents {
  readonly names: readonly string[];
  readonly when?: (event: QitsDomainEvent) => boolean;
  readonly debounceMs?: number;
}

/**
 * Staleness (qits-1270) for a list of repository rows read from the githost (qits-3387): the
 * resource's own `refreshOn` reads it again right after the domain event, and this reads it once
 * more {@link GITHOST_FOLLOW_LAG_MS} later, when the githost has followed the change. One delayed
 * read per burst, never a loop: a new burst while one waits moves the wait. Nothing waits once
 * `destroy` is destroyed, and nothing happens on the server (`refreshOn` does nothing there).
 *
 * Call it in an injection context (a field beside the resource) with the same events as the
 * resource's `refreshOn`. Goes away with the lag at qits-3388.
 */
export function rereadAfterFollowLag(
  resource: Rereadable,
  events: FollowedEvents,
  lagMs = GITHOST_FOLLOW_LAG_MS,
): Subscription {
  assertInInjectionContext(rereadAfterFollowLag);
  const destroy = inject(DestroyRef);
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (waiting !== undefined) clearTimeout(waiting);
    waiting = undefined;
  };
  const when = events.when;
  const subscription = refreshOn(
    {
      names: events.names,
      when: when ? (event) => when({ name: event.name ?? '', payload: event.payload }) : undefined,
      debounceMs: events.debounceMs,
      refresh: () => {
        stop();
        waiting = setTimeout(() => {
          waiting = undefined;
          resource.reload();
        }, lagMs);
      },
    },
    destroy,
  );
  destroy.onDestroy(stop);
  return subscription;
}
