import {
  computed,
  DestroyRef,
  Directive,
  ElementRef,
  inject,
  input,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

/** How far outside the visible part an element counts as near it. */
const MARGIN = '800px 0px';

/**
 * Whether an element is in or near the visible part of the page, so that a long list draws only the
 * rows of that part: the list gives each part of itself the height its rows will have, and draws
 * them while `near()`. The browser says when that changes, whichever box scrolls; without an
 * IntersectionObserver every element is near. `uiNearViewport` true keeps an element near.
 */
@Directive({ selector: '[uiNearViewport]', exportAs: 'uiNearViewport' })
export class NearViewport {
  readonly uiNearViewport = input(false);

  private readonly seen = signal(false);
  readonly near = computed(() => this.uiNearViewport() || this.seen());

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    if (typeof IntersectionObserver === 'undefined') {
      this.seen.set(true);
      return;
    }
    // `scrollMargin` is the margin of a box that scrolls inside the page; a browser without it
    // draws the rows once they are visible.
    const observer = new IntersectionObserver(
      (entries) => this.seen.set(entries[entries.length - 1].isIntersecting),
      { rootMargin: MARGIN, scrollMargin: MARGIN },
    );
    observer.observe(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }
}
