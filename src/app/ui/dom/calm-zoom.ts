import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

/** The most one wheel event may zoom a canvas, as a pinch's pixels: about 18 percent. */
export const CALM_STEP = 12;

/**
 * Keeps Ctrl and the wheel from jumping on a canvas (`ngx-vflow`) in this element. A browser reports
 * a trackpad's pinch as a wheel event with Ctrl, so the library zooms ten times as far for those: right
 * for a pinch's few pixels, but a mouse wheel's notch is about 100 and would zoom fourfold. A step
 * beyond `CALM_STEP` is handed on as one of that size; a pinch's own small steps pass as they are.
 */
@Directive({ selector: '[uiCalmZoom]' })
export class CalmZoom {
  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyed = inject(DestroyRef);
    const calm = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      if (event.deltaMode === WheelEvent.DOM_DELTA_PIXEL && Math.abs(event.deltaY) <= CALM_STEP) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.deltaY) return;
      event.target?.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: event.view,
          clientX: event.clientX,
          clientY: event.clientY,
          ctrlKey: true,
          deltaY: Math.sign(event.deltaY) * CALM_STEP,
        }),
      );
    };
    afterNextRender(() => {
      host.addEventListener('wheel', calm, { capture: true, passive: false });
      destroyed.onDestroy(() => host.removeEventListener('wheel', calm, { capture: true }));
    });
  }
}
