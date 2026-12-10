import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { LineChart, type ChartPoint } from './line-chart';

const T0 = Date.parse('2026-01-01T00:00:00Z');

/** A value every 30 s, going from OK through WARN into CRIT and back, with a gap of no data. */
const RULE: ChartPoint[] = [0.2, 0.3, null, 0.6, 0.8, 1.2, 1.4, 0.9, 0.4].map((y, i) => ({
  x: T0 + 30_000 * i,
  y,
  tone: y === null ? 'neutral' : y > 1 ? 'failed' : y > 0.5 ? 'waiting' : 'ok',
}));

/** A gauge with no thresholds, and one with nothing to draw. */
const GAUGE: ChartPoint[] = [3, 3, 4, 2, 5].map((y, i) => ({ x: T0 + 10_000 * i, y }));

/** Screenshots of the line chart: thresholds and states, a plain series, and nothing to draw. */
@Component({
  imports: [LineChart],
  host: { class: 'flex w-[40rem] flex-col gap-6 bg-surface p-4' },
  template: `
    <ui-line-chart
      label="p95 latency"
      [points]="rule"
      [thresholds]="[
        { value: 0.5, label: 'WARN', tone: 'waiting' },
        { value: 1, label: 'CRIT', tone: 'failed' },
      ]"
    />
    <ui-line-chart label="connections" [points]="gauge" [height]="100" />
    <ui-line-chart label="nothing" [points]="[{ x: 0, y: null }]" [height]="60" />
  `,
})
class Variants {
  readonly rule = RULE;
  readonly gauge = GAUGE;
}

describe('LineChart (screenshots)', () => {
  it('draws the variants', async () => {
    const fixture = TestBed.createComponent(Variants);
    fixture.detectChanges();
    await expect
      .element(page.elementLocator(fixture.nativeElement))
      .toMatchScreenshot('variants', { kind: 'DATA' });
  });
});
