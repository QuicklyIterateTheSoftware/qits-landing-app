import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { ChipTone } from '$ui/components/chip/chip';

/** One point of a line: `x` in milliseconds since the epoch, `y` its value, none for a gap. */
export interface ChartPoint {
  readonly x: number;
  /** The value; `null` is a gap (no data), never drawn as 0. */
  readonly y: number | null;
  /** The marker's colour; `neutral` (the default) draws the line's own. */
  readonly tone?: ChipTone;
  /** What the point is, beside its value, in its tooltip (a state: `CRIT`). */
  readonly label?: string;
}

/** A horizontal line across the plot at `value`: a threshold, labelled at its right end. */
export interface ChartThreshold {
  readonly value: number;
  readonly label: string;
  readonly tone: ChipTone;
}

/** A point placed on the plot, in per cent of its width (`left`) and height (`top`). */
export interface PlacedPoint {
  readonly left: number;
  readonly top: number;
  readonly tone: ChipTone;
  readonly title: string;
}

/** A threshold placed on the plot, in per cent of its height. */
export interface PlacedThreshold extends ChartThreshold {
  readonly top: number;
  readonly text: string;
}

/** The chart's geometry, in per cent of the plot (`viewBox="0 0 100 100"`), and its labels. */
export interface ChartGeometry {
  /** The polylines' `points`, one per run of points with a value: a gap breaks the line. */
  readonly lines: readonly string[];
  readonly points: readonly PlacedPoint[];
  readonly thresholds: readonly PlacedThreshold[];
  /** The value axis' top and bottom labels. */
  readonly yMax: string;
  readonly yMin: string;
  /** The time axis' labels, left to right: first, middle and last, or one when they coincide. */
  readonly times: readonly string[];
  /** Whether the points are spaced by their order, because their times do not spread. */
  readonly byOrder: boolean;
  /** The chart in words, for a reader who cannot see it. */
  readonly summary: string;
}

/** A time label: `HH:MM:SS` in UTC. */
export function utcTime(millis: number): string {
  const date = new Date(millis);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(11, 19);
}

/** A plain value label: six significant digits. */
export function plainValue(value: number): string {
  return Number.isFinite(value) ? String(Number(value.toPrecision(6))) : '—';
}

/** A number in per cent, trimmed of float noise. */
const pct = (value: number) => Number(value.toFixed(3));

/**
 * Where everything goes (pure, so the spec asserts it directly):
 *
 * - The value axis spans the points' values and the thresholds, so a threshold is always on the
 *   plot even when every value is far below it. A flat span is opened by 1 (or 10 % of the value)
 *   either way, so a constant line sits in the middle, not on an edge.
 * - The time axis spans the points' times. When they do not spread (every point the same instant,
 *   as a frozen recording has them, or a single point), the points are spaced by their order.
 * - A point with no value is a gap: the line breaks there and no marker is drawn.
 */
export function chartGeometry(
  points: readonly ChartPoint[],
  thresholds: readonly ChartThreshold[] = [],
  formatValue: (value: number) => string = plainValue,
  formatTime: (millis: number) => string = utcTime,
): ChartGeometry {
  const values = [
    ...points.map((point) => point.y).filter((y): y is number => y !== null && Number.isFinite(y)),
    ...thresholds.map((line) => line.value).filter((value) => Number.isFinite(value)),
  ];
  let low = values.length ? Math.min(...values) : 0;
  let high = values.length ? Math.max(...values) : 1;
  if (high === low) {
    const pad = low === 0 ? 1 : Math.abs(low) * 0.1;
    low -= pad;
    high += pad;
  }
  const times = points.map((point) => point.x).filter((x) => Number.isFinite(x));
  const first = times.length ? Math.min(...times) : 0;
  const last = times.length ? Math.max(...times) : 0;
  const byOrder = times.length !== points.length || last === first;
  const left = (point: ChartPoint, index: number) => {
    if (byOrder) return points.length > 1 ? (100 * index) / (points.length - 1) : 50;
    return (100 * (point.x - first)) / (last - first);
  };
  const top = (value: number) => 100 - (100 * (value - low)) / (high - low);

  const lines: string[] = [];
  const placed: PlacedPoint[] = [];
  let run: string[] = [];
  points.forEach((point, index) => {
    if (point.y === null || !Number.isFinite(point.y)) {
      if (run.length) lines.push(run.join(' '));
      run = [];
      return;
    }
    const x = pct(left(point, index));
    const y = pct(top(point.y));
    run.push(`${x},${y}`);
    const at = Number.isFinite(point.x) ? formatTime(point.x) : '';
    placed.push({
      left: x,
      top: y,
      tone: point.tone ?? 'neutral',
      title: [at, formatValue(point.y), point.label].filter(Boolean).join(' · '),
    });
  });
  if (run.length) lines.push(run.join(' '));

  const labels = times.length
    ? [...new Set([first, (first + last) / 2, last].map((millis) => formatTime(millis)))]
    : [];
  const shown = placed.length;
  const summary = shown
    ? `${shown} point${shown === 1 ? '' : 's'}` +
      (labels.length > 1 ? ` from ${labels[0]} to ${labels[labels.length - 1]}` : '') +
      `, between ${formatValue(low)} and ${formatValue(high)}` +
      thresholds.map((line) => `, ${line.label} at ${formatValue(line.value)}`).join('')
    : 'no points with a value';
  return {
    lines,
    points: placed,
    thresholds: thresholds.map((line) => ({
      ...line,
      top: pct(top(line.value)),
      text: `${line.label} ${formatValue(line.value)}`,
    })),
    yMax: formatValue(high),
    yMin: formatValue(low),
    times: labels,
    byOrder,
    summary,
  };
}

/** A marker's colour per tone, written out in full so Tailwind finds them. */
const MARKERS: Readonly<Record<ChipTone, string>> = {
  ok: 'stroke-success',
  waiting: 'stroke-warning',
  failed: 'stroke-danger',
  neutral: 'stroke-accent',
};

/** A threshold's line colour per tone. */
const RULES: Readonly<Record<ChipTone, string>> = {
  ok: 'stroke-success',
  waiting: 'stroke-warning',
  failed: 'stroke-danger',
  neutral: 'stroke-line-strong',
};

/** A threshold's label colour per tone. */
const RULE_LABELS: Readonly<Record<ChipTone, string>> = {
  ok: 'text-success-strong',
  waiting: 'text-warning-strong',
  failed: 'text-danger-strong',
  neutral: 'text-fg-muted',
};

/**
 * A small line chart of values over time, in SVG, with no chart library (qits-3215).
 *
 * ```html
 * <ui-line-chart label="p95 latency" [points]="points" [thresholds]="lines" [formatValue]="fmt" />
 * ```
 *
 * The plot fills its box's width (it follows the page, no fixed size) at a fixed height. The line
 * is the accent colour, each point a marker in its tone (a state's colour: CRIT red, WARN amber),
 * each threshold a dashed horizontal line in its tone, labelled at its right end. The value axis
 * has its top and bottom labelled, the time axis its first, middle and last instant; a gap (a
 * point with no value) breaks the line. Strokes and markers keep their width however wide the plot
 * is stretched (`vector-effect: non-scaling-stroke`; a marker is a zero-length round-capped line,
 * which stays round). Every colour is a theme token, so it follows light and dark. The whole chart
 * is one `role="img"` labelled with its {@link ChartGeometry.summary}; each marker's tooltip is its
 * time, value and label. Geometry is {@link chartGeometry}'s.
 */
@Component({
  selector: 'ui-line-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <figure class="m-0" role="img" [attr.aria-label]="label() + ': ' + geometry().summary">
      <div class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        <div
          class="flex flex-col justify-between py-0 text-right font-mono text-[0.6875rem] leading-none text-fg-muted tabular-nums"
          [style.height.px]="height()"
          aria-hidden="true"
          data-y-axis
        >
          <span data-y-max>{{ geometry().yMax }}</span>
          <span data-y-min>{{ geometry().yMin }}</span>
        </div>
        <div
          class="relative border-b border-l border-line bg-surface-subtle"
          [style.height.px]="height()"
        >
          <svg
            class="absolute inset-0 block h-full w-full overflow-visible"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            @for (line of geometry().thresholds; track line.label + line.value) {
              <line
                x1="0"
                x2="100"
                [attr.y1]="line.top"
                [attr.y2]="line.top"
                [class]="rules[line.tone]"
                stroke-width="1"
                stroke-dasharray="4 3"
                vector-effect="non-scaling-stroke"
                data-threshold
              />
            }
            @for (line of geometry().lines; track $index) {
              <polyline
                [attr.points]="line"
                class="fill-none stroke-accent"
                stroke-width="1.5"
                stroke-linejoin="round"
                vector-effect="non-scaling-stroke"
                data-line
              />
            }
            @for (point of geometry().points; track $index) {
              <line
                [attr.x1]="point.left"
                [attr.x2]="point.left"
                [attr.y1]="point.top"
                [attr.y2]="point.top"
                [class]="markers[point.tone]"
                stroke-width="6"
                stroke-linecap="round"
                vector-effect="non-scaling-stroke"
                data-point
              >
                <title>{{ point.title }}</title>
              </line>
            }
          </svg>
          @for (line of geometry().thresholds; track line.label + line.value) {
            <span
              class="pointer-events-none absolute right-1 -translate-y-full bg-surface-subtle px-0.5 font-mono text-[0.6875rem] leading-4 font-semibold"
              [class]="ruleLabels[line.tone]"
              [style.top.%]="line.top"
              aria-hidden="true"
              data-threshold-label
              >{{ line.text }}</span
            >
          }
          @if (geometry().points.length === 0) {
            <span
              class="absolute inset-0 flex items-center justify-center text-xs text-fg-muted"
              data-empty
              >{{ empty() }}</span
            >
          }
        </div>
        <span></span>
        <div
          class="mt-1 flex justify-between gap-2 font-mono text-[0.6875rem] leading-none text-fg-muted"
          aria-hidden="true"
          data-x-axis
        >
          @for (time of geometry().times; track time) {
            <span>{{ time }}</span>
          }
        </div>
      </div>
    </figure>
  `,
})
export class LineChart {
  /** What the chart shows, the start of its accessible name: `p95 latency`. */
  readonly label = input.required<string>();
  readonly points = input.required<readonly ChartPoint[]>();
  readonly thresholds = input<readonly ChartThreshold[]>([]);
  /** How a value is written on the axis, a threshold and a tooltip. */
  readonly formatValue = input<(value: number) => string>(plainValue);
  /** How an instant is written on the time axis and a tooltip; UTC `HH:MM:SS` by default. */
  readonly formatTime = input<(millis: number) => string>(utcTime);
  /** The plot's height in pixels. */
  readonly height = input(160);
  /** What the plot says when no point has a value. */
  readonly empty = input('No value to draw yet.');

  protected readonly markers = MARKERS;
  protected readonly rules = RULES;
  protected readonly ruleLabels = RULE_LABELS;

  protected readonly geometry = computed(() =>
    chartGeometry(this.points(), this.thresholds(), this.formatValue(), this.formatTime()),
  );
}
