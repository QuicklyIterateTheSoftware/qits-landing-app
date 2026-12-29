import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import {
  formatMetricValue,
  historyLabel,
  historyMode,
  historyModeText,
  historyPoints,
  latestCount,
  metricCards,
  newestEpochNanos,
  seriesCount,
  sortedHistory,
  type MetricCard,
} from '$core/observability/metric-series';
import { applicationRepositories } from '$core/observability/application-repositories';
import {
  APPLICATION_ATTRIBUTE,
  drillParam,
  parseDrill,
  pieSpec,
  pieView,
  type PieView,
} from '$core/observability/metric-pie';
import type {
  TelemetryMetricHistory,
  TelemetryMetrics,
  TelemetryMetricSeriesList,
  TelemetrySources,
} from '$core/observability/observability.consumes';
import {
  TELEMETRY_METRIC_SERIES,
  TELEMETRY_METRICS,
  TELEMETRY_SOURCES,
} from '$core/observability/observability.operations';
import { lineTime, refused } from '$core/observability/telemetry';
import { DEPLOYED_APPLICATIONS } from '$core/deployments/deployments.operations';
import { SelectedProject } from '$core/projects/selected-project';
import { PROJECT_REPOSITORY_NAMES } from '$core/repositories/repository-records.operations';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { MetricPie } from '$patterns/observability/metric-pie/metric-pie';
import { TelemetrySourcePicker } from '$patterns/observability/source-picker/source-picker';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { LineChart } from '$ui/components/line-chart/line-chart';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/**
 * What the page reads of the URL's query (`?source=&name=`, the old frontend's names; `history`,
 * the metric name whose history is open, qits-3215; `drill`, the values chosen on a pie, and
 * `pie`, the metric they were chosen on, qits-4269).
 */
interface MetricsQuery {
  readonly source: string | undefined;
  readonly name: string | undefined;
  readonly history: string | undefined;
  readonly drill: string | undefined;
  readonly pie: string | undefined;
}

/**
 * The Observability section's Metrics page, at `/projects/<slug>/observability/metrics`
 * (qits-2340, the retired qits-observability-frontend's `metrics`): the latest value of each metric
 * series one source of qits-observability's telemetry buffer holds.
 *
 * On top, the source picker (`app-telemetry-source-picker`, shared with the Logs and Errors pages);
 * the chosen source's key is `?source=`. Below, its series (`TELEMETRY_METRICS`,
 * `listTelemetryMetrics`, by `source` alone), read only once a source is chosen: the latest point
 * of each series. It gathers no points across reads.
 *
 * One card per metric name, sorted by name (`metric-series.ts`, ported from the old
 * `metric-series.ts`): the name, its type (GAUGE, COUNTER, UP_DOWN_COUNTER, HISTOGRAM,
 * EXPONENTIAL_HISTOGRAM; qits-3215), its unit with a gloss, its description and when its newest
 * point was stamped. A
 * name with two or more series is a bar per series, sorted by the series key (`name|k=v|k=v`),
 * labelled by its attributes and its value, its length the value over the card's largest; the
 * series are never summed (`jvm.thread.count`'s attribute sets overlap). A name with one series is
 * its value as one large figure. Values are drawn for their unit (`By` in binary units, integers
 * as integers, six significant digits, exponential under 1e-4). `?name=` narrows the cards to the
 * names holding it, in any case, in the browser: the door's own `name` is an exact, case-sensitive
 * match and is never sent.
 *
 * History (qits-3215, `show-metric-history`): a card's History puts its name in `?history=`, which
 * reads `TELEMETRY_METRIC_SERIES` (`listTelemetryMetricSeries`, by `source` and `name`, the points
 * the buffer keeps of each series of that name, oldest first) and draws one line chart per series
 * (`ui-line-chart`), sorted by series key, each titled by its attributes with its type, temporality
 * and what is drawn (`historyPoints`): a cumulative counter as its rate per second between points,
 * a delta counter per point, a histogram as its mean per point (with its latest count), a gauge or
 * up-down counter as its value. Close clears it.
 *
 * Pie (qits-4269): a metric whose sender declares `qits.chart=pie` with `qits.chart.levels` (the
 * metadata qits-observability passes through, `metric-metadata.ts`) is drawn as a drill-down pie
 * instead (`app-metric-pie`, `metric-pie.ts`): its series summed per value of the first level's
 * attribute; a slice drills to the next level for that value, the last level leads nowhere; small
 * slices merge into "other", which lists them as bars. The drill is in the URL, `?drill=<v1>[,<v2>]`
 * with `?pie=<metric name>` naming the card it belongs to (absent, it belongs to the only pie card,
 * so a hand-written `?drill=` works), and survives a reload. Where a pie's series carry an
 * `application`, the page reads qits-deployments' applications (`DEPLOYED_APPLICATIONS`) and the
 * project's repositories (`PROJECT_REPOSITORY_NAMES`) to link each application to the repository
 * that builds it (`link-metric-application`); without one it reads neither.
 *
 * The reads run in the browser only (the server has no session), through `qitsResource`. A refusal
 * (403: only `qits:admin`, `qits:admin-agent`, `qits:desk-admin` and `qits:agent` may read
 * telemetry) is said as such; any other failure offers Retry. Empty states, in order: no source
 * chosen, no series in this source, no name matching the filter. Marks (qits-2141): the picker is
 * the sources read; the card list is the metrics read, each card and each bar a series by its
 * `name`.
 *
 * Staleness (qits-1270): none, no domain event; Refresh re-reads (the links' reads too).
 */
@Component({
  selector: 'app-observability-metrics-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    LineChart,
    LoadFailure,
    MetricPie,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsField,
    Spinner,
    TelemetrySourcePicker,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Metrics" [actions]="actions">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          The latest value of each metric series a source reported. A metric’s History graphs the
          recent points the buffer keeps of each of its series.
        </p>
        <p
          class="m-0 mb-4 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
          role="alert"
          [class.hidden]="!refusal()"
        >
          Reading telemetry needs qits:admin, qits:admin-agent, qits:desk-admin or qits:agent.
        </p>
        <app-telemetry-source-picker
          [sources]="sources"
          [state]="sourcesState()"
          [selected]="query().source"
          [refused]="refusal()"
        />
        <p
          class="m-0 mt-6 px-3 py-8 text-center text-sm text-fg-muted"
          [class.hidden]="query().source || refusal() || !hasServices()"
          [qitsEntityList]="sources"
          [fieldOf]="sourcesValue()"
          [qitsField]="{ derived: ['sources'] }"
          data-no-source
        >
          Choose a source above to see its metrics.
        </p>

        <section class="mt-6" aria-label="Metrics" [class.hidden]="!query().source || refusal()">
          <div class="mb-3 flex flex-wrap items-end gap-3 text-sm">
            <label class="flex flex-col gap-1 text-xs text-fg-muted">
              Name contains
              <input
                class="h-8 w-64 max-w-full rounded-md border border-line-strong bg-surface px-2 text-sm text-fg"
                type="search"
                [value]="query().name ?? ''"
                (change)="setQuery({ name: value($event) || null })"
              />
            </label>
          </div>
          <ui-load-failure
            message="This source’s metrics could not be read."
            [class.hidden]="metricsState() !== 'error' || refusal()"
            (retry)="metrics.reload()"
          />
          <ui-spinner
            [state]="metricsState()"
            class="min-h-32"
            [class.hidden]="metricsState() === 'error'"
          >
            <p
              class="m-0 mb-2 text-xs text-fg-muted"
              [class.hidden]="cards().length === 0"
              [qitsEntityList]="metrics"
              [fieldOf]="metricsValue()"
              [qitsField]="{ derived: ['metrics'] }"
              data-as-of
            >
              {{ summary() }}
            </p>
            <section
              class="mb-4 flex flex-col gap-3 rounded-md border border-line bg-surface px-3 py-2"
              aria-label="History"
              [class.hidden]="!query().history"
              data-history
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="m-0 min-w-0 font-mono text-sm font-semibold break-all text-fg">
                  {{ query().history }} history
                </h3>
                <button
                  type="button"
                  class="cursor-pointer rounded border-0 bg-surface-muted px-2 py-0.5 text-xs font-semibold text-fg-soft hover:bg-surface-active"
                  (click)="setQuery({ history: null })"
                >
                  Close
                </button>
              </div>
              <ui-load-failure
                message="This metric’s history could not be read."
                [class.hidden]="historyState() !== 'error'"
                (retry)="history.reload()"
              />
              <ui-spinner
                [state]="historyState()"
                class="min-h-16"
                [class.hidden]="historyState() === 'error'"
              >
                <ol class="m-0 flex list-none flex-col gap-4 p-0" [qitsEntityList]="history">
                  @for (series of historySeries(); track $index) {
                    <li
                      class="flex flex-col gap-1 text-sm"
                      [qitsEntity]="series"
                      entityKey="name"
                      [attr.aria-label]="seriesLabel(series)"
                      data-history-series
                    >
                      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <span
                          class="min-w-0 font-mono text-xs break-all text-fg-soft"
                          [fieldOf]="series"
                          [qitsField]="marks.label"
                          >{{ seriesLabel(series) }}</span
                        >
                        <ui-chip
                          [label]="series.type || 'UNSPECIFIED'"
                          [fieldOf]="series"
                          [qitsField]="{ derived: ['type'] }"
                        />
                        @if (series.temporality) {
                          <ui-chip
                            [label]="series.temporality"
                            [fieldOf]="series"
                            [qitsField]="{ derived: ['temporality'] }"
                            data-temporality
                          />
                        }
                        <span
                          class="text-xs text-fg-muted"
                          [fieldOf]="series"
                          [qitsField]="marks.mode"
                          data-mode
                          >{{ modeText(series) }}</span
                        >
                        @if (countOf(series) !== undefined) {
                          <span
                            class="text-xs text-fg-muted"
                            [fieldOf]="series"
                            [qitsField]="marks.count"
                            data-count
                            >count {{ countOf(series) }}</span
                          >
                        }
                      </div>
                      <ui-line-chart
                        [label]="(query().history ?? '') + ' ' + seriesLabel(series)"
                        [points]="chartOf(series)"
                        [formatValue]="valueFormat(series)"
                        [height]="120"
                        [empty]="emptyChart(series)"
                        [fieldOf]="series"
                        [qitsField]="marks.points"
                      />
                    </li>
                  }
                </ol>
                <p
                  class="m-0 text-sm text-fg-muted"
                  [class]="
                    historyState() === 'loaded' && historySeries().length === 0 ? 'block' : 'hidden'
                  "
                  [qitsEntityList]="history"
                  [fieldOf]="historyValue()"
                  [qitsField]="{ derived: ['series'] }"
                  data-no-history
                >
                  The buffer holds no points of this metric.
                </p>
              </ui-spinner>
            </section>
            <ol
              class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(20rem,1fr))] gap-3 p-0"
              [class.hidden]="cards().length === 0"
              [qitsEntityList]="metrics"
            >
              @for (card of cards(); track card.name) {
                <li
                  class="flex flex-col rounded-md border border-line bg-surface px-3 py-2 text-sm"
                  [qitsEntity]="card.series[0].point"
                  entityKey="name"
                  [attr.aria-label]="card.name"
                >
                  <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <h3
                      class="m-0 min-w-0 font-mono text-sm font-semibold break-all text-fg"
                      [fieldOf]="card.series[0].point"
                      qitsField="name"
                    >
                      {{ card.name }}
                    </h3>
                    <ui-chip
                      [label]="card.type || 'UNSPECIFIED'"
                      tone="neutral"
                      [fieldOf]="card.series[0].point"
                      [qitsField]="{ derived: ['type'] }"
                    />
                    <button
                      type="button"
                      class="ml-auto cursor-pointer border-0 bg-transparent p-0 text-xs text-accent hover:underline"
                      [attr.aria-pressed]="query().history === card.name"
                      [attr.aria-label]="'History of ' + card.name"
                      (click)="setQuery({ history: card.name })"
                      data-history-open
                    >
                      History
                    </button>
                  </div>
                  <p
                    class="m-0 mt-0.5 text-xs text-fg-muted"
                    [fieldOf]="card.series[0].point"
                    [qitsField]="{ derived: ['unit', 'epochNanos'] }"
                  >
                    {{ meta(card) }}
                  </p>
                  <p
                    class="m-0 mt-1 text-fg-soft"
                    [class.hidden]="!card.description"
                    [fieldOf]="card.series[0].point"
                    [qitsField]="{ derived: ['description'] }"
                  >
                    {{ card.description }}
                  </p>
                  @if (pieViews().get(card.name); as view) {
                    <app-metric-pie
                      class="mt-2"
                      [name]="card.name"
                      [unit]="card.unit"
                      [view]="view"
                      [repositories]="links()"
                      [slug]="slug()"
                      [fieldOf]="card.series[0].point"
                      [qitsField]="marks.pie"
                      (drill)="drillTo(card.name, $event)"
                      data-pie
                    />
                  } @else if (card.chart) {
                    <ul
                      class="m-0 mt-2 flex list-none flex-col gap-1.5 p-0"
                      [attr.aria-label]="card.name + ' series'"
                      data-bars
                    >
                      @for (series of card.series; track series.key) {
                        <li
                          class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2 text-xs"
                          [qitsEntity]="series.point"
                          entityKey="name"
                          data-bar
                        >
                          <span
                            class="min-w-0 truncate font-mono text-fg-soft"
                            [attr.title]="series.label"
                            [fieldOf]="series.point"
                            [qitsField]="marks.label"
                            >{{ series.label }}</span
                          >
                          <span
                            class="font-mono font-semibold whitespace-nowrap text-fg tabular-nums"
                            [fieldOf]="series.point"
                            [qitsField]="marks.value"
                            >{{ series.value }}</span
                          >
                          <span
                            class="col-span-2 block h-2.5 overflow-hidden rounded-sm border border-line bg-surface-muted"
                            aria-hidden="true"
                          >
                            <span
                              class="block h-full bg-accent"
                              [style.width]="series.width"
                              data-fill
                            ></span>
                          </span>
                        </li>
                      }
                    </ul>
                  } @else {
                    <p
                      class="m-0 mt-2 font-mono text-3xl font-semibold text-fg tabular-nums"
                      [fieldOf]="card.series[0].point"
                      [qitsField]="marks.value"
                      data-figure
                    >
                      {{ card.series[0].value }}
                    </p>
                    <p
                      class="m-0 mt-0.5 font-mono text-xs text-fg-muted"
                      [class.hidden]="card.series[0].attributes.length === 0"
                      [fieldOf]="card.series[0].point"
                      [qitsField]="marks.label"
                    >
                      {{ card.series[0].label }}
                    </p>
                  }
                </li>
              }
            </ol>
            <p
              class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
              [class]="metricsState() === 'loaded' && points().length === 0 ? 'block' : 'hidden'"
              data-no-series
            >
              This source holds no metric series: it has exported no metrics lately.
            </p>
            <p
              class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
              [class]="
                metricsState() === 'loaded' && points().length > 0 && cards().length === 0
                  ? 'block'
                  : 'hidden'
              "
              data-no-match
            >
              No metric name contains “{{ query().name }}”.
            </p>
          </ui-spinner>
        </section>
      </app-page-layout>
    </div>
  `,
})
export class ObservabilityMetricsPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly selected = inject(SelectedProject);

  protected readonly marks = MARKS;

  private readonly params = toSignal(this.route.queryParamMap, { initialValue: null });

  /** What the URL asks for: the source and the name filter. */
  protected readonly query = computed((): MetricsQuery => ({
    source: this.params()?.get('source') || undefined,
    name: this.params()?.get('name')?.trim() || undefined,
    history: this.params()?.get('history') || undefined,
    drill: this.params()?.get('drill') || undefined,
    pie: this.params()?.get('pie') || undefined,
  }));

  /** The buffer's sources, in the browser only (the server has no session). */
  protected readonly sources = qitsResource(TELEMETRY_SOURCES, () =>
    this.browser ? {} : undefined,
  );

  /** The chosen source alone, so a change of the name filter reads nothing again. */
  private readonly source = computed(() => this.query().source);

  /** The chosen source's series, by source alone (never `name`); nothing until one is chosen. */
  protected readonly metrics = qitsResource(TELEMETRY_METRICS, () => {
    const source = this.source();
    if (!this.browser || !source) return undefined;
    return { query: { source } };
  });

  /** The metric name whose history is open, with its source: what the history read is asked by. */
  private readonly historyOf = computed(
    () => {
      const source = this.source();
      const name = this.query().history;
      return source && name ? { source, name } : undefined;
    },
    { equal: (a, b) => a?.source === b?.source && a?.name === b?.name },
  );

  /** The open metric's series with their buffered points; nothing until History is opened. */
  protected readonly history = qitsResource(TELEMETRY_METRIC_SERIES, () => {
    const of = this.historyOf();
    if (!this.browser || !of) return undefined;
    return { query: of };
  });

  protected readonly historyValue = computed((): TelemetryMetricSeriesList =>
    this.history.hasValue() ? (this.history.value() ?? {}) : {},
  );

  /** The open metric's series, sorted by key as the card's bars are. */
  protected readonly historySeries = computed(() => sortedHistory(this.historyValue().series));

  protected readonly historyState = computed((): LoadState => loadState(this.history));

  protected readonly sourcesValue = computed((): TelemetrySources =>
    this.sources.hasValue() ? (this.sources.value() ?? {}) : {},
  );

  protected readonly metricsValue = computed((): TelemetryMetrics =>
    this.metrics.hasValue() ? (this.metrics.value() ?? {}) : {},
  );

  /** Whether the buffer holds any service to choose (else the picker says nothing is buffered). */
  protected readonly hasServices = computed(() =>
    (this.sourcesValue().sources ?? []).some((source) => source.kind === 'SERVICE'),
  );

  /** Every series the source holds, unfiltered. */
  protected readonly points = computed(() => this.metricsValue().metrics ?? []);

  /** The cards, narrowed by `?name=`. */
  protected readonly cards = computed(() => metricCards(this.points(), this.query().name ?? ''));

  /** The cards a sender asked to draw as a pie, by name, with their levels. */
  private readonly pies = computed(() => {
    const specs = new Map<string, NonNullable<ReturnType<typeof pieSpec>>>();
    for (const card of this.cards()) {
      const spec = pieSpec(card.series.map((series) => series.point));
      if (spec) specs.set(card.name, spec);
    }
    return specs;
  });

  /** The pie card the URL's drill belongs to: `?pie=`, else the only pie card. */
  private readonly drilledPie = computed(() => {
    const named = this.query().pie;
    if (named) return named;
    const names = [...this.pies().keys()];
    return names.length === 1 ? names[0] : undefined;
  });

  /** What each pie card shows at its drill. */
  protected readonly pieViews = computed(() => {
    const views = new Map<string, PieView>();
    for (const card of this.cards()) {
      const spec = this.pies().get(card.name);
      if (!spec) continue;
      const drill =
        card.name === this.drilledPie() ? parseDrill(this.query().drill, spec.levels) : [];
      views.set(
        card.name,
        pieView(
          card.series.map((series) => series.point),
          spec,
          drill,
        ),
      );
    }
    return views;
  });

  /** Whether a pie's series name an application, which is linked to its repository. */
  private readonly needsLinks = computed(() =>
    this.cards().some(
      (card) =>
        this.pies().has(card.name) &&
        card.series.some((series) => !!series.point.attributes?.[APPLICATION_ATTRIBUTE]),
    ),
  );

  /** The open project's slug, which a repository link is under. */
  protected readonly slug = computed(() => this.selected.slug());

  /** Every application and the repository it is built from, once a pie names an application. */
  protected readonly applications = qitsResource(DEPLOYED_APPLICATIONS, () =>
    this.browser && this.needsLinks() ? {} : undefined,
  );

  /** The open project's repositories, once a pie names an application. */
  protected readonly repositories = qitsResource(PROJECT_REPOSITORY_NAMES, () => {
    const project = this.selected.project()?.slug;
    return this.browser && project && this.needsLinks() ? { path: { project } } : undefined;
  });

  /** The repository of the open project that builds each application, by application name. */
  protected readonly links = computed(() =>
    applicationRepositories(
      this.applications.hasValue() ? (this.applications.value()?.applications ?? []) : [],
      this.slug(),
      this.repositories.hasValue()
        ? (this.repositories.value()?.entries ?? []).map((entry) => entry.repository ?? {})
        : [],
    ),
  );

  /** `2 series of 2 metrics · latest values as of 2026-01-01 00:00:01.000 UTC`. */
  protected readonly summary = computed(() => {
    const cards = this.cards();
    const series = seriesCount(cards);
    const newest = newestEpochNanos(cards.flatMap((card) => card.series.map((s) => s.point)));
    const counts = `${series} series of ${cards.length} metric${cards.length === 1 ? '' : 's'}`;
    return newest ? `${counts} · latest values as of ${lineTime(newest)} UTC` : counts;
  });

  protected readonly sourcesState = computed((): LoadState => loadState(this.sources));
  protected readonly metricsState = computed((): LoadState => loadState(this.metrics));

  /** Whether either read was refused for the viewer's roles. */
  protected readonly refusal = computed(() => refused(this.sources) || refused(this.metrics));

  /** Refresh: reads the sources and the shown metrics again. */
  protected readonly actions: readonly Action[] = [
    {
      label: 'Refresh',
      variant: 'muted',
      callback: () => {
        this.sources.reload();
        this.metrics.reload();
        if (this.historyOf()) this.history.reload();
        if (this.needsLinks()) {
          this.applications.reload();
          this.repositories.reload();
        }
      },
    },
  ];

  /** A card's second line: its unit with its gloss, and when its newest point was stamped. */
  protected meta(card: MetricCard): string {
    const unit = card.unit ? `unit ${card.unit}${card.gloss ? ` (${card.gloss})` : ''}` : 'no unit';
    const at = lineTime(card.latestEpochNanos || undefined);
    return at ? `${unit} · as of ${at} UTC` : unit;
  }

  protected readonly seriesLabel = historyLabel;
  protected readonly chartOf = historyPoints;
  protected readonly countOf = latestCount;

  /** What a series' graph draws, by its type and temporality. */
  protected modeText(series: TelemetryMetricHistory): string {
    return historyModeText(historyMode(series.type, series.temporality), series.unit);
  }

  /** A series' values written for its unit (a rate keeps the unit's spelling off: it is per second). */
  protected valueFormat(series: TelemetryMetricHistory): (value: number) => string {
    const unit = historyMode(series.type, series.temporality) === 'rate' ? undefined : series.unit;
    return (value) => formatMetricValue(value, unit);
  }

  /** What an empty graph says: a rate needs two points. */
  protected emptyChart(series: TelemetryMetricHistory): string {
    return historyMode(series.type, series.temporality) === 'rate'
      ? 'A rate needs two points; the buffer holds one.'
      : 'No value to draw yet.';
  }

  /** A pie's drill into the URL, with the card it belongs to; back at the top clears both. */
  protected drillTo(name: string, drill: readonly string[]): void {
    const value = drillParam(drill);
    this.setQuery({ drill: value, pie: value === null ? null : name });
  }

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value.trim();
  }

  /** Puts `change` into the URL's query, which is what reads (or narrows) the metrics again. */
  protected setQuery(change: Record<string, string | null>): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: change,
      queryParamsHandling: 'merge',
    });
  }
}

/** The marks of what a row computes from its series (`metric-series.ts`). */
const MARKS = {
  label: { derived: ['attributes'] },
  value: { derived: ['value', 'unit'] },
  mode: { derived: ['type', 'temporality', 'unit'] },
  count: { derived: ['type', 'points'] },
  points: { derived: ['points', 'type', 'temporality', 'unit'] },
  pie: { derived: ['attributes', 'value', 'unit'] },
} as const;
