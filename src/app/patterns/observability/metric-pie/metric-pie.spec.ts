import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { pieView } from '$core/observability/metric-pie';
import type { TelemetryMetricPoint } from '$core/observability/observability.consumes';
import { MetricPie } from './metric-pie';

const SPEC = { levels: ['database', 'table'] };

const table = (database: string, name: string, value: number, application = '-') =>
  ({
    name: 'qits.db.table.size',
    value,
    attributes: { database, table: name, application },
  }) as TelemetryMetricPoint;

/** One big database and four small ones, which merge into "other". */
const TABLES = [
  table('qits_ci', 'runs', 6 * 2 ** 30, 'qits-ci'),
  table('qits_ci', 'steps', 2 * 2 ** 30, 'qits-ci'),
  ...['a', 'b', 'c', 'd'].map((db, i) => table(db, 't', (4 - i) * 2 ** 20)),
];

@Component({
  imports: [MetricPie],
  template: `
    <app-metric-pie
      name="qits.db.table.size"
      unit="By"
      [view]="view()"
      [repositories]="repositories"
      slug="qits"
      (drill)="drills.push($event)"
    />
  `,
})
class Host {
  readonly drill = signal<readonly string[]>([]);
  readonly view = signal(pieView(TABLES, SPEC, []));
  readonly repositories = new Map([['qits-ci', 'qits-ci-service']]);
  readonly drills: (readonly string[])[] = [];
  show(drill: readonly string[]) {
    this.view.set(pieView(TABLES, SPEC, drill));
  }
}

describe('MetricPie', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  function render() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, host: fixture.componentInstance, element };
  }

  /** Each legend row's name: its label and its sublabel. */
  const rows = (element: HTMLElement) =>
    [...element.querySelectorAll<HTMLElement>('[data-legend] [title]')].map((name) =>
      name.textContent?.replace(/\s+/g, ' ').trim(),
    );

  it('shows the first level, each slice in its unit with its share and application', () => {
    const { element } = render();
    expect(element.querySelector('[data-crumbs]')?.textContent?.trim()).toBe('all databases');
    expect(element.querySelector('[data-level]')?.textContent?.trim()).toBe(
      'by database · choose a slice to see it by table',
    );
    const legend = element.querySelector<HTMLElement>('[data-legend="qits_ci"]')!;
    expect(legend.querySelector('[data-value]')?.textContent?.trim()).toBe('8.00 GiB');
    expect(legend.querySelector('[data-percent]')?.textContent?.trim()).toBe('99.9%');
    const link = legend.querySelector('a[data-sublabel]');
    expect(link?.textContent?.trim()).toBe('qits-ci');
    expect(link?.getAttribute('href')).toBe('/projects/qits/components/qits-ci-service');
    expect(rows(element)).toEqual(['qits_ci · qits-ci', 'other (4)']);
  });

  it('emits the drill one deeper for a slice, and up for a step of the trail', () => {
    const { element, host, fixture } = render();
    element.querySelector<HTMLElement>('[data-legend="qits_ci"] button')!.click();
    expect(host.drills).toEqual([['qits_ci']]);
    host.show(['qits_ci']);
    fixture.detectChanges();
    const crumbs = [...element.querySelectorAll<HTMLElement>('[data-crumb]')];
    expect(crumbs.map((crumb) => crumb.textContent?.trim())).toEqual([
      'all databases',
      'qits_ci · qits-ci',
    ]);
    expect(crumbs[1].getAttribute('aria-current')).toBe('location');
    expect(element.querySelector('[data-level]')?.textContent?.trim()).toBe('by table');
    // The last level leads nowhere.
    expect(element.querySelector('[data-legend="runs"] button')).toBeNull();
    crumbs[0].click();
    expect(host.drills).toEqual([['qits_ci'], []]);
  });

  it('lists the slices merged into "other" as bars, which drill on, and closes the list', () => {
    const { element, host, fixture } = render();
    expect(element.querySelector('[data-other]')).toBeNull();
    const other = element.querySelector<HTMLElement>('[data-legend="…other…"] button')!;
    other.click();
    fixture.detectChanges();
    const bars = [...element.querySelectorAll<HTMLElement>('[data-other] [data-bar]')];
    expect(bars.map((bar) => bar.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'a 4.00 MiB <0.1%',
      'b 3.00 MiB <0.1%',
      'c 2.00 MiB <0.1%',
      'd 1.00 MiB <0.1%',
    ]);
    expect(bars.map((bar) => bar.querySelector<HTMLElement>('[data-fill]')?.style.width)).toEqual([
      '100%',
      '75%',
      '50%',
      '25%',
    ]);
    expect(bars[0].querySelector('[title]')?.getAttribute('title')).toBe('a: 4.00 MiB (<0.1%)');
    bars[1].querySelector<HTMLElement>('button')!.click();
    expect(host.drills).toEqual([['b']]);
    // Clicking "other" again closes it; so does Close.
    other.click();
    fixture.detectChanges();
    expect(element.querySelector('[data-other]')).toBeNull();
    other.click();
    fixture.detectChanges();
    [...element.querySelectorAll<HTMLElement>('[data-other] button')]
      .find((button) => button.textContent?.trim() === 'Close')!
      .click();
    fixture.detectChanges();
    expect(element.querySelector('[data-other]')).toBeNull();
  });

  it('closes the "other" list when the drill moves, and names a merged slice’s application', () => {
    const { element, host, fixture } = render();
    host.view.set(
      pieView(
        [
          table('x', 'big', 1000, 'app-x'),
          ...['s1', 's2'].map((name) => table('x', name, 1, 'app-x')),
        ],
        SPEC,
        ['x'],
      ),
    );
    fixture.detectChanges();
    element.querySelector<HTMLElement>('[data-legend="…other…"] button')!.click();
    fixture.detectChanges();
    const bar = element.querySelector<HTMLElement>('[data-other] [data-bar]')!;
    expect(bar.querySelector('[title]')?.getAttribute('title')).toBe('s1 · app-x: 1 B (<0.1%)');
    // The last level's merged slices lead nowhere either.
    expect(bar.querySelector('button')).toBeNull();
    host.show([]);
    fixture.detectChanges();
    expect(element.querySelector('[data-other]')).toBeNull();
  });
});
