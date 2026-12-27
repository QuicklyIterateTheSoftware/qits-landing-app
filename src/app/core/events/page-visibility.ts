import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { inject, Injectable, PLATFORM_ID } from '@angular/core';
import {
  EMPTY,
  filter,
  fromEvent,
  map,
  Observable,
  share,
  type MonoTypeOperatorFunction,
} from 'rxjs';

/**
 * Whether this tab is hidden, and when it is shown again (qits-5108): what an event-driven refresh
 * asks before it reads (`refresh-on.ts`, `visible-domain-events.ts`). A tab counts as hidden only
 * while `document.visibilityState` is `'hidden'`; every other state (`'visible'`, and jsdom's
 * `'prerender'`) counts as shown. On the server nothing is ever hidden and nothing is ever shown.
 */
@Injectable({ providedIn: 'root' })
export class PageVisibility {
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Whether the tab is hidden now. */
  hidden(): boolean {
    return this.browser && this.document.visibilityState === 'hidden';
  }

  /** Emits each time the tab is shown again after it was hidden (a `visibilitychange`). */
  readonly shown: Observable<void> = this.browser
    ? fromEvent(this.document, 'visibilitychange').pipe(
        filter(() => this.document.visibilityState !== 'hidden'),
        map(() => undefined),
        share(),
      )
    : EMPTY;

  /** Emits each time the tab is hidden (a `visibilitychange`). */
  readonly hid: Observable<void> = this.browser
    ? fromEvent(this.document, 'visibilitychange').pipe(
        filter(() => this.document.visibilityState === 'hidden'),
        map(() => undefined),
        share(),
      )
    : EMPTY;
}

/**
 * Holds what arrives while the tab is hidden, and hands it on, all at once, when the tab is shown
 * again (qits-5108): a hidden tab reads nothing again, and reads once on its return when something
 * asked it to meanwhile. What arrives while the tab is shown passes at once.
 *
 * The values are lists (a refresh's burst of events): everything held while hidden is handed on as
 * one list, so the subscriber reads again once, however many bursts it missed. `keep` bounds how
 * many of the held entries are kept, the newest; absent, every one is kept.
 */
export function heldWhileHidden<T>(
  page: PageVisibility,
  keep?: number,
): MonoTypeOperatorFunction<readonly T[]> {
  return (source) =>
    new Observable<readonly T[]>((subscriber) => {
      let owed: T[] = [];
      let owing = false;
      const shown = page.shown.subscribe(() => {
        if (!owing || page.hidden()) return;
        const held = owed;
        owed = [];
        owing = false;
        subscriber.next(held);
      });
      const inner = source.subscribe({
        next: (values) => {
          if (!page.hidden()) {
            subscriber.next(values);
            return;
          }
          owing = true;
          owed.push(...values);
          if (keep !== undefined && owed.length > keep) owed = owed.slice(owed.length - keep);
        },
        error: (error: unknown) => subscriber.error(error),
        complete: () => subscriber.complete(),
      });
      return () => {
        shown.unsubscribe();
        inner.unsubscribe();
      };
    });
}
