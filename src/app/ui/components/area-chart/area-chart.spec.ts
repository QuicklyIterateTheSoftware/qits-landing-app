import { TestBed } from '@angular/core/testing';
import { AreaChart, areaGeometry, type AreaPoint } from './area-chart';

const T0 = Date.parse('2026-01-01T12:00:00Z');
const at = (seconds: number, ...values: number[]): AreaPoint => ({
  x: T0 + 1000 * seconds,
  values,
});
const GAP: AreaPoint = { x: T0, values: null };

describe('areaGeometry', () => {
  it('stacks the series up to what there is', () => {
    const { areas, top, times } = areaGeometry([at(0, 2, 4), at(10, 4, 4)], 8);
    expect(top).toBe(8);
    expect(areas).toEqual([['0,75 100,50 100,100 0,100'], ['0,25 100,0 100,50 0,75']]);
    expect(times).toEqual(['12:00:00', '12:00:05', '12:00:10']);
  });

  it('ends the areas at a gap, and leaves out a lone point', () => {
    const { areas, stops } = areaGeometry(
      [at(0, 1), at(4, 1), GAP, at(6, 1), GAP, at(8, 1), at(10, 1)],
      null,
    );
    expect(areas[0]).toHaveLength(2);
    expect(stops).toHaveLength(5);
  });

  it('grows the axis past a maximum that was passed, and holds nothing', () => {
    expect(areaGeometry([at(0, 9), at(1, 3)], 8).top).toBe(9);
    expect(areaGeometry([], null)).toEqual({ areas: [], stops: [], top: 1, times: [] });
  });
});

describe('AreaChart', () => {
  function render() {
    const fixture = TestBed.createComponent(AreaChart);
    fixture.componentRef.setInput('label', 'CPU');
    fixture.componentRef.setInput('series', [
      { name: 'this request', tone: 'own', value: 'on average 3' },
      { name: 'rest of the node', tone: 'rest', value: 'on average 4' },
    ]);
    fixture.componentRef.setInput('points', [at(0, 2, 4), at(10, 4, 3)]);
    fixture.componentRef.setInput('max', 8);
    fixture.componentRef.setInput('free', 'free');
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const plot = element.querySelector<HTMLElement>('[data-plot]')!;
    const legend = () =>
      [...element.querySelectorAll('[data-legend]')].map((row) =>
        row.textContent?.replace(/\s+/g, ' ').trim(),
      );
    return { fixture, element, plot, legend };
  }

  it('names each area with its value, and an instant’s values under the pointer', () => {
    const { fixture, element, plot, legend } = render();
    expect(legend()).toEqual(['on average 3 this request', 'on average 4 rest of the node']);
    plot.getBoundingClientRect = () => ({ left: 100, width: 200 }) as DOMRect;
    plot.dispatchEvent(new MouseEvent('pointermove', { clientX: 120 }));
    fixture.detectChanges();
    expect(legend()).toEqual(['2 this request', '4 rest of the node', '2 free']);
    expect(element.querySelector('[data-at]')?.textContent).toBe('12:00:00');
    plot.dispatchEvent(new MouseEvent('pointerleave'));
    fixture.detectChanges();
    expect(element.querySelector('[data-crosshair]')).toBeNull();
  });

  it('moves with the arrow keys and says the values', () => {
    const { fixture, plot } = render();
    const press = (key: string) => {
      plot.dispatchEvent(new KeyboardEvent('keydown', { key }));
      fixture.detectChanges();
      return plot.getAttribute('aria-valuetext');
    };
    expect(press('ArrowLeft')).toBe('12:00:00, 2 this request, 4 rest of the node, 2 free');
    expect(press('ArrowLeft')).toContain('12:00:00');
    expect(press('End')).toBe('12:00:10, 4 this request, 3 rest of the node, 1 free');
    expect(press('a')).toContain('12:00:10');
  });
});
