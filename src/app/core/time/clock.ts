import { isPlatformBrowser } from '@angular/common';
import {
  assertInInjectionContext,
  DestroyRef,
  effect,
  inject,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';

/** How often a running step's elapsed time moves on: once a second. */
export const CLOCK_MS = 1_000;

/**
 * The time now, in ms, moving on once a second while `active()` holds and the page is in the
 * browser (qits-3953: a running step's elapsed time and the queue's "in 4m"). It only moves the
 * clock the page draws with: it reads nothing again, so it is no poll (qits-1270); platform state
 * still changes only through `DomainEvents`. Stops when its injector is destroyed. Call in an
 * injection context.
 */
export function ticking(active: () => boolean): Signal<number> {
  assertInInjectionContext(ticking);
  const now = signal(Date.now());
  if (!isPlatformBrowser(inject(PLATFORM_ID))) return now.asReadonly();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const schedule = () => {
    timer = setTimeout(() => {
      now.set(Date.now());
      schedule();
    }, CLOCK_MS);
  };
  effect(() => {
    if (active()) {
      now.set(Date.now());
      if (timer === null) schedule();
    } else {
      stop();
    }
  });
  inject(DestroyRef).onDestroy(stop);
  return now.asReadonly();
}
