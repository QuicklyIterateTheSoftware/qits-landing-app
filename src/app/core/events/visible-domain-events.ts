import { inject, Injectable } from '@angular/core';
import { from, map, mergeMap, type Observable } from 'rxjs';
import { DomainEvents, type DomainEvent } from './domain-events';
import { heldWhileHidden, PageVisibility } from './page-visibility';

/**
 * How many events one subscription holds while the tab is hidden, the newest: enough for a
 * resource's `when` to find the one that concerns it, bounded so a tab hidden for hours does not
 * keep every event it missed.
 */
export const HELD_WHILE_HIDDEN = 500;

/**
 * The app's domain events as a `qitsResource`'s `refreshOn` reads them (`QITS_DOMAIN_EVENTS`,
 * `app.config.ts`; qits-5108): `DomainEvents.on`, held while the tab is hidden and handed on when
 * it is shown again (`heldWhileHidden`), so a resource that follows events reads nothing again in
 * a hidden tab, and reads once on its return when one of them concerned it (the library filters
 * by `when` and debounces the burst into one read). The same rule `refreshOn` (`refresh-on.ts`)
 * keeps for the app's own subscribers, which hold their matched events instead, with no bound.
 */
@Injectable({ providedIn: 'root' })
export class VisibleDomainEvents {
  private readonly events = inject(DomainEvents);
  private readonly page = inject(PageVisibility);

  /** Every event of one of `names`, held while the tab is hidden. */
  on(names: readonly string[]): Observable<DomainEvent> {
    return this.events.on(names).pipe(
      map((event): readonly DomainEvent[] => [event]),
      heldWhileHidden<DomainEvent>(this.page, HELD_WHILE_HIDDEN),
      mergeMap((events) => from(events)),
    );
  }
}
