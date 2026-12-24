import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { client as deploymentsClient } from '../../../../../api/deployments/client.gen';
import { client as githostClient } from '../../../../../api/githost/client.gen';
import { client as observabilityClient } from '../../../../../api/observability/client.gen';
import { provideHeyApiClient } from '../../../../../api/observability/client/client.gen';
import type {
  TelemetryMetricPoint,
  TelemetryMetrics,
  TelemetryMetricSeriesList,
} from '$core/observability/observability.consumes';
import { SelectedProject } from '$core/projects/selected-project';
import {
  deploymentsGoldenMasters,
  githostGoldenMasters,
  isRecorded,
  observabilityGoldenMasters,
} from '../../../../../../testing/golden-masters';
import { ObservabilityMetricsPage } from './observability-metrics.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const ONE_SERVICE = 'telemetry from one platform service';
const SOURCES = '/observability/api/telemetry/sources';
const METRICS = '/observability/api/telemetry/metrics';
const SERIES = '/observability/api/telemetry/metrics/series';
const HISTORY = 'metric history from one platform service';

/**
 * The recorded history: `http.server.request.duration`, a cumulative HISTOGRAM, its `/health`
 * series one point and its `/invoices` series three (counts 6, 13, 21, ten seconds apart).
 */
const recordedHistory = (): TelemetryMetricSeriesList =>
  observabilityGoldenMasters.body<TelemetryMetricSeriesList>(HISTORY, 'listTelemetryMetricSeries');

/** The recorded answer: `http.server.requests` (3, no attributes) and `jvm.memory.used{pool=heap}`. */
const recorded = (): TelemetryMetrics =>
  observabilityGoldenMasters.body<TelemetryMetrics>(ONE_SERVICE, 'listTelemetryMetrics');

/** The open project, as `SelectedProject` gives it. */
const PROJECT = { id: 'p-1', slug: 'qits' };

/** The recorded `jvm.memory.used` series. */
const memory = (): TelemetryMetricPoint =>
  recorded().metrics!.find((metric) => metric.name === 'jvm.memory.used')!;

/**
 * The Metrics page (qits-2340) on answers no recording holds, so a screenshot cannot show them, each
 * derived from qits-observability's recorded series ("telemetry from one platform service"): a name
 * with several series (`jvm.memory.used` over four pools, one of them zero), which is drawn as bars
 * rather than as a figure; a source with no series; and a name filter nothing matches.
 */
describe('ObservabilityMetricsPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: SelectedProject, useValue: { slug: signal('qits'), project: signal(PROJECT) } },
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(observabilityClient),
        provideHeyApiClient(deploymentsClient),
        provideHeyApiClient(githostClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Runs the page's effects and lets the client build its requests. */
  async function ticked() {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await settle();
    }
  }

  /** The page at `?source=_service/qits-example` (and `query`), its metrics `answer`. */
  async function shown(answer: TelemetryMetrics, query = '') {
    await TestBed.inject(Router).navigateByUrl(`/?source=_service%2Fqits-example${query}`);
    const fixture = TestBed.createComponent(ObservabilityMetricsPage);
    fixture.detectChanges();
    await ticked();
    http.expectOne(SOURCES).flush(null, { status: 404, statusText: 'Not Found' });
    const reads = http.match((request) => request.url.split('?')[0] === METRICS);
    expect(reads).toHaveLength(1);
    expect(reads[0].request.urlWithParams).not.toContain('name=');
    reads[0].flush(answer);
    await ticked();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const cards = [
      ...element.querySelectorAll<HTMLElement>('section[aria-label="Metrics"] ol > li'),
    ];
    return { fixture, element, cards };
  }

  /** `jvm.memory.used` over four pools, one of them zero, in export order (not key order). */
  const pools = (): TelemetryMetrics => ({
    metrics: [
      recorded().metrics![0],
      { ...memory(), value: 5e7, attributes: { pool: 'survivor' } },
      { ...memory(), value: 2e8, attributes: { pool: 'old' } },
      { ...memory(), value: 0, attributes: { pool: 'eden' } },
      memory(),
    ],
  });

  it('draws a name with several series as one bar per series, sorted, against the largest', async () => {
    const { cards, element } = await shown(pools());
    expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual([
      'http.server.requests',
      'jvm.memory.used',
    ]);
    const [requests, used] = cards;
    expect(requests.querySelector('[data-bars]')).toBeNull();
    expect(requests.querySelector('[data-figure]')?.textContent?.trim()).toBe('3');

    expect(used.querySelector('[data-figure]')).toBeNull();
    const bars = [...used.querySelectorAll<HTMLElement>('[data-bar]')];
    // Each bar: its attributes, then its value.
    const text = (bar: HTMLElement) =>
      [...bar.children]
        .map((child) => child.textContent?.trim())
        .filter(Boolean)
        .join(' ');
    expect(bars.map(text)).toEqual([
      'pool=eden 0 B',
      'pool=heap 143 MiB',
      'pool=old 191 MiB',
      'pool=survivor 47.7 MiB',
    ]);
    expect(bars.map((bar) => bar.querySelector<HTMLElement>('[data-fill]')?.style.width)).toEqual([
      '0%',
      '75%',
      '100%',
      '25%',
    ]);
    expect(used.textContent).toContain('unit By (bytes)');
    expect(element.querySelector('[data-as-of]')?.textContent).toContain(
      '5 series of 2 metrics · latest values as of 2026-01-01 00:00:01.000 UTC',
    );
  });

  it('says the source holds no metric series when the answer is empty', async () => {
    const { element, cards } = await shown({ metrics: [] });
    expect(cards).toHaveLength(0);
    expect(element.querySelector('[data-no-series]')?.classList).toContain('block');
    expect(element.querySelector('[data-no-match]')?.classList).toContain('hidden');
  });

  it('narrows the cards by ?name= in any case, in the browser, and says when none matches', async () => {
    const narrowed = await shown(pools(), '&name=MEMORY');
    expect(narrowed.cards.map((card) => card.getAttribute('aria-label'))).toEqual([
      'jvm.memory.used',
    ]);
    narrowed.fixture.destroy();

    const { element, cards } = await shown(pools(), '&name=nothing');
    expect(cards).toHaveLength(0);
    expect(element.querySelector('[data-no-series]')?.classList).toContain('hidden');
    expect(element.querySelector('[data-no-match]')?.classList).toContain('block');
    expect(element.querySelector('[data-no-match]')?.textContent).toContain(
      'No metric name contains “nothing”.',
    );
  });
  /**
   * The page at `?history=` of the recorded name, its metrics and its history answered; History's
   * series derived from the recorded ones where a case needs another type (qits-3215).
   */
  async function withHistory(series: TelemetryMetricSeriesList) {
    const name = 'http.server.request.duration';
    await TestBed.inject(Router).navigateByUrl(
      `/?source=_service%2Fqits-example&history=${encodeURIComponent(name)}`,
    );
    const fixture = TestBed.createComponent(ObservabilityMetricsPage);
    fixture.detectChanges();
    await ticked();
    http.expectOne(SOURCES).flush(null, { status: 404, statusText: 'Not Found' });
    http.expectOne((request) => request.url.split('?')[0] === METRICS).flush(recorded());
    const reads = http.match((request) => request.url.split('?')[0] === SERIES);
    expect(reads).toHaveLength(1);
    const sent = new URL(reads[0].request.urlWithParams, 'http://x').searchParams;
    expect([...sent.entries()]).toEqual([
      ['source', '_service/qits-example'],
      ['name', name],
    ]);
    reads[0].flush(series);
    await ticked();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    return [...element.querySelectorAll<HTMLElement>('[data-history-series]')];
  }

  it.skipIf(!isRecorded(HISTORY, 'listTelemetryMetricSeries', observabilityGoldenMasters))(
    'graphs a histogram’s mean with its count, and a cumulative counter as its rate',
    async () => {
      const [health, invoices] = recordedHistory().series ?? [];
      const rows = await withHistory({
        series: [
          invoices,
          // A counter derived from the recorded `/health` series: its three points' counts as a
          // running total, so the graph is its rate.
          {
            ...health,
            type: 'COUNTER',
            temporality: 'CUMULATIVE',
            unit: '{request}',
            points: (invoices.points ?? []).map((point) => ({ ...point, value: point.count ?? 0 })),
          },
        ],
      });
      expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
        'http.route=/health',
        'http.route=/invoices',
      ]);
      const [counter, histogram] = rows;
      expect(counter.querySelector('[data-mode]')?.textContent).toBe(
        'rate per second between points ({request}/s)',
      );
      expect(counter.querySelector('[data-count]')).toBeNull();
      // Three totals give two rates.
      expect(counter.querySelectorAll('[data-point]')).toHaveLength(2);
      expect(histogram.querySelector('[data-mode]')?.textContent).toBe('mean per point (s)');
      expect(histogram.querySelector('[data-temporality]')?.textContent?.trim()).toBe('CUMULATIVE');
      expect(histogram.querySelector('[data-count]')?.textContent).toBe('count 21');
      expect(histogram.querySelectorAll('[data-point]')).toHaveLength(3);
    },
  );

  it.skipIf(!isRecorded(HISTORY, 'listTelemetryMetricSeries', observabilityGoldenMasters))(
    'says a cumulative counter of one point has no rate yet',
    async () => {
      const [health] = recordedHistory().series ?? [];
      const [row] = await withHistory({
        series: [{ ...health, type: 'COUNTER', temporality: 'CUMULATIVE' }],
      });
      expect(row.querySelector('[data-empty]')?.textContent).toBe(
        'A rate needs two points; the buffer holds one.',
      );
    },
  );

  it.skipIf(!isRecorded(HISTORY, 'listTelemetryMetricSeries', observabilityGoldenMasters))(
    'says the buffer holds no points of a metric with no series',
    async () => {
      const rows = await withHistory({ ...recordedHistory(), series: [] });
      expect(rows).toHaveLength(0);
      const element = document.querySelector('[data-no-history]');
      expect(element?.classList).toContain('block');
    },
  );

  /** A table-size series (qits-4269), derived from the recorded `jvm.memory.used` one. */
  const tableSize = (
    database: string,
    table: string,
    value: number,
    extra: Record<string, string> = {},
    name = 'qits.db.table.size',
  ): TelemetryMetricPoint =>
    ({
      ...memory(),
      name,
      value,
      attributes: { database, table, ...extra },
      metadata: { 'qits.chart': 'pie', 'qits.chart.levels': 'database,table' },
    }) as TelemetryMetricPoint;

  /** Two databases of tables, without an application. */
  const tables = (): TelemetryMetrics => ({
    metrics: [
      recorded().metrics![0],
      tableSize('qits_ci', 'runs', 3 * 2 ** 20),
      tableSize('qits_ci', 'steps', 2 ** 20),
      tableSize('qits_projects', 'work', 4 * 2 ** 20),
    ],
  });

  const router = () => TestBed.inject(Router);
  const legend = (card: HTMLElement) =>
    [...card.querySelectorAll<HTMLElement>('[data-legend] [title]')].map((name) =>
      name.textContent?.replace(/\s+/g, ' ').trim(),
    );

  it('draws a metric that declares a pie as one, by its first level, and drills into a slice', async () => {
    const { cards, fixture } = await shown(tables());
    const pie = cards.find((card) => card.getAttribute('aria-label') === 'qits.db.table.size')!;
    expect(pie.querySelector('[data-bars]')).toBeNull();
    expect(pie.querySelector('[data-figure]')).toBeNull();
    // Equal sizes go by name.
    expect(legend(pie)).toEqual(['qits_ci', 'qits_projects']);
    expect(pie.querySelector('[data-legend="qits_ci"] [data-value]')?.textContent?.trim()).toBe(
      '4.00 MiB',
    );
    expect(pie.querySelector('[data-legend="qits_ci"] [data-percent]')?.textContent?.trim()).toBe(
      '50%',
    );
    // A metric without a declaration stays as it was.
    expect(cards[0].querySelector('[data-figure]')?.textContent?.trim()).toBe('3');

    pie.querySelector<HTMLElement>('[data-legend="qits_ci"] button')!.click();
    await fixture.whenStable();
    expect(router().url).toContain('drill=qits_ci');
    expect(router().url).toContain('pie=qits.db.table.size');
    fixture.detectChanges();
    expect(legend(pie)).toEqual(['runs', 'steps']);
    expect(
      [...pie.querySelectorAll('[data-crumb]')].map((crumb) => crumb.textContent?.trim()),
    ).toEqual(['all databases', 'qits_ci']);

    pie.querySelector<HTMLElement>('button[data-crumb]')!.click();
    await fixture.whenStable();
    expect(router().url).not.toContain('drill=');
    expect(router().url).not.toContain('pie=');
  });

  it('opens at the drill the URL holds, which belongs to the only pie card without ?pie=', async () => {
    const { cards } = await shown(tables(), '&drill=qits_projects');
    const pie = cards.find((card) => card.getAttribute('aria-label') === 'qits.db.table.size')!;
    expect(legend(pie)).toEqual(['work']);
    expect(pie.querySelector('[data-level]')?.textContent?.trim()).toBe('by table');
  });

  it('applies the drill only to the pie card ?pie= names', async () => {
    const answer: TelemetryMetrics = {
      metrics: [
        ...tables().metrics!,
        tableSize('qits_ci', 'runs', 5, {}, 'qits.db.index.size'),
        tableSize('qits_projects', 'work', 5, {}, 'qits.db.index.size'),
      ],
    };
    const { cards } = await shown(answer, '&drill=qits_ci&pie=qits.db.table.size');
    const named = (name: string) => cards.find((card) => card.getAttribute('aria-label') === name)!;
    expect(legend(named('qits.db.table.size'))).toEqual(['runs', 'steps']);
    expect(legend(named('qits.db.index.size'))).toEqual(['qits_ci', 'qits_projects']);
  });

  it('links a slice’s application to the project’s repository that builds it', async () => {
    const applications = deploymentsGoldenMasters.body<{
      applications: { name: string }[];
    }>('an application running in an environment', 'listApplications');
    const recordedRepositories = githostGoldenMasters.body<{
      entries: { repository: { id: string; name: string } }[];
    }>(
      'a project with a wrapper repository, asked for by its slug',
      'listProjectRepositoryRecords',
    );
    const [repository] = recordedRepositories.entries.map((entry) => entry.repository);
    const [application] = applications.applications;

    await TestBed.inject(Router).navigateByUrl('/?source=_service%2Fqits-example');
    const fixture = TestBed.createComponent(ObservabilityMetricsPage);
    fixture.detectChanges();
    await ticked();
    http.expectOne(SOURCES).flush(null, { status: 404, statusText: 'Not Found' });
    http
      .expectOne((request) => request.url.split('?')[0] === METRICS)
      .flush({
        metrics: [
          tableSize('qits_ci', 'runs', 3, { application: application.name }),
          tableSize('postgres', 'pg_largeobject', 1, { application: '-' }),
        ],
      });
    await ticked();
    http
      .expectOne((request) => request.url.endsWith('/applications'))
      .flush({
        ...applications,
        applications: [
          { ...application, repositoryName: repository.name, projectSlug: PROJECT.slug },
        ],
      });
    http
      .expectOne((request) => request.url.endsWith(`/projects/${PROJECT.slug}/repositories`))
      .flush(recordedRepositories);
    await ticked();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const link = element.querySelector<HTMLAnchorElement>(
      '[data-legend="qits_ci"] a[data-sublabel]',
    );
    expect(link?.textContent?.trim()).toBe(application.name);
    expect(link?.getAttribute('href')).toBe(`/projects/qits/components/${repository.name}`);
    expect(element.querySelector('[data-legend="postgres"] [data-sublabel]')).toBeNull();

    // Refresh reads the links again with the metrics.
    [...element.querySelectorAll<HTMLElement>('button')]
      .find((button) => button.textContent?.trim() === 'Refresh')!
      .click();
    await ticked();
    expect(http.match((request) => request.url.endsWith('/applications'))).toHaveLength(1);
    expect(
      http.match((request) => request.url.endsWith(`/projects/${PROJECT.slug}/repositories`)),
    ).toHaveLength(1);
    http
      .match(() => true)
      .forEach((request) => request.flush(null, { status: 404, statusText: 'x' }));
  });

  it('reads no application or repository when no pie names an application', async () => {
    await shown(tables());
    expect(http.match((request) => request.url.endsWith('/applications'))).toHaveLength(0);
  });
});
