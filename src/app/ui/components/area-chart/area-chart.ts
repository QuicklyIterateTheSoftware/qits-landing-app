import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { utcTime } from '$ui/components/line-chart/line-chart';

/** One instant: `x` in milliseconds since the epoch, and a value for each series, bottom first. */
export interface AreaPoint {
  readonly x: number;
  /** No values (`null`) is a gap: the areas end before it and start again after it. */
  readonly values: readonly number[] | null;
}

/** One area of the stack. */
export interface AreaSeries {
  readonly name: string;
  /** `own` is what the chart is about (the accent), `rest` what it is set against (grey). */
  readonly tone: 'own' | 'rest';
  /** What the legend says while no instant is pointed at: an average, a total. */
  readonly value: string;
}

/** The areas in per cent of the plot, and the axis' labels. */
export interface AreaGeometry {
  /** For each series its polygons, one per run of points without a gap. */
  readonly areas: readonly (readonly string[])[];
  /** Where each point with values stands, in per cent of the width. */
  readonly stops: readonly { readonly left: number; readonly point: AreaPoint }[];
  readonly top: number;
  readonly times: readonly string[];
}

const pct = (value: number) => Number(value.toFixed(3));

/**
 * Where everything goes (pure, so the spec asserts it directly). The value axis runs from 0 to
 * `max`, or to the highest stack when that is higher or no `max` is known.
 */
export function areaGeometry(points: readonly AreaPoint[], max: number | null): AreaGeometry {
  const shown = points.filter((point) => point.values);
  const sum = (values: readonly number[]) => values.reduce((all, value) => all + value, 0);
  const top = Math.max(max ?? 0, ...shown.map((point) => sum(point.values!))) || 1;
  const first = shown.length ? Math.min(...shown.map((point) => point.x)) : 0;
  const last = shown.length ? Math.max(...shown.map((point) => point.x)) : 0;
  const left = (x: number) => (last === first ? 50 : pct((100 * (x - first)) / (last - first)));
  const height = (value: number) => pct(100 - (100 * value) / top);

  const runs: AreaPoint[][] = [[]];
  for (const point of points) {
    if (point.values) runs[runs.length - 1].push(point);
    else runs.push([]);
  }
  const areas = (shown[0]?.values ?? []).map((_, series) =>
    runs
      .filter((run) => run.length > 1)
      .map((run) => {
        const edge = (upTo: number) =>
          run.map((point) => `${left(point.x)},${height(sum(point.values!.slice(0, upTo)))}`);
        return [...edge(series + 1), ...edge(series).reverse()].join(' ');
      }),
  );
  return {
    areas,
    stops: shown.map((point) => ({ left: left(point.x), point })),
    top,
    times: shown.length
      ? [...new Set([first, (first + last) / 2, last].map((millis) => utcTime(millis)))]
      : [],
  };
}

const AREAS = { own: 'fill-accent', rest: 'fill-fg-faint' } as const;
const KEYS = { own: 'bg-accent', rest: 'bg-fg-faint' } as const;

/**
 * A small stacked area chart over time, in SVG, with no chart library (qits-5539): how much of
 * something one thing used, set against the rest and against what there is (`max`).
 *
 * ```html
 * <ui-area-chart label="CPU" [series]="series" [points]="points" [max]="24" free="free" [formatValue]="cores" />
 * ```
 *
 * The legend names each area with its value. Pointing at the plot, or the arrow keys on it, move a
 * line to the nearest instant and the legend then holds that instant's values. `free` names what is
 * left up to `max`: it stays empty in the plot. Every colour is a theme token.
 */
@Component({
  selector: 'ui-area-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div class="mb-1 flex flex-wrap items-baseline gap-x-3 text-xs text-fg-muted">
      <strong class="text-sm text-fg">{{ label() }}</strong>
      @for (row of legend(); track row.name) {
        <span class="inline-flex items-baseline gap-1 whitespace-nowrap" data-legend>
          <span
            class="inline-block h-2 w-2 self-center rounded-xs"
            [class]="row.key"
            aria-hidden="true"
          ></span>
          <strong class="text-fg tabular-nums">{{ row.value }}</strong> {{ row.name }}
        </span>
      }
      @if (at(); as at) {
        <span class="ml-auto font-mono tabular-nums" data-at>{{ time(at.point.x) }}</span>
      }
    </div>
    <div class="grid grid-cols-[3.75rem_minmax(0,1fr)] gap-x-2">
      <div
        class="flex flex-col justify-between text-right font-mono text-[0.6875rem] leading-none text-fg-muted tabular-nums"
        [style.height.px]="height()"
        aria-hidden="true"
      >
        <span data-y-max>{{ formatValue()(geometry().top) }}</span>
        <span>0</span>
      </div>
      <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -->
      <div
        class="relative touch-pan-y border-b border-l border-line bg-surface-subtle"
        [style.height.px]="height()"
        role="slider"
        tabindex="0"
        [attr.aria-label]="label() + ' over time'"
        aria-valuemin="0"
        [attr.aria-valuemax]="last()"
        [attr.aria-valuenow]="chosen() ?? last()"
        [attr.aria-valuetext]="spoken()"
        (pointermove)="point($event)"
        (pointerdown)="point($event)"
        (pointerleave)="chosen.set(null)"
        (blur)="chosen.set(null)"
        (keydown)="step($event)"
        data-plot
      >
        <svg
          class="absolute inset-0 block h-full w-full"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          @for (area of geometry().areas; track $index; let i = $index) {
            @for (run of area; track $index) {
              <polygon
                [attr.points]="run"
                [class]="areas[series()[i].tone]"
                class="stroke-surface-subtle"
                stroke-width="1"
                vector-effect="non-scaling-stroke"
                data-area
              />
            }
          }
        </svg>
        @if (at(); as at) {
          <span
            class="pointer-events-none absolute inset-y-0 w-px bg-fg"
            [style.left.%]="at.left"
            aria-hidden="true"
            data-crosshair
          ></span>
        }
      </div>
      <span></span>
      <div
        class="mt-1 flex justify-between gap-2 font-mono text-[0.6875rem] leading-none text-fg-muted"
        aria-hidden="true"
      >
        @for (time of geometry().times; track time) {
          <span>{{ time }}</span>
        }
      </div>
    </div>
  `,
})
export class AreaChart {
  readonly label = input.required<string>();
  /** The areas, bottom first; each point has a value for each. */
  readonly series = input.required<readonly AreaSeries[]>();
  readonly points = input.required<readonly AreaPoint[]>();
  /** What there is in total: the top of the axis. */
  readonly max = input<number | null>(null);
  /** The legend's word for what is left up to `max`; none hides it. */
  readonly free = input<string | null>(null);
  readonly formatValue = input<(value: number) => string>(String);
  /** The plot's height in pixels. */
  readonly height = input(96);

  protected readonly areas = AREAS;
  protected readonly time = utcTime;
  protected readonly geometry = computed(() => areaGeometry(this.points(), this.max()));
  protected readonly last = computed(() => Math.max(0, this.geometry().stops.length - 1));

  /** The instant pointed at, as an index into the stops. */
  protected readonly chosen = signal<number | null>(null);
  protected readonly at = computed(() => {
    const chosen = this.chosen();
    return chosen === null ? undefined : this.geometry().stops[chosen];
  });

  protected readonly legend = computed(() => {
    const values = this.at()?.point.values;
    const rows = this.series().map((series, i) => ({
      name: series.name,
      key: KEYS[series.tone] as string,
      value: values ? this.formatValue()(values[i] ?? 0) : series.value,
    }));
    const [max, free] = [this.max(), this.free()];
    if (values && max !== null && free) {
      const left = max - values.reduce((all, value) => all + value, 0);
      rows.push({
        name: free,
        key: 'border border-line-strong bg-surface-subtle',
        value: this.formatValue()(Math.max(0, left)),
      });
    }
    return rows;
  });

  protected readonly spoken = computed(() => {
    const at = this.at();
    const values = this.legend().map((row) => `${row.value} ${row.name}`);
    return [...(at ? [utcTime(at.point.x)] : []), ...values].join(', ');
  });

  protected point(event: PointerEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (!box.width) return;
    const left = (100 * (event.clientX - box.left)) / box.width;
    let nearest: number | null = null;
    this.geometry().stops.forEach((stop, i, stops) => {
      if (nearest === null || Math.abs(stop.left - left) < Math.abs(stops[nearest].left - left))
        nearest = i;
    });
    this.chosen.set(nearest);
  }

  protected step(event: KeyboardEvent) {
    const last = this.last();
    const now = this.chosen() ?? last;
    const next = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: last }[event.key];
    if (next === undefined || !this.geometry().stops.length) return;
    event.preventDefault();
    this.chosen.set(Math.min(last, Math.max(0, next)));
  }
}
