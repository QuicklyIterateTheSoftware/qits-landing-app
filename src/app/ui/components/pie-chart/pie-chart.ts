import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { QitsExit, type ExitOutcome } from '@qits/angular';

/** A slice's colour: a theme token, so it follows light and dark. */
export type PieColour =
  | 'accent'
  | 'success'
  | 'warning'
  | 'special'
  | 'danger'
  | 'annotation'
  | 'number'
  | 'muted'
  | 'faint';

/** Where a slice's sublabel leads: a declared exit of the page that draws the chart. */
export interface PieLink {
  readonly exit: ExitOutcome;
  readonly params: Readonly<Record<string, string>>;
}

/** One slice of the pie. */
export interface PieSegment {
  /** Unique within the chart: the slice's `track` and what the click names. */
  readonly key: string;
  readonly label: string;
  /** Written after the label, `label · sublabel`. */
  readonly sublabel?: string;
  /** Where the sublabel leads; plain text without one. */
  readonly link?: PieLink;
  /** Its size. Zero, a negative or a value that is not a number draws no slice. */
  readonly value: number;
  /** Its colour; without one, the next colour of the palette by its place. */
  readonly colour?: PieColour;
  /** Whether a click on it is emitted. True when absent. */
  readonly clickable?: boolean;
}

/** A slice placed on the pie. */
export interface PlacedSegment {
  readonly segment: PieSegment;
  /** The SVG path, in a `-1 -1 2 2` view box; empty for a slice of no size. */
  readonly path: string;
  /** Its share of the total, 0..1. */
  readonly share: number;
  /** The share as text: `42.5%`, `<0.1%`. */
  readonly percent: string;
  /** The value as text. */
  readonly value: string;
  readonly colour: PieColour;
  /** `label · sublabel: value (percent)`: the tooltip and the accessible name. */
  readonly title: string;
}

/** The pie's geometry and its words. */
export interface PieGeometry {
  readonly slices: readonly PlacedSegment[];
  readonly total: number;
  /** The chart in words, for a reader who cannot see it. */
  readonly summary: string;
}

/** The palette in order; `faint` is left for a remainder such as "other". */
export const PIE_PALETTE: readonly PieColour[] = [
  'accent',
  'success',
  'warning',
  'special',
  'danger',
  'annotation',
  'number',
  'muted',
];

/** The fill of each colour, written out in full so Tailwind finds them. */
const FILLS: Readonly<Record<PieColour, string>> = {
  accent: 'fill-accent',
  success: 'fill-success',
  warning: 'fill-warning-fill',
  special: 'fill-special',
  danger: 'fill-danger',
  annotation: 'fill-code-annotation',
  number: 'fill-code-number',
  muted: 'fill-accent-muted',
  faint: 'fill-fg-faint',
};

/** The swatch of each colour in the legend. */
const SWATCHES: Readonly<Record<PieColour, string>> = {
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning-fill',
  special: 'bg-special',
  danger: 'bg-danger',
  annotation: 'bg-code-annotation',
  number: 'bg-code-number',
  muted: 'bg-accent-muted',
  faint: 'bg-fg-faint',
};

/** The hole's radius, against the outer radius of 1. */
const INNER = 0.58;

/** A share as text: one decimal, `<0.1%` for a sliver, never `0%` for a slice that has a size. */
export function percentText(share: number): string {
  if (!Number.isFinite(share) || share <= 0) return '0%';
  if (share < 0.001) return '<0.1%';
  return `${Number((share * 100).toFixed(1))}%`;
}

/** A plain value: six significant digits. */
export function plainPieValue(value: number): string {
  return Number.isFinite(value) ? String(Number(value.toPrecision(6))) : '—';
}

/** A point on the circle of `radius`, `turns` clockwise from the top. */
function at(turns: number, radius: number): string {
  const angle = 2 * Math.PI * turns;
  const x = Number((radius * Math.sin(angle)).toFixed(4));
  const y = Number((-radius * Math.cos(angle)).toFixed(4));
  return `${x} ${y}`;
}

/**
 * The path of a ring slice from `start` to `end` (in turns, clockwise from the top). A whole ring
 * is two half arcs each way, since one arc cannot end where it starts.
 */
export function slicePath(start: number, end: number): string {
  if (end - start >= 1 - 1e-9) {
    return (
      `M ${at(0, 1)} A 1 1 0 1 1 ${at(0.5, 1)} A 1 1 0 1 1 ${at(0, 1)} ` +
      `M ${at(0, INNER)} A ${INNER} ${INNER} 0 1 0 ${at(0.5, INNER)} ` +
      `A ${INNER} ${INNER} 0 1 0 ${at(0, INNER)} Z`
    );
  }
  const large = end - start > 0.5 ? 1 : 0;
  return (
    `M ${at(start, 1)} A 1 1 0 ${large} 1 ${at(end, 1)} ` +
    `L ${at(end, INNER)} A ${INNER} ${INNER} 0 ${large} 0 ${at(start, INNER)} Z`
  );
}

/**
 * Where each slice goes (pure, so the spec asserts it directly). Slices go clockwise from the top
 * in the order given. A slice of no size (zero, negative, not a number) keeps its place in the
 * legend at 0% but draws nothing. A colour not given is the palette's next by the slice's place.
 */
export function pieGeometry(
  segments: readonly PieSegment[],
  formatValue: (value: number) => string = plainPieValue,
): PieGeometry {
  const sizeOf = (segment: PieSegment) =>
    Number.isFinite(segment.value) && segment.value > 0 ? segment.value : 0;
  const total = segments.reduce((sum, segment) => sum + sizeOf(segment), 0);
  let turned = 0;
  const slices = segments.map((segment, index): PlacedSegment => {
    const size = sizeOf(segment);
    const share = total > 0 ? size / total : 0;
    const path = share > 0 ? slicePath(turned, turned + share) : '';
    turned += share;
    const percent = percentText(share);
    const value = formatValue(segment.value);
    const name = segment.sublabel ? `${segment.label} · ${segment.sublabel}` : segment.label;
    return {
      segment,
      path,
      share,
      percent,
      value,
      colour: segment.colour ?? PIE_PALETTE[index % PIE_PALETTE.length],
      title: `${name}: ${value} (${percent})`,
    };
  });
  const summary =
    total > 0
      ? `${slices.length} slice${slices.length === 1 ? '' : 's'}, total ${formatValue(total)}: ` +
        slices.map((slice) => slice.title).join('; ')
      : 'nothing to draw';
  return { slices, total, summary };
}

/**
 * A pie chart (a ring, with the total in its hole), in SVG, with no chart library (qits-4269).
 * It knows nothing about what it shows.
 *
 * ```html
 * <ui-pie-chart label="storage" [segments]="slices" [formatValue]="fmt" (segmentClick)="open($event)" />
 * ```
 *
 * The ring and a legend sit side by side, and the legend wraps below on a narrow box. Each legend
 * row is the slice's swatch, label (with its sublabel, a link where the slice has one), value and
 * share. A clickable slice's label is a button, so it takes the keyboard focus and Enter; the ring's
 * slices take the mouse and carry their title as a tooltip. Hovering or focusing either one
 * lights the slice up and dims the rest. Every colour is a theme token, so it follows light and
 * dark. The ring is one `role="img"` labelled with its {@link PieGeometry.summary}. Geometry is
 * {@link pieGeometry}'s.
 */
@Component({
  selector: 'ui-pie-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsExit],
  host: { class: 'block' },
  template: `
    <div class="flex flex-wrap items-start gap-4">
      <figure
        class="relative m-0 shrink-0"
        [style.width.px]="size()"
        [style.height.px]="size()"
        role="img"
        [attr.aria-label]="label() + ': ' + geometry().summary"
      >
        <svg class="block h-full w-full" viewBox="-1.02 -1.02 2.04 2.04" aria-hidden="true">
          @if (geometry().total <= 0) {
            <circle r="0.79" class="fill-none stroke-line" stroke-width="0.42" data-empty-ring />
          }
          @for (slice of geometry().slices; track slice.segment.key) {
            @if (slice.path) {
              <path
                [attr.d]="slice.path"
                fill-rule="evenodd"
                [class]="fills[slice.colour] + ' stroke-surface transition-opacity'"
                [class.cursor-pointer]="clickable(slice.segment)"
                [style.opacity]="dimmed(slice.segment) ? 0.35 : 1"
                stroke-width="0.015"
                (click)="pick(slice.segment)"
                (mouseenter)="active.set(slice.segment.key)"
                (mouseleave)="active.set(undefined)"
                [attr.data-slice]="slice.segment.key"
              >
                <title>{{ slice.title }}</title>
              </path>
            }
          }
        </svg>
        <span
          class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center leading-tight"
          aria-hidden="true"
        >
          <span class="font-mono text-sm font-semibold text-fg tabular-nums" data-total>{{
            geometry().total > 0 ? formatValue()(geometry().total) : empty()
          }}</span>
          @if (geometry().total > 0 && centre()) {
            <span class="text-[0.6875rem] text-fg-muted">{{ centre() }}</span>
          }
        </span>
      </figure>
      <ul class="m-0 flex min-w-64 flex-1 list-none flex-col gap-1 p-0" [attr.aria-label]="label()">
        @for (slice of geometry().slices; track slice.segment.key) {
          <li
            class="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-baseline gap-x-2 rounded px-1 text-xs"
            [class.bg-surface-muted]="active() === slice.segment.key"
            (mouseenter)="active.set(slice.segment.key)"
            (mouseleave)="active.set(undefined)"
            [attr.data-legend]="slice.segment.key"
          >
            <span
              class="inline-block size-2.5 self-center rounded-sm"
              [class]="swatches[slice.colour]"
              aria-hidden="true"
            ></span>
            <span
              class="min-w-0 font-mono [overflow-wrap:anywhere] text-fg-soft"
              [attr.title]="slice.title"
            >
              @if (clickable(slice.segment)) {
                <button
                  type="button"
                  class="cursor-pointer border-0 bg-transparent p-0 text-left font-mono text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus-ring"
                  [attr.aria-label]="slice.title"
                  (click)="pick(slice.segment)"
                  (focus)="active.set(slice.segment.key)"
                  (blur)="active.set(undefined)"
                  data-pick
                >
                  {{ slice.segment.label }}
                </button>
              } @else {
                <span>{{ slice.segment.label }}</span>
              }
              @if (slice.segment.sublabel) {
                <span class="text-fg-muted"> · </span>
                @if (slice.segment.link; as link) {
                  <a
                    class="text-fg-muted underline hover:text-accent"
                    [qitsExit]="link.exit"
                    [exitParams]="link.params"
                    data-sublabel
                    >{{ slice.segment.sublabel }}</a
                  >
                } @else {
                  <span class="text-fg-muted" data-sublabel>{{ slice.segment.sublabel }}</span>
                }
              }
            </span>
            <span
              class="font-mono font-semibold whitespace-nowrap text-fg tabular-nums"
              data-value
              >{{ slice.value }}</span
            >
            <span
              class="w-12 text-right font-mono whitespace-nowrap text-fg-muted tabular-nums"
              data-percent
              >{{ slice.percent }}</span
            >
          </li>
        }
      </ul>
    </div>
  `,
})
export class PieChart {
  /** What the chart shows, the start of its accessible name: `storage by database`. */
  readonly label = input.required<string>();
  readonly segments = input.required<readonly PieSegment[]>();
  /** How a value is written in the legend, the tooltip and the hole. */
  readonly formatValue = input<(value: number) => string>(plainPieValue);
  /** The word under the total in the hole: `total`. Empty shows none. */
  readonly centre = input('total');
  /** What the hole says when nothing has a size. */
  readonly empty = input('no data');
  /** The ring's width and height in pixels. */
  readonly size = input(160);

  /** A click (or Enter) on a clickable slice. */
  readonly segmentClick = output<PieSegment>();

  protected readonly fills = FILLS;
  protected readonly swatches = SWATCHES;

  /** The slice under the pointer or the focus, which the others dim for. */
  protected readonly active = signal<string | undefined>(undefined);

  protected readonly geometry = computed(() => pieGeometry(this.segments(), this.formatValue()));

  protected clickable(segment: PieSegment): boolean {
    return segment.clickable !== false;
  }

  protected dimmed(segment: PieSegment): boolean {
    const active = this.active();
    return active !== undefined && active !== segment.key;
  }

  protected pick(segment: PieSegment): void {
    if (this.clickable(segment)) this.segmentClick.emit(segment);
  }
}
