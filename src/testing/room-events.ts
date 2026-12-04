import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { filter, Subject } from 'rxjs';

/**
 * A stand-in for the app's one stream (`QITS_DOMAIN_EVENTS`) in a plain spec of the refinement
 * room (qits-3088): `emit` hands every subscriber of its name a `RefinementRoomChanged` with the
 * payload qits-projects publishes. A `qitsResource` waits a second (`REFRESH_DEBOUNCE_MS`) after a
 * burst before it reads again.
 */
export function fakeRoomEvents() {
  const events = new Subject<QitsDomainEvent>();
  return {
    provider: {
      provide: QITS_DOMAIN_EVENTS,
      useValue: {
        on: (names: readonly string[]) =>
          events.pipe(filter((event) => names.includes(event.name))),
      },
    },
    /** A `RefinementRoomChanged` of `kind` for the room `refinementId`. */
    emit(kind: string, refinementId: number, more: Record<string, unknown> = {}) {
      events.next({
        name: 'RefinementRoomChanged',
        payload: JSON.stringify({
          projectId: '00000000-0000-4000-8000-000000000002',
          workId: '00000000-0000-4000-8000-0000000000e1',
          qualifiedId: 'contract-00000001-1',
          refinementId,
          kind,
          changedAt: '2026-12-04T12:00:00Z',
          ...more,
        }),
      });
    },
  };
}

/** Past a burst's quiet second, so a resource's `refreshOn` has read again. */
export const pastDebounce = () => new Promise((resolve) => setTimeout(resolve, 1_100));
