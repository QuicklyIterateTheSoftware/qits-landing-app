import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { exit, outcomes } from '@qits/angular';
import { OTHER_KEY, type PieGroup, type PieView } from '$core/observability/metric-pie';
import { formatMetricValue } from '$core/observability/metric-series';
import { PieChart, percentText, type PieSegment } from '$ui/components/pie-chart/pie-chart';

/**
 * A metric drawn as a drill-down pie on the Metrics page (qits-4269), for a metric whose sender
 * declares `qits.chart=pie` (`core/observability/metric-pie.ts` does the grouping; this maps it
 * onto `ui-pie-chart`).
 *
 * On top, the trail back up ("all databases › qits_ci · qits-ci"): every step but the last is a
 * button that emits its drill; the last is where the view is. Below, the pie of the current level,
 * each slice its value written for the metric's unit and its share. A slice's application, where
 * its series name one, is its sublabel, a link to the repository that builds it when the project
 * holds that repository (`repositories`, application name → repository name;
 * `open-metric-application`). A slice of a level with a level below it emits the drill one deeper;
 * a slice of the last level leads nowhere. The "other" slice opens (and closes) the list of the
 * slices merged into it, as bars like the page's own; the list closes when the drill moves.
 */
@Component({
  selector: 'app-metric-pie',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PieChart],
  host: { class: 'block' },
  template: `
    <nav class="mb-2 text-xs" [attr.aria-label]="name() + ' levels'" data-crumbs>
      <ol class="m-0 flex list-none flex-wrap items-baseline gap-x-1 p-0">
        @for (crumb of view().crumbs; track $index; let last = $last) {
          <li class="flex items-baseline gap-x-1">
            @if (last) {
              <span class="font-mono font-semibold text-fg" aria-current="location" data-crumb>{{
                crumbText(crumb.label, crumb.application)
              }}</span>
            } @else {
              <button
                type="button"
                class="cursor-pointer border-0 bg-transparent p-0 font-mono text-accent hover:underline"
                (click)="drill.emit(crumb.drill)"
                data-crumb
              >
                {{ crumbText(crumb.label, crumb.application) }}
              </button>
              <span class="text-fg-faint" aria-hidden="true">›</span>
            }
          </li>
        }
      </ol>
    </nav>
    <p class="m-0 mb-2 text-xs text-fg-muted" data-level>
      by {{ view().level }}{{ view().last ? '' : ' · choose a slice to see it by ' + view().next }}
    </p>
    <ui-pie-chart
      [label]="name() + ' by ' + view().level"
      [segments]="segments()"
      [formatValue]="format()"
      (segmentClick)="pick($event)"
    />
    @if (otherOpen() && view().other.length) {
      <section class="mt-3" [attr.aria-label]="'Other ' + view().level + ' slices'" data-other>
        <div class="mb-1 flex items-center justify-between gap-2 text-xs">
          <span class="font-semibold text-fg-soft"
            >other: {{ view().other.length }} smaller slices</span
          >
          <button
            type="button"
            class="cursor-pointer rounded border-0 bg-surface-muted px-2 py-0.5 text-xs font-semibold text-fg-soft hover:bg-surface-active"
            (click)="otherOpen.set(false)"
          >
            Close
          </button>
        </div>
        <ul class="m-0 flex list-none flex-col gap-1.5 p-0" data-bars>
          @for (bar of view().other; track bar.key) {
            <li class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-2 text-xs" data-bar>
              <span class="min-w-0 truncate font-mono text-fg-soft" [attr.title]="title(bar)">
                @if (drillable(bar)) {
                  <button
                    type="button"
                    class="cursor-pointer border-0 bg-transparent p-0 font-mono text-accent hover:underline"
                    (click)="drill.emit([...view().drill, bar.key])"
                  >
                    {{ bar.label }}
                  </button>
                } @else {
                  {{ bar.label }}
                }
                @if (bar.application) {
                  <span class="text-fg-muted"> · {{ bar.application }}</span>
                }
              </span>
              <span class="font-mono font-semibold whitespace-nowrap text-fg tabular-nums"
                >{{ format()(bar.value) }}
                <span class="font-normal text-fg-muted">{{ share(bar) }}</span></span
              >
              <span
                class="col-span-2 block h-2.5 overflow-hidden rounded-sm border border-line bg-surface-muted"
                aria-hidden="true"
              >
                <span class="block h-full bg-accent" [style.width]="bar.width" data-fill></span>
              </span>
            </li>
          }
        </ul>
      </section>
    }
  `,
})
export class MetricPie {
  /** The metric's name: the start of the chart's and the trail's names. */
  readonly name = input.required<string>();
  /** The metric's unit, which every value is written for. */
  readonly unit = input('');
  /** What to draw at the current drill. */
  readonly view = input.required<PieView>();
  /** The repository that builds each application, by application name. */
  readonly repositories = input<ReadonlyMap<string, string>>(new Map());
  /** The open project's slug, which the repository link is under. */
  readonly slug = input<string>();

  /** The drill a slice or a step of the trail leads to. */
  readonly drill = output<readonly string[]>();

  /** Whether the "other" list is open; closed again when the drill moves. */
  protected readonly otherOpen = linkedSignal({
    source: () => this.view().drill.join('\u0000'),
    computation: () => false,
  });

  /** An application's repository page (qits-4269), a declared exit (epic qits-2000). */
  protected readonly opening = outcomes('open-metric-application', {
    repository: exit('projects/:slug/components/:repo'),
  });

  /** How a value is written: for the metric's unit. */
  protected readonly format = computed(() => {
    const unit = this.unit() || undefined;
    return (value: number) => formatMetricValue(value, unit);
  });

  protected readonly segments = computed((): PieSegment[] => {
    const view = this.view();
    const slug = this.slug();
    return view.slices.map((group) => {
      const repository = group.application ? this.repositories().get(group.application) : undefined;
      return {
        key: group.key,
        label: group.label,
        value: group.value,
        ...(group.application ? { sublabel: group.application } : {}),
        ...(repository && slug
          ? { link: { exit: this.opening.repository, params: { slug, repo: repository } } }
          : {}),
        ...(group.key === OTHER_KEY ? { colour: 'faint' as const } : {}),
        clickable: group.key === OTHER_KEY || this.drillable(group),
      };
    });
  });

  /** Whether a slice leads one level deeper: not on the last level, and not the series lacking it. */
  protected drillable(group: PieGroup): boolean {
    return !this.view().last && group.key !== '' && group.key !== OTHER_KEY;
  }

  protected crumbText(label: string, application: string): string {
    return application ? `${label} · ${application}` : label;
  }

  protected title(bar: PieGroup): string {
    return `${this.crumbText(bar.label, bar.application)}: ${this.format()(bar.value)} (${this.share(bar)})`;
  }

  /** A merged slice's share of the whole level. */
  protected share(bar: PieGroup): string {
    const total = this.view().total;
    return percentText(total > 0 ? bar.value / total : 0);
  }

  protected pick(segment: PieSegment): void {
    if (segment.key === OTHER_KEY) {
      this.otherOpen.update((open) => !open);
      return;
    }
    this.drill.emit([...this.view().drill, segment.key]);
  }
}
