import { Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { pieView } from '$core/observability/metric-pie';
import type { TelemetryMetricPoint } from '$core/observability/observability.consumes';
import { MetricPie } from './metric-pie';

const MIB = 2 ** 20;
const SPEC = { levels: ['database', 'table'] };

const table = (database: string, name: string, mib: number, application: string) =>
  ({
    name: 'qits.db.table.size',
    unit: 'By',
    value: mib * MIB,
    attributes: { database, table: name, application },
  }) as TelemetryMetricPoint;

/**
 * Table sizes as qits-database-service reports them (qits-4268): three large databases, six small
 * ones that merge into "other", and `postgres`, which no application owns.
 */
const TABLES: TelemetryMetricPoint[] = [
  table('qits_ci', 'ci_run_log', 220, 'qits-ci'),
  table('qits_ci', 'ci_run', 120, 'qits-ci'),
  table('qits_ci', 'ci_step', 60, 'qits-ci'),
  table('qits_ci', 'flyway_schema_history', 1, 'qits-ci'),
  table('qits_projects', 'work_item', 180, 'qits-projects'),
  table('qits_projects', 'comment', 70, 'qits-projects'),
  table('qits_artifacts', 'pg_largeobject', 300, 'qits-artifacts'),
  ...['idp', 'events', 'toggles', 'release', 'githost', 'stt'].map((app, i) =>
    table(`qits_${app}`, 'records', 4 + i, `qits-${app}`),
  ),
  table('postgres', 'pg_largeobject', 2, '-'),
];

/**
 * The drill-down pie in a card's width, its drill held as the page holds it in `?drill=`: the
 * pattern emits a drill, the host shows it.
 */
@Component({
  imports: [MetricPie],
  host: { class: 'block w-[30rem] rounded-md border border-line bg-surface px-3 py-2' },
  template: `
    <app-metric-pie
      name="qits.db.table.size"
      unit="By"
      [view]="view()"
      [repositories]="repositories"
      slug="qits"
      (drill)="drill.set($event)"
    />
  `,
})
class Card {
  readonly drill = signal<readonly string[]>([]);
  readonly view = computed(() => pieView(TABLES, SPEC, this.drill()));
  readonly repositories = new Map([['qits-ci', 'qits-ci-service']]);
}

describe('MetricPie (screenshots)', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'projects/:slug/components/:repo', children: [] }])],
    }),
  );

  it('drills from a database down to its tables and back up', async () => {
    const fixture = TestBed.createComponent(Card);
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    await expect.element(view.getByText('by database', { exact: false })).toBeVisible();
    await expect.element(view).toMatchScreenshot('level-1', { kind: 'DATA' });

    // A click on the ring's slice drills, as Enter on its legend button does.
    await userEvent.click(view.getByRole('button', { name: /^qits_ci · qits-ci/ }));
    await expect.element(view.getByText('by table')).toBeVisible();
    expect(fixture.componentInstance.drill()).toEqual(['qits_ci']);
    await expect
      .element(view.getByRole('navigation', { name: 'qits.db.table.size levels' }))
      .toMatchTextContent(/all databases\s*›\s*qits_ci · qits-ci/);
    // The last level leads nowhere.
    await expect.element(view.getByRole('button', { name: /^ci_run_log/ })).not.toBeInTheDocument();
    await expect.element(view).toMatchScreenshot('level-2', { kind: 'DATA' });

    await userEvent.click(view.getByRole('button', { name: 'all databases' }));
    await expect.element(view.getByText('by database', { exact: false })).toBeVisible();
    expect(fixture.componentInstance.drill()).toEqual([]);
  });

  it('drills by a click on the ring itself', async () => {
    const fixture = TestBed.createComponent(Card);
    fixture.detectChanges();
    const slice = (fixture.nativeElement as HTMLElement).querySelector(
      'path[data-slice="qits_projects"]',
    )!;
    await userEvent.click(page.elementLocator(slice));
    expect(fixture.componentInstance.drill()).toEqual(['qits_projects']);
  });

  it('open-metric-application repository: a slice’s application opens its repository', async () => {
    const fixture = TestBed.createComponent(Card);
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    await userEvent.click(view.getByRole('link', { name: 'qits-ci' }));
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/projects/qits/components/qits-ci-service');
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-metric-application:repository',
    ]);
  });

  it('lists the slices merged into "other" as bars', async () => {
    const fixture = TestBed.createComponent(Card);
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    await userEvent.click(view.getByRole('button', { name: /^other \(7\)/ }));
    const other = view.getByRole('region', { name: 'Other database slices' });
    await expect.element(other).toBeVisible();
    await expect.element(other).toMatchTextContent(/qits_stt · qits-stt\s*9.00 MiB/);
    await expect.element(view).toMatchScreenshot('other', { kind: 'DATA' });
  });
});
