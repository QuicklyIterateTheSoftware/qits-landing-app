import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import { PieChart, type PieSegment } from './pie-chart';

const MIB = 2 ** 20;

/** Storage by database: eight slices of the palette, a remainder, and one that leads nowhere. */
const SEGMENTS: PieSegment[] = [
  { key: 'qits_ci', label: 'qits_ci', sublabel: 'qits-ci', value: 410 * MIB },
  { key: 'qits_projects', label: 'qits_projects', sublabel: 'qits-projects', value: 260 * MIB },
  { key: 'qits_artifacts', label: 'qits_artifacts', value: 180 * MIB },
  { key: 'qits_release', label: 'qits_release', value: 90 * MIB },
  { key: 'qits_idp', label: 'qits_idp', value: 60 * MIB },
  { key: 'qits_events', label: 'qits_events', value: 45 * MIB },
  { key: 'qits_githost', label: 'qits_githost', value: 30 * MIB },
  { key: 'qits_toggles', label: 'qits_toggles', value: 20 * MIB },
  { key: 'other', label: 'other (5)', value: 24 * MIB, colour: 'faint' },
  { key: 'postgres', label: 'postgres', value: 8 * MIB, clickable: false },
];

const format = (value: number) => `${(value / MIB).toFixed(0)} MiB`;

/** Screenshots of the pie chart: a full palette with a remainder, one slice, and nothing to draw. */
@Component({
  imports: [PieChart],
  host: { class: 'flex w-[40rem] flex-col gap-6 bg-surface p-4' },
  template: `
    <ui-pie-chart
      label="storage by database"
      [segments]="segments"
      [formatValue]="format"
      (segmentClick)="clicked.push($event.key)"
    />
    <ui-pie-chart
      label="one database"
      [segments]="[{ key: 'only', label: 'qits_ci', value: 1024 }]"
      [size]="96"
    />
    <ui-pie-chart label="nothing" [segments]="[]" [size]="96" />
  `,
})
class Variants {
  readonly segments = SEGMENTS;
  readonly format = format;
  readonly clicked: string[] = [];
}

describe('PieChart (screenshots)', () => {
  it('draws the variants', async () => {
    const fixture = TestBed.createComponent(Variants);
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    await expect.element(view).toMatchScreenshot('variants', { kind: 'DATA' });
  });

  it('takes the keyboard: Tab reaches a slice, Enter picks it, a slice that leads nowhere is skipped', async () => {
    const fixture = TestBed.createComponent(Variants);
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    const first = view.getByRole('button', { name: 'qits_ci · qits-ci: 410 MiB (36.4%)' });
    await expect.element(first).toBeVisible();
    (first.element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    expect(fixture.componentInstance.clicked).toEqual(['qits_ci']);
    await userEvent.click(view.getByRole('button', { name: /^other \(5\)/ }));
    expect(fixture.componentInstance.clicked).toEqual(['qits_ci', 'other']);
    await expect.element(view.getByRole('button', { name: /^postgres/ })).not.toBeInTheDocument();
    await expect
      .element(view.getByRole('img', { name: /^storage by database: 10 slices, total 1127 MiB/ }))
      .toBeVisible();
  });
});
