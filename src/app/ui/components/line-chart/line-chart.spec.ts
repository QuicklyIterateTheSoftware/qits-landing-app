import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { chartGeometry, LineChart, plainValue, utcTime, type ChartPoint } from './line-chart';

const T0 = Date.parse('2026-01-01T00:00:00Z');

describe('chartGeometry', () => {
  it('spans the values and the thresholds, top high, bottom low', () => {
    const points: ChartPoint[] = [
      { x: T0, y: 0.2 },
      { x: T0 + 30_000, y: 0.4 },
      { x: T0 + 60_000, y: 0.3 },
    ];
    const geometry = chartGeometry(points, [{ value: 1, label: 'CRIT', tone: 'failed' }]);
    expect(geometry.yMax).toBe('1');
    expect(geometry.yMin).toBe('0.2');
    expect(geometry.lines).toEqual(['0,100 50,75 100,87.5']);
    expect(geometry.thresholds).toEqual([
      { value: 1, label: 'CRIT', tone: 'failed', top: 0, text: 'CRIT 1' },
    ]);
    expect(geometry.times).toEqual(['00:00:00', '00:00:30', '00:01:00']);
    expect(geometry.byOrder).toBe(false);
    expect(geometry.summary).toBe(
      '3 points from 00:00:00 to 00:01:00, between 0.2 and 1, CRIT at 1',
    );
  });

  it('breaks the line at a point with no value, and marks only the points with one', () => {
    const geometry = chartGeometry([
      { x: T0, y: 1 },
      { x: T0 + 1000, y: null },
      { x: T0 + 2000, y: 3, tone: 'failed', label: 'CRIT' },
      { x: T0 + 3000, y: 2 },
    ]);
    expect(geometry.lines).toEqual(['0,100', '66.667,0 100,50']);
    expect(geometry.points.map((point) => point.tone)).toEqual(['neutral', 'failed', 'neutral']);
    expect(geometry.points[1].title).toBe('00:00:02 · 3 · CRIT');
  });

  it('spaces points by their order when their times do not spread', () => {
    const geometry = chartGeometry([
      { x: T0, y: 1 },
      { x: T0, y: 2 },
      { x: T0, y: 3 },
    ]);
    expect(geometry.byOrder).toBe(true);
    expect(geometry.points.map((point) => point.left)).toEqual([0, 50, 100]);
    expect(geometry.times).toEqual(['00:00:00']);
  });

  it('opens a flat span so a constant sits in the middle, and centres a single point', () => {
    const flat = chartGeometry([{ x: T0, y: 5 }]);
    expect(flat.points).toEqual([{ left: 50, top: 50, tone: 'neutral', title: '00:00:00 · 5' }]);
    expect(flat.yMax).toBe('5.5');
    expect(flat.yMin).toBe('4.5');
    expect(chartGeometry([{ x: T0, y: 0 }]).yMax).toBe('1');
  });

  it('says there is nothing to draw', () => {
    const none = chartGeometry([{ x: T0, y: null }]);
    expect(none.points).toEqual([]);
    expect(none.lines).toEqual([]);
    expect(none.summary).toBe('no points with a value');
  });

  it('writes values and times plainly by default', () => {
    expect(plainValue(1.2749999999999995)).toBe('1.275');
    expect(plainValue(Number.NaN)).toBe('—');
    expect(utcTime(T0 + 61_000)).toBe('00:01:01');
    expect(utcTime(Number.NaN)).toBe('');
  });
});

@Component({
  imports: [LineChart],
  template: `<ui-line-chart
    label="p95 latency"
    [points]="points"
    [thresholds]="[{ value: 1, label: 'CRIT', tone: 'failed' }]"
  />`,
})
class Host {
  points: ChartPoint[] = [
    { x: T0, y: 0.5 },
    { x: T0 + 60_000, y: 1.5, tone: 'failed', label: 'CRIT' },
  ];
}

describe('LineChart', () => {
  it('draws the line, the markers, the threshold and the axes, named for a reader', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('figure')?.getAttribute('aria-label')).toBe(
      'p95 latency: 2 points from 00:00:00 to 00:01:00, between 0.5 and 1.5, CRIT at 1',
    );
    expect(element.querySelectorAll('[data-line]')).toHaveLength(1);
    const markers = [...element.querySelectorAll('[data-point]')];
    expect(markers.map((marker) => marker.getAttribute('class'))).toEqual([
      'stroke-accent',
      'stroke-danger',
    ]);
    expect(element.querySelector('[data-threshold]')?.getAttribute('y1')).toBe('50');
    expect(element.querySelector('[data-threshold-label]')?.textContent?.trim()).toBe('CRIT 1');
    expect(element.querySelector('[data-y-max]')?.textContent).toBe('1.5');
    expect(element.querySelector('[data-y-min]')?.textContent).toBe('0.5');
    expect(element.querySelector('[data-x-axis]')?.textContent).toContain('00:01:00');
    expect(element.querySelector('[data-empty]')).toBeNull();
  });
});
