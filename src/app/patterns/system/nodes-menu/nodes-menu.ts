import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  PLATFORM_ID,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { QitsApiError, QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { PageVisibility } from '$core/events/page-visibility';
import { pollWhile } from '$core/events/poll-while';
import { loadState } from '$core/resources/load-state';
import { answerAge } from '$core/nodes/answer-age';
import { NODE_RESOURCES_POLL_MS, resourcesView, staleLabel } from '$core/nodes/node-resources';
import { busiestCpu, useBars, useTone, type UseBar, type UseTone } from '$core/nodes/node-use';
import type { NodeResourcesEntry } from '$core/nodes/nodes.consumes';
import { NODE_RESOURCES } from '$core/nodes/nodes.operations';
import { Dropdown } from '$ui/components/dropdown/dropdown';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** A bar's fill, by how full it is; written out in full so Tailwind finds them. */
const FILL: Record<UseTone, string> = {
  calm: 'bg-accent',
  warning: 'bg-warning',
  danger: 'bg-danger',
};

/** The ring's stroke, by the same tones. */
const RING: Record<UseTone, string> = {
  calm: 'text-accent',
  warning: 'text-warning',
  danger: 'text-danger',
};

/** The ring's circumference (r = 15 in a 36 x 36 box). */
const RING_LENGTH = 2 * Math.PI * 15;

/** One bar of a machine's row. */
type Bar = UseBar & { readonly fill: string };

/**
 * The top bar's nodes menu (qits-3963): how busy each machine of the platform is, so a person sees it
 * at a glance. Always shown: the nodes are the platform's, not a project's. A person reads "Machines"
 * (qits-5015), as "Nodes" names the private network's pages in the same heading.
 *
 * The icon carries a ring filled to the busiest machine's CPU share, calm, warning from 70 %, danger
 * from 90 %; none while no machine's share is known. It is the share over the last 30 s where the
 * agent sends it (`steadyCpu`), so a short burst does not fill the ring. The panel has a row for each machine: its name,
 * a dot that is green while its values are current, and a bar each for CPU, segmented memory (with
 * per-system container reservations, host usage, free headroom and OS reserve) and its fullest file
 * system (`useBars`). Values that are out of date say since when, and do not count for the ring; a
 * machine without values says so and has no bars.
 *
 * It reads nodes-control alone (qits-5959), and not the targets of qits-system: one call has every
 * node once (`NODE_RESOURCES`), from the start and in the browser only, since the icon shows the
 * figures closed.
 *
 * Staleness (qits-1270): the agents send their values every 15 s and no event tells of them, so while
 * the page is visible they are read again as often (`pollWhile`, `NODE_RESOURCES_POLL_MS`), one request
 * at a time, and at once when the tab is shown again. A read again that fails leaves the last figures,
 * and the panel says so; the next one may answer. A 403 ends it, until the menu is opened again. The
 * last values grow old meanwhile (`answerAge`): after a minute without an answer no dot is green.
 */
@Component({
  selector: 'app-nodes-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dropdown, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'inline-flex' },
  template: `
    <ui-dropdown
      label="Machines"
      panelLabel="Machines and their use"
      panelId="nodes-menu"
      panelClass="w-[26rem] rounded-xl border border-line bg-surface shadow-lg"
      (opened)="opened()"
    >
      <!-- The ring is drawn from the use, so the icon carries its mark (qits-4747). -->
      <span
        dropdown-trigger
        class="relative inline-flex size-9 items-center justify-center"
        [qitsEntityList]="usage"
        [fieldOf]="nodes()"
        [qitsField]="{ derived: [] }"
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          class="size-5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <rect x="4" y="4" width="16" height="6" rx="1.5" />
          <rect x="4" y="14" width="16" height="6" rx="1.5" />
          <path d="M8 7h.01M8 17h.01M12 7h4M12 17h4" />
        </svg>
        @if (busiest() !== null) {
          <svg
            viewBox="0 0 36 36"
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 size-9 -rotate-90"
            data-testid="nodes-ring"
            [attr.data-busiest]="busiest()"
          >
            <circle cx="18" cy="18" r="15" fill="none" class="stroke-line" stroke-width="2" />
            <circle
              cx="18"
              cy="18"
              r="15"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              [class]="ringTone()"
              [attr.stroke-dasharray]="ringLength"
              [attr.stroke-dashoffset]="ringOffset()"
            />
          </svg>
        }
      </span>
      <div dropdown-panel [qitsEntityList]="usage">
        <div class="flex flex-col gap-0.5 border-b border-line-subtle px-3 py-2">
          <div class="flex items-baseline justify-between text-sm">
            <span class="font-semibold text-fg">Machines</span>
            @if (busiest() !== null) {
              <span
                class="text-[0.6875rem] text-fg-muted tabular-nums"
                [fieldOf]="nodes()"
                [qitsField]="{ derived: [] }"
                >busiest CPU {{ busiest() }}%</span
              >
            }
          </div>
          @if (usage.reloadError() !== undefined) {
            <p
              role="status"
              class="m-0 text-[0.6875rem] leading-4 text-fg-muted"
              data-testid="nodes-stale"
            >
              The last update did not arrive.
            </p>
          }
        </div>
        <ui-spinner [state]="state()" class="min-h-16">
          <ul class="m-0 max-h-[28rem] list-none overflow-y-auto p-0">
            @for (node of nodes(); track node.target) {
              <li
                class="flex flex-col gap-1.5 border-b border-line-subtle px-3 py-2 last:border-b-0"
                data-testid="node-row"
                [qitsEntity]="node"
                entityKey="target"
              >
                @let old = note(node);
                <div class="flex items-center justify-between gap-2">
                  <span class="flex min-w-0 items-center gap-2">
                    <span
                      class="size-2 shrink-0 rounded-full"
                      [class]="old ? 'bg-fg-faint' : 'bg-success'"
                      aria-hidden="true"
                      [fieldOf]="node"
                      [qitsField]="{ derived: ['state'] }"
                    ></span>
                    <span
                      class="truncate text-sm font-semibold text-fg"
                      [fieldOf]="node"
                      qitsField="target"
                      >{{ node.target }}</span
                    >
                  </span>
                  @if (old) {
                    <span
                      class="shrink-0 text-[0.6875rem] text-fg-muted"
                      data-testid="node-note"
                      [fieldOf]="node"
                      [qitsField]="{ derived: ['state', 'ageSeconds'] }"
                      >{{ old }}</span
                    >
                  }
                </div>
                @for (bar of bars(node); track bar.label) {
                  <div
                    class="grid grid-cols-[4rem_1fr] gap-x-2 text-[0.6875rem] leading-4"
                    [class.items-start]="bar.memory"
                    [class.items-center]="!bar.memory"
                    [fieldOf]="node"
                    [qitsField]="{ derived: bar.fields }"
                  >
                    <span class="text-fg-muted">{{ bar.label }}</span>
                    @if (bar.memory; as mem) {
                      <span class="flex min-w-0 flex-col gap-1" [attr.title]="bar.title">
                        <span
                          class="mt-1 flex h-2 overflow-hidden rounded-full bg-surface-muted"
                          role="meter"
                          aria-valuemin="0"
                          aria-valuemax="100"
                          [attr.aria-label]="node.target + ' ' + bar.label"
                          [attr.aria-valuenow]="bar.percent"
                          [attr.aria-valuetext]="bar.valueText"
                          data-testid="memory-bar"
                        >
                          @for (segment of mem.segments; track segment.key; let last = $last) {
                            @if (segment.kind === 'consumer') {
                              <span
                                class="relative flex h-full min-w-0"
                                [class]="
                                  segment.softClass + (last ? '' : ' border-r border-surface/70')
                                "
                                [style.width.%]="segment.widthPercent"
                                [attr.data-memory-segment]="segment.key"
                              >
                                @if (segment.usedPercent > 0) {
                                  <span
                                    class="block h-full"
                                    [class]="segment.solidClass"
                                    [style.width.%]="segment.usedPercent"
                                    data-memory-used
                                  ></span>
                                }
                              </span>
                            } @else {
                              <span
                                class="block h-full min-w-0"
                                [class]="
                                  segment.solidClass + (last ? '' : ' border-r border-surface/70')
                                "
                                [style.width.%]="segment.widthPercent"
                                [attr.data-memory-segment]="segment.key"
                              ></span>
                            }
                          }
                          @if (mem.reservePercent > 0) {
                            <span
                              class="ml-auto block h-full min-w-0 border-l border-line-strong bg-surface-active"
                              [style.width.%]="mem.reservePercent"
                              data-memory-reserve
                            ></span>
                          }
                        </span>
                        <span class="text-fg-soft tabular-nums" data-testid="memory-summary">
                          {{ mem.usedSummary
                          }}<span [class]="mem.overcommitted ? 'font-medium text-danger' : ''">{{
                            mem.freeSummary
                          }}</span>
                        </span>
                        @if (mem.legend.length > 0) {
                          <span
                            class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[0.625rem] leading-3.5 text-fg-muted tabular-nums"
                            data-testid="memory-legend"
                          >
                            @for (item of mem.legend; track item.key) {
                              <span
                                class="inline-flex items-center gap-1"
                                [attr.data-memory-legend]="item.key"
                              >
                                <span
                                  class="inline-block size-2 shrink-0 rounded-[2px]"
                                  [class]="item.swatchClass"
                                  aria-hidden="true"
                                ></span>
                                <span>{{ item.text }}</span>
                              </span>
                            }
                          </span>
                        }
                      </span>
                    } @else {
                      <span class="flex min-w-0 flex-col gap-0.5" [attr.title]="bar.title">
                        <span
                          class="block h-1.5 overflow-hidden rounded-full bg-surface-muted"
                          role="meter"
                          aria-valuemin="0"
                          aria-valuemax="100"
                          [attr.aria-label]="node.target + ' ' + bar.label"
                          [attr.aria-valuenow]="bar.percent"
                          [attr.aria-valuetext]="bar.valueText"
                        >
                          <span
                            class="block h-full rounded-full"
                            [class]="bar.fill"
                            [style.width.%]="bar.percent ?? 0"
                          ></span>
                        </span>
                        <span class="text-fg-soft tabular-nums">{{ bar.text }}</span>
                      </span>
                    }
                  </div>
                }
              </li>
            }
          </ul>
          <p
            class="m-0 px-3 py-4 text-center text-sm text-fg-muted"
            [class.hidden]="state() !== 'loaded' || nodes().length > 0"
          >
            No nodes
          </p>
        </ui-spinner>
      </div>
    </ui-dropdown>
  `,
})
export class NodesMenu {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Every node's values, read from the start in the browser, and again while the page is visible. */
  protected readonly usage = qitsResource(NODE_RESOURCES, () => (this.browser ? {} : undefined), {
    showsReloadError: true,
  });

  /** Whether the viewer's roles may not read them: they are not asked for again by themselves. */
  private readonly refused = computed(() => {
    const error = this.usage.status() === 'error' ? this.usage.error() : this.usage.reloadError();
    return error instanceof QitsApiError && error.status === 403;
  });

  protected readonly ringLength = RING_LENGTH;

  /** The nodes in nodes-control's order; none until it answered, and after a failure. */
  protected readonly nodes = computed((): readonly NodeResourcesEntry[] =>
    this.usage.hasValue() ? (this.usage.value() ?? []) : [],
  );

  protected readonly state = computed((): LoadState => loadState(this.usage));

  /** How long ago the last answer came: its values turn out of date when no newer one does. */
  private readonly age = answerAge(() => (this.usage.hasValue() ? this.usage.value() : undefined));

  /** The busiest machine's CPU share; null while none is known. */
  protected readonly busiest = computed(() =>
    busiestCpu(this.nodes().map((node) => resourcesView(node, this.age.passed()))),
  );

  protected readonly ringTone = computed(() => RING[useTone(this.busiest())]);

  protected readonly ringOffset = computed(
    () => RING_LENGTH * (1 - Math.max(0, Math.min(100, this.busiest() ?? 0)) / 100),
  );

  constructor() {
    pollWhile({
      active: () => true,
      everyMs: NODE_RESOURCES_POLL_MS,
      refresh: () => this.readAgain(),
    });
    inject(PageVisibility)
      .shown.pipe(takeUntilDestroyed())
      .subscribe(() => this.readAgain());
  }

  /**
   * The values again, one request at a time: a slow answer is waited for, not asked for again. The
   * age of the last ones is counted all the same, so they do not stay current without an answer.
   */
  private readAgain(): void {
    this.age.count();
    if (!this.refused() && !this.usage.isLoading()) this.usage.reload();
  }

  /** On each opening: a failed or refused read again. */
  protected opened(): void {
    untracked(() => {
      if (this.usage.status() === 'error' || this.refused()) this.usage.reload();
    });
  }

  /** What to say of values that are old or missing; null for current ones. */
  protected note(node: NodeResourcesEntry): string | null {
    return node.state === 'missing'
      ? 'nothing received yet'
      : staleLabel(resourcesView(node, this.age.passed()));
  }

  protected bars(node: NodeResourcesEntry): readonly Bar[] {
    return useBars(node).map((bar) => ({ ...bar, fill: FILL[useTone(bar.percent)] }));
  }
}
