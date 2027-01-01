import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { formatBytes } from '$core/artifacts/artifact-listings';
import { readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import { mayNameRequest } from '$core/projects/release-request-events';
import { followStepEnds } from '$core/release/live-reads';
import { followRequest } from '$core/release/release-live';
import { RELEASE_STEP_EVENTS } from '$core/release/release-step-events';
import {
  formatInstant,
  formatRelativeTime,
  shortShaOrNone,
} from '$core/release-requests/release-request-model';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import { readAddressOf, sameAddress } from '$core/release-requests/release-request-writes';
import {
  categorySummaries,
  comparedSizeBaseline,
  effectiveMetric,
  entriesToTreemapItems,
  entryRows,
  filesToTreemapItems,
  filterAndSortEntries,
  groupEntryInputs,
  groupsToTreemapItems,
  hasCompressedSizes,
  metricBytes,
  nothingToCompareSizes,
  squarifyTreemap,
  totalSizeDelta,
  type SizeEntryRow,
  type SizeMetric,
  type SizeSortColumn,
  type SortDirection,
  type TreemapItem,
  type TreemapTone,
} from '$core/release-requests/size-report';
import { SIZE_REPORT } from '$core/release-requests/size-report.operations';
import { buildRuns } from '$core/release-requests/test-report';
import { loadState } from '$core/resources/load-state';
import { ReleasedVersion } from '$patterns/release-requests/released-version/released-version';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

const TILE_CLASSES: Readonly<Record<TreemapTone, string>> = {
  accent: 'border-accent-line bg-accent-soft text-fg',
  special: 'border-special-line bg-special-soft text-fg',
  success: 'border-success-line bg-success-soft text-fg',
  warning: 'border-warning-line bg-warning-soft text-fg',
  danger: 'border-danger-line bg-danger-soft text-fg',
  muted: 'border-line-strong bg-surface-muted text-fg',
};

const SWATCH_CLASSES: Readonly<Record<TreemapTone, string>> = {
  accent: 'bg-accent',
  special: 'bg-special',
  success: 'bg-success',
  warning: 'bg-warning-fill',
  danger: 'bg-danger',
  muted: 'bg-fg-muted',
};

const DELTA_CLASSES = {
  worse: 'text-danger',
  better: 'text-success',
  none: 'text-fg-muted',
} as const;

/**
 * Build output sizes on a release request's Reports tab (qits-6145): total & per-category KPIs,
 * signed deltas against the newest released version, Raw/Gzip toggle, zero-dependency interactive
 * squarified treemap with hover/focus readout and drill-down into contributing modules, and a
 * sortable/filterable breakdown table. Producer-agnostic across Angular esbuild, Go binaries, and
 * future ecosystems. Information only, never a gate.
 *
 * Staleness (qits-5566): read again when a step of the request ended, as its live stream tells, or,
 * without a stream, after `RELEASE_STEP_EVENTS`.
 *
 * Marks (qits-2141): every rendered datum sits inside `[qitsEntityList]="sizeReport"` with
 * `[fieldOf]="answer"` and `[qitsField]`.
 */
@Component({
  selector: 'app-release-sizes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, EmptyText, LoadFailure, QitsEntityList, QitsField, ReleasedVersion, Spinner],
  host: { class: 'block' },
  template: `
    <section
      class="rounded-md border border-line bg-surface px-3 py-2"
      aria-labelledby="release-sizes"
      [qitsEntityList]="sizeReport"
      data-release-sizes
    >
      <div class="mb-1 flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-baseline gap-2">
          <h2 id="release-sizes" class="m-0 text-base font-semibold">Build sizes</h2>
          @if (answer(); as answer) {
            @if (answer.producer; as producer) {
              <span
                class="rounded border border-line bg-surface-subtle px-1.5 py-0.5 font-mono text-xs text-fg-muted"
                [fieldOf]="answer"
                [qitsField]="marks.producer"
                data-producer
                >{{ producer }}</span
              >
            }
          }
        </div>
        @if (answer(); as answer) {
          @if (hasCompressed() && answer.totals) {
            <div
              class="inline-flex rounded-md border border-line bg-surface-subtle p-0.5 text-xs"
              role="group"
              aria-label="Size metric"
              data-metric-toggle
            >
              <button
                type="button"
                class="cursor-pointer rounded px-2 py-0.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring"
                [class]="
                  metric() === 'raw'
                    ? 'bg-accent text-fg-on-accent'
                    : 'bg-transparent text-fg-soft hover:text-fg'
                "
                [attr.aria-pressed]="metric() === 'raw'"
                (click)="setMetric('raw')"
                data-metric="raw"
              >
                Raw
              </button>
              <button
                type="button"
                class="cursor-pointer rounded px-2 py-0.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring"
                [class]="
                  metric() === 'compressed'
                    ? 'bg-accent text-fg-on-accent'
                    : 'bg-transparent text-fg-soft hover:text-fg'
                "
                [attr.aria-pressed]="metric() === 'compressed'"
                (click)="setMetric('compressed')"
                data-metric="compressed"
              >
                Gzip
              </button>
            </div>
          }
        }
      </div>

      <ui-load-failure
        message="This request’s build sizes could not be read."
        [class.hidden]="state() !== 'error'"
        (retry)="sizeReport.reload()"
      />
      <ui-spinner [state]="state()" class="min-h-8" [class.hidden]="state() === 'error'">
        @if (answer(); as answer) {
          @if (answer.report; as shown) {
            <p class="mt-0 mb-2 flex flex-wrap items-baseline gap-x-2 text-sm text-fg-soft">
              @if (shown.outdated) {
                <ui-chip
                  label="OUTDATED"
                  tone="waiting"
                  [fieldOf]="answer"
                  [qitsField]="marks.report"
                  data-sizes-outdated
                />
              }
              <span
                >of commit
                <span
                  class="font-mono text-fg"
                  [title]="shown.sha"
                  [fieldOf]="answer"
                  [qitsField]="marks.report"
                  >{{ short(shown.sha) }}</span
                ></span
              >
              <span
                class="text-xs text-fg-muted"
                [title]="instant(shown.storedAt)"
                [fieldOf]="answer"
                [qitsField]="marks.report"
                >{{ ago(shown.storedAt) }}</span
              >
            </p>
            @if (shown.outdated) {
              <p
                class="mt-0 mb-2 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm break-words"
                role="status"
                [fieldOf]="answer"
                [qitsField]="marks.report"
                data-sizes-outdated-note
              >
                These build sizes are from an earlier commit (<span
                  class="font-mono"
                  [title]="shown.sha"
                  >{{ short(shown.sha) }}</span
                >).
                {{
                  building()
                    ? 'The build is running. Its size report takes the place of this one.'
                    : 'They stay until a build stores a newer report.'
                }}
              </p>
            }
          }

          @if (answer.state === 'NO_REPORT') {
            <p
              uiEmptyText
              class="m-0 py-2 text-sm text-fg-muted"
              [fieldOf]="answer"
              [qitsField]="marks.state"
              data-no-sizes
            >
              {{
                building()
                  ? 'No build sizes yet: the build is running, and its report is here when it ends.'
                  : 'No build sizes yet: no build of this request has stored a report.'
              }}
            </p>
          } @else if (answer.state === 'NO_SIZES') {
            <p
              uiEmptyText
              class="m-0 py-2 text-sm text-fg-muted"
              [fieldOf]="answer"
              [qitsField]="marks.state"
              data-no-sizes
            >
              The build report recorded no build size data.
            </p>
          } @else {
            @if (answer.totals; as totals) {
              <div class="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" data-size-kpis>
                <div
                  class="rounded border border-line bg-surface-subtle px-2.5 py-2"
                  [fieldOf]="answer"
                  [qitsField]="marks.totals"
                  data-kpi-total
                >
                  <div class="text-xs text-fg-muted">
                    Total ({{ metric() === 'compressed' ? 'gzip' : 'raw' }})
                  </div>
                  <div class="mt-0.5 font-mono text-base font-semibold text-fg tabular-nums">
                    {{ activeTotalBytes() !== null ? bytes(activeTotalBytes()!) : '—' }}
                  </div>
                  @if (metric() === 'compressed') {
                    <div class="font-mono text-xs text-fg-muted tabular-nums">
                      {{ bytes(totals.rawBytes) }} raw
                    </div>
                  } @else if (hasCompressed() && totals.compressedBytes !== null) {
                    <div class="font-mono text-xs text-fg-muted tabular-nums">
                      {{ bytes(totals.compressedBytes) }} gzip
                    </div>
                  }
                  @if (totalDelta(); as delta) {
                    <div
                      class="mt-0.5 font-mono text-xs font-medium tabular-nums"
                      [class]="deltaClasses[delta.tone]"
                      data-total-delta
                    >
                      {{ delta.text }}
                    </div>
                  }
                </div>

                @for (cat of categories(); track cat.category) {
                  <div
                    class="rounded border border-line bg-surface-subtle px-2.5 py-2"
                    [fieldOf]="answer"
                    [qitsField]="marks.categories"
                    [attr.data-kpi-category]="cat.category"
                  >
                    <div class="flex items-center gap-1.5 text-xs text-fg-muted">
                      <span
                        class="inline-block size-2 shrink-0 rounded-xs"
                        [class]="swatchClasses[cat.tone]"
                        aria-hidden="true"
                      ></span>
                      <span class="truncate">{{ cat.label }}</span>
                      <span class="ml-auto font-mono tabular-nums">{{ cat.shareText }}</span>
                    </div>
                    <div class="mt-0.5 font-mono text-base font-semibold text-fg tabular-nums">
                      {{ cat.value !== null ? bytes(cat.value) : '—' }}
                    </div>
                    @if (cat.value === null) {
                      <div class="font-mono text-xs text-fg-muted tabular-nums">
                        {{ bytes(cat.rawBytes) }} raw
                      </div>
                    }
                    <div class="text-xs text-fg-muted">
                      {{ cat.count }} {{ cat.count === 1 ? 'output' : 'outputs' }}
                    </div>
                    @if (cat.delta; as delta) {
                      <div
                        class="mt-0.5 font-mono text-xs font-medium tabular-nums"
                        [class]="deltaClasses[delta.tone]"
                      >
                        {{ delta.text }}
                      </div>
                    }
                  </div>
                }
              </div>
            }

            <p
              class="mt-0 mb-3 text-xs text-fg-soft"
              [fieldOf]="answer"
              [qitsField]="marks.baseline"
              data-baseline
            >
              @if (baseline(); as released) {
                Compared with the newest released version,
                <app-released-version
                  [version]="released.version"
                  [repoName]="request().repoName"
                  [slug]="slug()"
                  [repo]="repo()"
                />.
              } @else {
                {{ nothingToCompare() }}
              }
            </p>

            @if (answer.state === 'PRUNED') {
              <p
                class="m-0 rounded-md border border-line bg-surface-subtle px-3 py-2 text-sm text-fg-soft"
                [fieldOf]="answer"
                [qitsField]="marks.state"
                data-sizes-pruned
              >
                The full output and module breakdown was pruned; only durable totals and category
                summaries are kept.
              </p>
            } @else if (allEntries().length > 0) {
              <!-- Interactive squarified treemap -->
              <div class="mb-4" [fieldOf]="answer" [qitsField]="marks.entries" data-treemap-section>
                <div class="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <nav
                    class="flex flex-wrap items-center gap-1"
                    aria-label="Size breakdown breadcrumbs"
                    data-treemap-breadcrumbs
                  >
                    <button
                      type="button"
                      class="cursor-pointer rounded border-0 bg-transparent px-1 py-0.5 text-xs focus-visible:outline-2 focus-visible:outline-focus-ring"
                      [class]="
                        !drilledEntry() ? 'font-semibold text-fg' : 'text-accent hover:underline'
                      "
                      [attr.aria-pressed]="!drilledEntry()"
                      (click)="drillToRoot()"
                      data-crumb="root"
                    >
                      All outputs
                    </button>
                    @if (drilledEntry(); as entry) {
                      <span class="text-fg-muted" aria-hidden="true">/</span>
                      <button
                        type="button"
                        class="cursor-pointer rounded border-0 bg-transparent px-1 py-0.5 font-mono text-xs focus-visible:outline-2 focus-visible:outline-focus-ring"
                        [class]="
                          !drilledGroupSummary()
                            ? 'font-semibold text-fg'
                            : 'text-accent hover:underline'
                        "
                        [attr.aria-pressed]="!drilledGroupSummary()"
                        (click)="drillToEntry(entry.key)"
                        data-crumb="entry"
                      >
                        {{ entry.name }}
                      </button>
                    }
                    @if (drilledGroupSummary(); as group) {
                      <span class="text-fg-muted" aria-hidden="true">/</span>
                      <span class="px-1 py-0.5 font-mono font-semibold text-fg" data-crumb="group">
                        {{ group.group }}
                      </span>
                    }
                  </nav>
                  <span class="text-fg-muted">
                    @if (!drilledEntry()) {
                      Click an output with modules to inspect its breakdown
                    } @else if (!drilledGroupSummary()) {
                      Click a module group to inspect individual files
                    } @else {
                      Individual contributing files
                    }
                  </span>
                </div>

                <!-- Live readout bar for hovered/focused tile -->
                <div
                  class="mb-1.5 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 rounded border border-line bg-surface-subtle px-2.5 py-1 text-xs"
                  aria-live="polite"
                  data-treemap-readout
                >
                  @if (readoutItem(); as item) {
                    <span
                      class="inline-flex min-w-0 items-center gap-1.5 font-mono font-semibold text-fg"
                    >
                      <span
                        class="inline-block size-2.5 shrink-0 rounded-xs"
                        [class]="swatchClasses[item.tone]"
                        aria-hidden="true"
                      ></span>
                      <span class="truncate">{{ item.label }}</span>
                    </span>
                    @if (item.category) {
                      <span class="text-fg-muted">{{ item.category }}</span>
                    }
                    <span class="font-mono font-semibold text-fg tabular-nums">{{
                      bytes(item.value)
                    }}</span>
                    @if (hasCompressed() && item.compressedBytes !== null) {
                      <span class="font-mono text-fg-muted tabular-nums">
                        ({{
                          metric() === 'compressed'
                            ? bytes(item.rawBytes) + ' raw'
                            : bytes(item.compressedBytes) + ' gzip'
                        }})
                      </span>
                    }
                    <span class="font-mono text-fg-muted tabular-nums">{{ item.shareText }}</span>
                    @if (item.delta; as delta) {
                      <span
                        class="font-mono font-medium tabular-nums"
                        [class]="deltaClasses[delta.tone]"
                        >{{ delta.text }}</span
                      >
                    }
                    @if (item.sublabel) {
                      <span class="ml-auto truncate font-mono text-fg-muted">{{
                        item.sublabel
                      }}</span>
                    }
                  } @else {
                    <span class="text-fg-muted">Hover or focus a tile to inspect its size.</span>
                  }
                </div>

                <!-- Squarified treemap plot -->
                @if (treemapRects().length > 0) {
                  <div
                    class="relative h-56 w-full overflow-hidden rounded border border-line bg-surface-subtle"
                    role="region"
                    [attr.aria-label]="treemapAriaLabel()"
                    (mouseleave)="hoveredTileId.set(null)"
                    data-treemap
                  >
                    @for (rect of treemapRects(); track rect.item.id) {
                      <button
                        type="button"
                        class="absolute box-border flex flex-col justify-start overflow-hidden border p-1.5 text-left transition-opacity focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-focus-ring"
                        [class]="
                          tileClasses[rect.item.tone] +
                          (rect.item.drillable ? ' cursor-pointer' : ' cursor-default') +
                          (hoveredTileId() && hoveredTileId() !== rect.item.id
                            ? ' opacity-70'
                            : ' opacity-100')
                        "
                        [style.left.%]="rect.x"
                        [style.top.%]="rect.y"
                        [style.width.%]="rect.width"
                        [style.height.%]="rect.height"
                        [attr.aria-label]="tileLabel(rect.item)"
                        [attr.aria-pressed]="readoutItem()?.id === rect.item.id"
                        [attr.title]="tileLabel(rect.item)"
                        [attr.data-tile]="rect.item.label"
                        (mouseenter)="hoveredTileId.set(rect.item.id)"
                        (focus)="hoveredTileId.set(rect.item.id)"
                        (blur)="clearHover(rect.item.id)"
                        (click)="activateTile(rect.item)"
                      >
                        @if (rect.width >= 9 && rect.height >= 14) {
                          <span
                            class="w-full truncate font-mono text-xs leading-tight font-semibold"
                            >{{ rect.item.label }}</span
                          >
                        }
                        @if (rect.width >= 13 && rect.height >= 24) {
                          <span
                            class="mt-0.5 w-full truncate font-mono text-[0.6875rem] leading-tight text-fg-soft tabular-nums"
                          >
                            {{ bytes(rect.item.value) }} · {{ rect.item.shareText }}
                          </span>
                        }
                      </button>
                    }
                  </div>
                } @else {
                  <p
                    class="m-0 rounded border border-line bg-surface-subtle px-3 py-4 text-center text-xs text-fg-muted"
                  >
                    {{
                      metric() === 'compressed' && visibleEntries().length > 0
                        ? 'No gzip size data is available for these outputs.'
                        : 'No outputs match the current category filter.'
                    }}
                  </p>
                }
              </div>

              <!-- Filter toolbar -->
              <div
                class="mb-2 flex flex-wrap items-center justify-between gap-2"
                [fieldOf]="answer"
                [qitsField]="marks.categories"
              >
                <div
                  class="flex flex-wrap items-center gap-1"
                  role="group"
                  aria-label="Filter by category"
                  data-category-filters
                >
                  <button
                    type="button"
                    class="cursor-pointer rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring"
                    [class]="
                      categoryFilter() === null
                        ? 'border-accent bg-accent text-fg-on-accent'
                        : 'border-line bg-surface-subtle text-fg-soft hover:text-fg'
                    "
                    [attr.aria-pressed]="categoryFilter() === null"
                    (click)="selectCategory(null)"
                    data-filter-category="all"
                  >
                    All ({{ allEntries().length }})
                  </button>
                  @for (cat of categories(); track cat.category) {
                    <button
                      type="button"
                      class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring"
                      [class]="
                        categoryFilter() === cat.category
                          ? 'border-accent bg-accent text-fg-on-accent'
                          : 'border-line bg-surface-subtle text-fg-soft hover:text-fg'
                      "
                      [attr.aria-pressed]="categoryFilter() === cat.category"
                      (click)="selectCategory(cat.category)"
                      [attr.data-filter-category]="cat.category"
                    >
                      <span
                        class="inline-block size-2 rounded-xs"
                        [class]="
                          categoryFilter() === cat.category
                            ? 'bg-fg-on-accent'
                            : swatchClasses[cat.tone]
                        "
                        aria-hidden="true"
                      ></span>
                      {{ cat.label }} ({{ cat.count }})
                    </button>
                  }
                </div>

                <label class="flex items-center gap-1.5 text-xs text-fg-muted">
                  <span class="sr-only">Filter outputs and modules</span>
                  <input
                    type="search"
                    class="w-56 max-w-full rounded border border-line bg-surface px-2 py-1 text-xs text-fg placeholder:text-fg-muted focus-visible:outline-2 focus-visible:outline-focus-ring"
                    placeholder="Filter outputs or modules…"
                    aria-label="Filter outputs and modules"
                    [value]="search()"
                    (input)="search.set($any($event.target).value)"
                    data-size-search
                  />
                </label>
              </div>

              <!-- Sortable breakdown table -->
              <div class="overflow-x-auto" [fieldOf]="answer" [qitsField]="marks.entries">
                <table class="w-full border-collapse text-left text-sm" data-size-table>
                  <thead class="text-xs text-fg-muted">
                    <tr>
                      <th
                        class="py-1.5 pr-3 font-normal whitespace-nowrap"
                        [attr.aria-sort]="ariaSort('name')"
                      >
                        <button
                          type="button"
                          class="cursor-pointer border-0 bg-transparent p-0 font-normal text-inherit hover:text-fg focus-visible:outline-2 focus-visible:outline-focus-ring"
                          [attr.aria-pressed]="sortColumn() === 'name'"
                          (click)="toggleSort('name')"
                          data-sort="name"
                        >
                          Output{{ sortIndicator('name') }}
                        </button>
                      </th>
                      <th
                        class="py-1.5 pr-3 font-normal whitespace-nowrap"
                        [attr.aria-sort]="ariaSort('category')"
                      >
                        <button
                          type="button"
                          class="cursor-pointer border-0 bg-transparent p-0 font-normal text-inherit hover:text-fg focus-visible:outline-2 focus-visible:outline-focus-ring"
                          [attr.aria-pressed]="sortColumn() === 'category'"
                          (click)="toggleSort('category')"
                          data-sort="category"
                        >
                          Category{{ sortIndicator('category') }}
                        </button>
                      </th>
                      <th
                        class="py-1.5 pr-3 text-right font-normal whitespace-nowrap"
                        [attr.aria-sort]="ariaSort('raw')"
                      >
                        <button
                          type="button"
                          class="cursor-pointer border-0 bg-transparent p-0 font-normal text-inherit hover:text-fg focus-visible:outline-2 focus-visible:outline-focus-ring"
                          [attr.aria-pressed]="sortColumn() === 'raw'"
                          (click)="toggleSort('raw')"
                          data-sort="raw"
                        >
                          Raw{{ sortIndicator('raw') }}
                        </button>
                      </th>
                      @if (hasCompressed()) {
                        <th
                          class="py-1.5 pr-3 text-right font-normal whitespace-nowrap"
                          [attr.aria-sort]="ariaSort('compressed')"
                        >
                          <button
                            type="button"
                            class="cursor-pointer border-0 bg-transparent p-0 font-normal text-inherit hover:text-fg focus-visible:outline-2 focus-visible:outline-focus-ring"
                            [attr.aria-pressed]="sortColumn() === 'compressed'"
                            (click)="toggleSort('compressed')"
                            data-sort="compressed"
                          >
                            Gzip{{ sortIndicator('compressed') }}
                          </button>
                        </th>
                      }
                      <th
                        class="py-1.5 pr-3 text-right font-normal whitespace-nowrap"
                        [attr.aria-sort]="ariaSort('share')"
                      >
                        <button
                          type="button"
                          class="cursor-pointer border-0 bg-transparent p-0 font-normal text-inherit hover:text-fg focus-visible:outline-2 focus-visible:outline-focus-ring"
                          [attr.aria-pressed]="sortColumn() === 'share'"
                          (click)="toggleSort('share')"
                          data-sort="share"
                        >
                          Share{{ sortIndicator('share') }}
                        </button>
                      </th>
                      @if (baseline()) {
                        <th
                          class="py-1.5 text-right font-normal whitespace-nowrap"
                          [attr.aria-sort]="ariaSort('delta')"
                        >
                          <button
                            type="button"
                            class="cursor-pointer border-0 bg-transparent p-0 font-normal text-inherit hover:text-fg focus-visible:outline-2 focus-visible:outline-focus-ring"
                            [attr.aria-pressed]="sortColumn() === 'delta'"
                            (click)="toggleSort('delta')"
                            data-sort="delta"
                          >
                            Delta{{ sortIndicator('delta') }}
                          </button>
                        </th>
                      }
                    </tr>
                  </thead>
                  <tbody class="tabular-nums">
                    @for (row of filteredEntries(); track row.key) {
                      <tr
                        class="border-t border-line-subtle"
                        [class.bg-surface-subtle]="expandedEntryKey() === row.key"
                        [attr.data-size-row]="row.name"
                      >
                        <td class="py-1.5 pr-3">
                          <button
                            type="button"
                            class="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left font-mono text-xs break-all text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-focus-ring"
                            [attr.aria-expanded]="expandedEntryKey() === row.key"
                            (click)="toggleExpand(row)"
                            [attr.data-expand-row]="row.name"
                          >
                            <span
                              class="inline-block w-3 text-center text-fg-muted"
                              aria-hidden="true"
                              >{{ expandedEntryKey() === row.key ? '▾' : '▸' }}</span
                            >
                            <span>{{ row.name }}</span>
                          </button>
                        </td>
                        <td class="py-1.5 pr-3 whitespace-nowrap">
                          <span class="inline-flex items-center gap-1.5 text-xs text-fg-soft">
                            <span
                              class="inline-block size-2 rounded-xs"
                              [class]="swatchClasses[row.tone]"
                              aria-hidden="true"
                            ></span>
                            {{ row.categoryLabel }}
                          </span>
                        </td>
                        <td class="py-1.5 pr-3 text-right font-mono text-xs whitespace-nowrap">
                          {{ bytes(row.rawBytes) }}
                        </td>
                        @if (hasCompressed()) {
                          <td
                            class="py-1.5 pr-3 text-right font-mono text-xs whitespace-nowrap text-fg-soft"
                          >
                            {{ row.compressedBytes !== null ? bytes(row.compressedBytes) : '—' }}
                          </td>
                        }
                        <td
                          class="py-1.5 pr-3 text-right font-mono text-xs whitespace-nowrap text-fg-soft"
                        >
                          {{ row.shareText }}
                        </td>
                        @if (baseline()) {
                          <td
                            class="py-1.5 text-right font-mono text-xs whitespace-nowrap"
                            [class]="row.delta ? deltaClasses[row.delta.tone] : 'text-fg-muted'"
                          >
                            {{ row.delta ? row.delta.text : '—' }}
                          </td>
                        }
                      </tr>

                      @if (expandedEntryKey() === row.key) {
                        <tr class="border-t border-line-subtle bg-surface-subtle" data-size-detail>
                          <td class="px-3 py-2 text-xs" [attr.colspan]="tableColumnCount()">
                            <div
                              class="mb-2 flex flex-wrap items-center justify-between gap-2 text-fg-soft"
                            >
                              <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                                <span
                                  >File: <span class="font-mono text-fg">{{ row.file }}</span></span
                                >
                                @if (row.entry.entryPoint) {
                                  <span
                                    >Entry:
                                    <span class="font-mono text-fg">{{
                                      row.entry.entryPoint
                                    }}</span></span
                                  >
                                }
                              </div>
                              @if (row.hasInputs) {
                                <button
                                  type="button"
                                  class="cursor-pointer rounded border border-line bg-surface px-2 py-0.5 text-xs text-accent hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-focus-ring"
                                  [attr.aria-pressed]="drilledEntryKey() === row.key"
                                  (click)="drillToEntry(row.key)"
                                  data-inspect-in-treemap
                                >
                                  Inspect in treemap
                                </button>
                              }
                            </div>

                            @let groups = groupsOf(row);
                            @if (groups.length > 0) {
                              <ul
                                class="m-0 flex list-none flex-col gap-2 p-0"
                                aria-label="Contributing module groups"
                              >
                                @for (group of groups; track group.group) {
                                  <li class="rounded border border-line bg-surface px-2.5 py-1.5">
                                    <div
                                      class="flex flex-wrap items-baseline justify-between gap-2"
                                    >
                                      <span
                                        class="inline-flex items-center gap-1.5 font-mono font-semibold text-fg"
                                      >
                                        <span
                                          class="inline-block size-2 rounded-xs"
                                          [class]="swatchClasses[group.tone]"
                                          aria-hidden="true"
                                        ></span>
                                        {{ group.group }}
                                      </span>
                                      <span class="font-mono text-fg-soft tabular-nums">
                                        {{ bytes(group.bytes) }} ({{ group.shareText }})
                                      </span>
                                    </div>
                                    <ul
                                      class="m-0 mt-1 list-none space-y-0.5 p-0 pl-3.5 text-fg-muted"
                                    >
                                      @for (file of group.files; track file.path) {
                                        <li
                                          class="flex flex-wrap items-baseline justify-between gap-2"
                                        >
                                          <span class="font-mono break-all">{{ file.path }}</span>
                                          <span class="font-mono whitespace-nowrap tabular-nums">
                                            {{ bytes(file.bytes) }}
                                          </span>
                                        </li>
                                      }
                                    </ul>
                                  </li>
                                }
                              </ul>
                              @if (row.entry.truncatedInputs > 0) {
                                <p class="mt-2 mb-0 text-xs text-fg-muted">
                                  {{ row.entry.truncatedInputs }} smaller
                                  {{
                                    row.entry.truncatedInputs === 1 ? 'input was' : 'inputs were'
                                  }}
                                  rolled into the remainder.
                                </p>
                              }
                            } @else {
                              <p class="m-0 text-xs text-fg-muted">
                                No contributing module breakdown was recorded for this output.
                              </p>
                            }
                          </td>
                        </tr>
                      }
                    } @empty {
                      <tr>
                        <td
                          class="py-3 text-center text-xs text-fg-muted"
                          [attr.colspan]="tableColumnCount()"
                          data-empty-filter
                        >
                          No outputs match the current filter.
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          }
        }
      </ui-spinner>
    </section>
  `,
})
export class ReleaseSizes {
  /** The request on show. */
  readonly request = input.required<ReleaseRequest>();
  /** The open project's slug. */
  readonly slug = input.required<string>();
  /** The repository the page is opened under; undefined under the project. */
  readonly repo = input<string | undefined>(undefined);

  private readonly address = computed(() => readAddressOf(this.request()), { equal: sameAddress });
  private readonly live = followRequest(() => this.address()?.path.requestId);

  protected readonly sizeReport = qitsResource(
    readSettled(SIZE_REPORT, () => this.live()),
    this.address,
    {
      refreshOn: {
        names: RELEASE_STEP_EVENTS,
        when: (event): boolean =>
          isAway(this.live()) && mayNameRequest(event, this.request().qualifiedId),
      },
    },
  );

  constructor() {
    followStepEnds(this.live, this.sizeReport);
  }

  protected readonly state = computed(() => loadState(this.sizeReport));
  protected readonly answer = computed(() =>
    this.sizeReport.hasValue() ? this.sizeReport.value() : undefined,
  );
  protected readonly building = computed(() => buildRuns(this.request()));

  protected readonly requestedMetric = signal<SizeMetric>('raw');
  protected readonly hasCompressed = computed(() => hasCompressedSizes(this.answer()));
  protected readonly metric = computed(() =>
    effectiveMetric(this.requestedMetric(), this.answer()),
  );

  protected readonly baseline = computed(() =>
    comparedSizeBaseline(this.answer(), this.request().qualifiedId),
  );
  protected readonly nothingToCompare = computed(() => nothingToCompareSizes(this.answer()));

  protected readonly activeTotalBytes = computed((): number | null => {
    const totals = this.answer()?.totals;
    return totals ? metricBytes(totals, this.metric()) : null;
  });
  protected readonly totalDelta = computed(() =>
    totalSizeDelta(this.answer(), this.baseline(), this.metric()),
  );
  protected readonly categories = computed(() =>
    categorySummaries(this.answer(), this.baseline(), this.metric()),
  );
  protected readonly allEntries = computed(() =>
    entryRows(this.answer(), this.baseline(), this.metric()),
  );

  protected readonly categoryFilter = signal<string | null>(null);
  protected readonly search = signal('');
  protected readonly sortColumn = signal<SizeSortColumn>('raw');
  protected readonly sortDirection = signal<SortDirection>('desc');
  protected readonly expandedEntryKey = signal<string | null>(null);

  protected readonly drilledEntryKey = signal<string | null>(null);
  protected readonly drilledGroup = signal<string | null>(null);
  protected readonly hoveredTileId = signal<string | null>(null);

  protected readonly drilledEntry = computed(
    () => this.allEntries().find((row) => row.key === this.drilledEntryKey()) ?? null,
  );
  protected readonly drilledEntryGroups = computed(() => {
    const entry = this.drilledEntry();
    return entry ? groupEntryInputs(entry.entry) : [];
  });
  protected readonly drilledGroupSummary = computed(() => {
    const name = this.drilledGroup();
    if (!name) return null;
    return this.drilledEntryGroups().find((group) => group.group === name) ?? null;
  });

  protected readonly visibleEntries = computed(() => {
    const filter = this.categoryFilter();
    return filter ? this.allEntries().filter((row) => row.category === filter) : this.allEntries();
  });

  protected readonly treemapItems = computed((): readonly TreemapItem[] => {
    const group = this.drilledGroupSummary();
    if (group) return filesToTreemapItems(group.files);
    const entry = this.drilledEntry();
    if (entry) return groupsToTreemapItems(this.drilledEntryGroups());
    return entriesToTreemapItems(this.visibleEntries());
  });

  protected readonly treemapRects = computed(() => squarifyTreemap(this.treemapItems()));

  protected readonly readoutItem = computed((): TreemapItem | null => {
    const rects = this.treemapRects();
    if (rects.length === 0) return null;
    const hovered = this.hoveredTileId();
    if (hovered) {
      const found = rects.find((rect) => rect.item.id === hovered);
      if (found) return found.item;
    }
    return rects[0].item;
  });

  protected readonly treemapAriaLabel = computed(() => {
    const group = this.drilledGroupSummary();
    const entry = this.drilledEntry();
    if (entry && group) return `Files in ${group.group} within ${entry.name}`;
    if (entry) return `Module groups in ${entry.name}`;
    return 'Build output sizes treemap';
  });

  protected readonly filteredEntries = computed(() =>
    filterAndSortEntries(
      this.allEntries(),
      this.categoryFilter(),
      this.search(),
      this.sortColumn(),
      this.sortDirection(),
    ),
  );

  protected readonly tableColumnCount = computed(
    () => 4 + (this.hasCompressed() ? 1 : 0) + (this.baseline() ? 1 : 0),
  );

  protected readonly marks = MARKS;
  protected readonly tileClasses = TILE_CLASSES;
  protected readonly swatchClasses = SWATCH_CLASSES;
  protected readonly deltaClasses = DELTA_CLASSES;
  protected readonly bytes = formatBytes;
  protected readonly short = shortShaOrNone;
  protected readonly instant = formatInstant;
  protected readonly ago = formatRelativeTime;

  protected setMetric(metric: SizeMetric): void {
    this.requestedMetric.set(metric);
    if (metric === 'compressed' && this.sortColumn() === 'raw') {
      this.sortColumn.set('compressed');
    } else if (metric === 'raw' && this.sortColumn() === 'compressed') {
      this.sortColumn.set('raw');
    }
  }

  protected selectCategory(category: string | null): void {
    this.categoryFilter.set(category);
    this.drilledEntryKey.set(null);
    this.drilledGroup.set(null);
    this.hoveredTileId.set(null);
  }

  protected drillToRoot(): void {
    this.drilledEntryKey.set(null);
    this.drilledGroup.set(null);
    this.hoveredTileId.set(null);
  }

  protected drillToEntry(key: string): void {
    this.drilledEntryKey.set(key);
    this.drilledGroup.set(null);
    this.hoveredTileId.set(null);
  }

  protected activateTile(item: TreemapItem): void {
    if (!item.drillable) {
      this.hoveredTileId.set(item.id);
      return;
    }
    if (!this.drilledEntry()) {
      this.drilledEntryKey.set(item.id);
      this.drilledGroup.set(null);
      this.expandedEntryKey.set(item.id);
      this.hoveredTileId.set(null);
    } else if (!this.drilledGroupSummary()) {
      this.drilledGroup.set(item.id);
      this.hoveredTileId.set(null);
    }
  }

  protected clearHover(id: string): void {
    if (this.hoveredTileId() === id) {
      this.hoveredTileId.set(null);
    }
  }

  protected toggleExpand(row: SizeEntryRow): void {
    this.expandedEntryKey.update((current) => (current === row.key ? null : row.key));
  }

  protected groupsOf(row: SizeEntryRow) {
    return groupEntryInputs(row.entry);
  }

  protected toggleSort(column: SizeSortColumn): void {
    if (this.sortColumn() === column) {
      this.sortDirection.update((dir) => (dir === 'asc' ? 'desc' : 'asc'));
    } else {
      this.sortColumn.set(column);
      this.sortDirection.set(column === 'name' || column === 'category' ? 'asc' : 'desc');
    }
  }

  protected ariaSort(column: SizeSortColumn): 'ascending' | 'descending' | 'none' {
    if (this.sortColumn() !== column) return 'none';
    return this.sortDirection() === 'asc' ? 'ascending' : 'descending';
  }

  protected sortIndicator(column: SizeSortColumn): string {
    if (this.sortColumn() !== column) return '';
    return this.sortDirection() === 'asc' ? ' ↑' : ' ↓';
  }

  protected tileLabel(item: TreemapItem): string {
    const parts = [item.label, formatBytes(item.value), item.shareText];
    if (item.delta) parts.push(item.delta.text);
    if (item.drillable) parts.push('click to drill down');
    return parts.join(', ');
  }
}

const MARKS = {
  producer: { derived: ['producer'] },
  report: { derived: ['report'] },
  state: { derived: ['state'] },
  totals: { derived: ['totals', 'released'] },
  categories: { derived: ['categories', 'released'] },
  baseline: { derived: ['released'] },
  entries: { derived: ['entries', 'released'] },
} as const;
