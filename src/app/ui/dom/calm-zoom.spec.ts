import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CALM_STEP, CalmZoom } from './calm-zoom';

@Component({ imports: [CalmZoom], template: `<div uiCalmZoom><p>canvas</p></div>` })
class Host {}

describe('CalmZoom', () => {
  /** The deltas that reach what lies in the canvas, for one wheel event on it. */
  async function reaches(init: WheelEventInit): Promise<number[]> {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const inner = (fixture.nativeElement as HTMLElement).querySelector('p')!;
    const seen: number[] = [];
    inner.addEventListener('wheel', (event) => seen.push(event.deltaY));
    inner.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init }));
    return seen;
  }

  it('caps the step of a mouse wheel with Ctrl, either way', async () => {
    expect(await reaches({ ctrlKey: true, deltaY: 100 })).toEqual([CALM_STEP]);
    expect(await reaches({ ctrlKey: true, deltaY: -240 })).toEqual([-CALM_STEP]);
    expect(await reaches({ ctrlKey: true, deltaY: 3, deltaMode: 1 })).toEqual([CALM_STEP]);
  });

  it('leaves a pinch and the wheel alone as they are', async () => {
    expect(await reaches({ ctrlKey: true, deltaY: 4 })).toEqual([4]);
    expect(await reaches({ deltaY: 100 })).toEqual([100]);
  });
});
