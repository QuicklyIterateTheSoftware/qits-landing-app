import { formatBytes } from '$core/artifacts/artifact-listings';
import type { ChartPoint } from '$ui/components/line-chart/line-chart';
import type {
  TelemetryMetricHistory,
  TelemetryMetricHistoryPoint,
  TelemetryMetricPoint,
} from './observability.consumes';

/**
 * The Metrics page's shaping, as pure functions over the answer (qits-2340, ported from the retired
 * qits-observability-frontend's `metric-series.ts`). The interesting cases are the ones a careless
 * rendering gets plausibly wrong, each asserted directly in the spec:
 *
 * - **The latest point per series on the cards, the history on demand.** `listTelemetryMetrics`
 *   answers the latest point of each series; the points behind it (a bounded ring per series,
 *   qits-3215) are `listTelemetryMetricSeries`', read for one name when its History is opened, and
 *   drawn by its type ({@link historyPoints}). Nothing is gathered across reads.
 * - **A series is its name and its attributes.** The service keys it as the name plus the attribute
 *   set sorted by key, `name|k=v|k=v` ({@link seriesKey}), the reporting service not in it. That key
 *   is unique within an answer, so it is the row's `track` and its sort key.
 * - **Series are never summed.** `jvm.thread.count` reports overlapping attribute sets (by state,
 *   and by daemon flag), so a total of its series would count each thread twice. A metric with two
 *   or more series is drawn as one bar per series against the largest of them ({@link barFraction});
 *   one series is its value alone.
 * - **A value is drawn for its unit** ({@link formatMetricValue}): bytes in binary units, an integer
 *   as an integer, a small ratio not flattened to zero.
 * - **The order is this module's**, not the answer's (the order a process first exported each
 *   series): cards by name, series by key, so a Refresh does not reshuffle them.
 */

/** The unit OTel uses for bytes: UCUM `By`, never `B` or `bytes`. */
export const BYTE_UNIT = 'By';

/** What is drawn for a value that is not a number. */
export const NO_VALUE = '—';

/** One attribute of a series. */
export interface AttributePair {
  readonly key: string;
  readonly value: string;
}

/** One series of a metric at its latest point: a row of its card, a bar where the card charts. */
export interface MetricSeriesView {
  /** The point itself, for the marks. */
  readonly point: TelemetryMetricPoint;
  /** The service's own series identity, `name|k=v|k=v`. */
  readonly key: string;
  /** The attribute set, sorted by key. Empty on a metric with a single unlabelled series. */
  readonly attributes: readonly AttributePair[];
  /** The attributes as one label, `k=v, k=v`; `no attributes` on an unlabelled series. */
  readonly label: string;
  /** The value, drawn for its unit. */
  readonly value: string;
  /** The bar's length: the value over the card's largest, clamped to 0..1. */
  readonly fraction: number;
  /** {@link fraction} as a CSS width, `62.5%`. */
  readonly width: string;
}

/** One metric name, with every series reported under it. */
export interface MetricCard {
  readonly name: string;
  /** The first non-empty description among its series, or empty. */
  readonly description: string;
  /** The first non-empty unit among its series, or empty. */
  readonly unit: string;
  /** What the unit means, where its UCUM spelling does not say ({@link unitGloss}). */
  readonly gloss: string;
  /** The type the series declare (GAUGE, COUNTER), or MIXED where they disagree. Shown only. */
  readonly type: string;
  /** Its series, sorted by key. */
  readonly series: readonly MetricSeriesView[];
  /** Whether it is drawn as bars: two or more series. One series is a single figure. */
  readonly chart: boolean;
  /** The newest `epochNanos` among its series. */
  readonly latestEpochNanos: number;
}

/** Codepoint order, as the service sorts a series' attributes (and stable across locales). */
function byCodepoint(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * A value, drawn for the unit its exporter declared: `By` in binary units (`143 MiB`), an integer
 * as an integer with thousands separators (`41,233`, never `41,233.00`), anything else to six
 * significant digits (`0.0021456`), and a non-zero magnitude under 1e-4 in exponential form
 * (`1.234e-5`) rather than as a row of zeroes. A value that is not a finite number is `—`, never 0.
 */
export function formatMetricValue(value: number | undefined, unit: string | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return NO_VALUE;
  if (unit === BYTE_UNIT) return formatBytes(value);
  if (Number.isInteger(value)) return value.toLocaleString('en-US');
  if (Math.abs(value) < 1e-4) return value.toExponential(3);
  return value.toLocaleString('en-US', { maximumSignificantDigits: 6 });
}

/**
 * What a unit means, where the UCUM spelling is not readable as English, and empty where it is.
 * The raw unit stays on screen beside it: it is what the exporter declared.
 */
export function unitGloss(unit: string | undefined): string {
  const trimmed = (unit ?? '').trim();
  if (!trimmed) return '';
  if (trimmed === '1') return 'dimensionless — a ratio or a plain count';
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) return `a count of ${trimmed.slice(1, -1)}`;
  switch (trimmed) {
    case BYTE_UNIT:
      return 'bytes';
    case 's':
      return 'seconds';
    case 'ms':
      return 'milliseconds';
    case 'ns':
      return 'nanoseconds';
    case 'Hz':
      return 'hertz — events per second';
    case '%':
      return 'per cent';
    default:
      return '';
  }
}

/** A series' attributes, sorted by key as the service sorts them into its identity. */
export function attributePairs(
  attributes: Readonly<Record<string, string>> | undefined,
): AttributePair[] {
  return Object.entries(attributes ?? {})
    .map(([key, value]) => ({ key, value: String(value) }))
    .sort((left, right) => byCodepoint(left.key, right.key));
}

/** The service's series identity: the name, then each attribute sorted by key, `name|k=v|k=v`. */
export function seriesKey(name: string, attributes: readonly AttributePair[]): string {
  return attributes.reduce((key, pair) => `${key}|${pair.key}=${pair.value}`, name);
}

/** A bar's label: the attributes as `k=v, k=v`, or `no attributes`. */
export function attributeLabel(attributes: readonly AttributePair[]): string {
  return attributes.length
    ? attributes.map((pair) => `${pair.key}=${pair.value}`).join(', ')
    : 'no attributes';
}

/**
 * A bar's length: `value` over the card's largest `max`, clamped to 0..1. Zero, a negative or a
 * missing value draws an empty bar, and so does every bar of a card whose largest is not positive
 * (there is nothing to measure against).
 */
export function barFraction(value: number | undefined, max: number): number {
  if (value === undefined || !Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.min(1, Math.max(0, value / max));
}

/** A fraction as a CSS width, trimmed of float noise: `62.5%`, `0%`, `100%`. */
export function barWidth(fraction: number): string {
  return `${Number((fraction * 100).toFixed(2))}%`;
}

/** Whether `name` holds `filter` (trimmed, any case); every name for an empty filter. */
export function nameMatches(name: string, filter: string): boolean {
  const needle = filter.trim().toLowerCase();
  return !needle || name.toLowerCase().includes(needle);
}

/**
 * The answer as cards, one per metric name, sorted by name, narrowed to the names holding
 * `filter` (a case-insensitive substring, applied here: the door's own `name` is an exact,
 * case-sensitive match, which a search box must not mean).
 */
export function metricCards(
  metrics: readonly TelemetryMetricPoint[],
  filter = '',
): readonly MetricCard[] {
  const byName = new Map<string, TelemetryMetricPoint[]>();
  for (const metric of metrics) {
    const name = metric.name ?? '';
    if (!nameMatches(name, filter)) continue;
    const bucket = byName.get(name);
    if (bucket) bucket.push(metric);
    else byName.set(name, [metric]);
  }
  return [...byName.entries()]
    .sort(([left], [right]) => byCodepoint(left, right))
    .map(([name, points]) => cardOf(name, points));
}

/** How many series `cards` hold. */
export function seriesCount(cards: readonly MetricCard[]): number {
  return cards.reduce((total, card) => total + card.series.length, 0);
}

/** The newest `epochNanos` among `metrics`, or undefined when none carries one. */
export function newestEpochNanos(metrics: readonly TelemetryMetricPoint[]): number | undefined {
  const stamps = metrics.map((metric) => metric.epochNanos ?? 0).filter((stamp) => stamp > 0);
  return stamps.length ? Math.max(...stamps) : undefined;
}

function cardOf(name: string, points: readonly TelemetryMetricPoint[]): MetricCard {
  const unit = points.find((point) => point.unit)?.unit ?? '';
  const max = Math.max(...points.map((point) => point.value ?? Number.NEGATIVE_INFINITY));
  const series = points
    .map((point): MetricSeriesView => {
      const attributes = attributePairs(point.attributes);
      const fraction = barFraction(point.value, max);
      return {
        point,
        key: seriesKey(name, attributes),
        attributes,
        label: attributeLabel(attributes),
        value: formatMetricValue(point.value, unit),
        fraction,
        width: barWidth(fraction),
      };
    })
    .sort((left, right) => byCodepoint(left.key, right.key));
  const types = new Set(points.map((point) => point.type ?? ''));
  return {
    name,
    description: points.find((point) => point.description)?.description ?? '',
    unit,
    gloss: unitGloss(unit),
    type: types.size === 1 ? [...types][0] : 'MIXED',
    series,
    chart: series.length >= 2,
    latestEpochNanos: newestEpochNanos(points) ?? 0,
  };
}

/** How a series is graphed, by its type and temporality (qits-3215). */
export type HistoryMode = 'value' | 'rate' | 'per-point' | 'mean';

/**
 * How a series of `type` and `temporality` is graphed: a cumulative COUNTER as its rate per second
 * between consecutive points (the running total itself only ever climbs), a delta COUNTER as each
 * point's value (the increase in that point's interval), a HISTOGRAM or EXPONENTIAL_HISTOGRAM as its
 * mean (`value`, the service's sum over count), and a GAUGE or UP_DOWN_COUNTER (or anything else)
 * as its value.
 */
export function historyMode(
  type: string | undefined,
  temporality: string | null | undefined,
): HistoryMode {
  switch (type) {
    case 'COUNTER':
      return temporality === 'DELTA' ? 'per-point' : 'rate';
    case 'HISTOGRAM':
    case 'EXPONENTIAL_HISTOGRAM':
      return 'mean';
    default:
      return 'value';
  }
}

/** What the graph of a mode shows, for its caption. */
export function historyModeText(mode: HistoryMode, unit: string | undefined): string {
  const of = unit ? ` (${unit})` : '';
  switch (mode) {
    case 'rate':
      return `rate per second between points${unit ? ` (${unit}/s)` : ''}`;
    case 'per-point':
      return `increase per point${of}`;
    case 'mean':
      return `mean per point${of}`;
    default:
      return `value${of}`;
  }
}

/** A point's stamp in milliseconds. */
const millisOf = (point: TelemetryMetricHistoryPoint) => (point.epochNanos ?? Number.NaN) / 1e6;

/**
 * A series' points as the chart's, by its {@link historyMode}. A rate is the increase over the
 * seconds between a point and the one before it, so the first point has none; a counter that went
 * down was restarted, so its rate counts from zero (the new total over the interval), never
 * negative; two points at the same instant give no rate. Every other mode draws each point's
 * `value` as it is; a missing value is a gap.
 */
export function historyPoints(series: TelemetryMetricHistory): ChartPoint[] {
  const points = series.points ?? [];
  const mode = historyMode(series.type, series.temporality);
  if (mode !== 'rate') {
    return points.map((point) => ({ x: millisOf(point), y: finite(point.value) }));
  }
  const rates: ChartPoint[] = [];
  for (let i = 1; i < points.length; i++) {
    const before = points[i - 1];
    const now = points[i];
    const seconds = (millisOf(now) - millisOf(before)) / 1000;
    const total = finite(now.value);
    const previous = finite(before.value);
    if (total === null || previous === null || !(seconds > 0)) {
      rates.push({ x: millisOf(now), y: null });
      continue;
    }
    const increase = total >= previous ? total - previous : total;
    rates.push({ x: millisOf(now), y: increase / seconds });
  }
  return rates;
}

/** The newest `count` of a histogram series, or undefined for any other. */
export function latestCount(series: TelemetryMetricHistory): number | undefined {
  if (historyMode(series.type, series.temporality) !== 'mean') return undefined;
  const points = series.points ?? [];
  return points.length ? (points[points.length - 1].count ?? undefined) : undefined;
}

/** A series' title on the history panel: its attributes, `k=v, k=v`, or `no attributes`. */
export function historyLabel(series: TelemetryMetricHistory): string {
  return attributeLabel(attributePairs(series.attributes));
}

/** The series of a history answer sorted by their key, as the card's bars are. */
export function sortedHistory(
  series: readonly TelemetryMetricHistory[] | undefined,
): TelemetryMetricHistory[] {
  const keyOf = (one: TelemetryMetricHistory) =>
    seriesKey(one.name ?? '', attributePairs(one.attributes));
  return [...(series ?? [])].sort((left, right) => byCodepoint(keyOf(left), keyOf(right)));
}

function finite(value: number | null | undefined): number | null {
  return value !== undefined && value !== null && Number.isFinite(value) ? value : null;
}
