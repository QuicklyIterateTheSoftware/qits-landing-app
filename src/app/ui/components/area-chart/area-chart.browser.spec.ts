import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { AreaChart, type AreaPoint, type AreaSeries } from './area-chart';

const T0 = Date.parse('2026-01-01T12:00:00Z');
const OWN = [0.4, 2, 6, 7, 5, 0, 8, 9, 3, 1];
const REST = [3, 4, 12, 17, 15, 0, 9, 4, 4, 5];

/** Screenshots of the area chart: against what there is, with a gap, and one area alone. */
@Component({
  imports: [AreaChart],
  host: { class: 'flex w-[40rem] flex-col gap-6 bg-surface p-4' },
  template: `
    <ui-area-chart label="CPU" [series]="both" [points]="stacked" [max]="24" free="free" />
    <ui-area-chart label="Memory" [series]="[both[0]]" [points]="alone" />
  `,
})
class Variants {
  readonly both: AreaSeries[] = [
    { name: 'this request', tone: 'own', value: '4.6 cores' },
    { name: 'rest of the node', tone: 'rest', value: '8.1 cores' },
  ];
  readonly stacked: AreaPoint[] = OWN.map((own, i) => ({
    x: T0 + 30_000 * i,
    values: i === 5 ? null : [own, REST[i]],
  }));
  readonly alone: AreaPoint[] = OWN.map((own, i) => ({ x: T0 + 30_000 * i, values: [own] }));
}

describe('AreaChart (screenshots)', () => {
  it('draws the variants', async () => {
    const fixture = TestBed.createComponent(Variants);
    fixture.detectChanges();
    await expect
      .element(page.elementLocator(fixture.nativeElement))
      .toMatchScreenshot('variants', { kind: 'DATA' });
  });
});
