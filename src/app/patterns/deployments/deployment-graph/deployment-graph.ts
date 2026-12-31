import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { exit, outcomes, QitsExit, sourceMark } from '@qits/angular';
import type {
  DeploymentStatusKind,
  DeploymentTile,
  TileRelation,
  TileSelection,
} from '$core/deployments/deployment-graph';
import {
  DEPLOYED_APPLICATIONS,
  PROJECT_TIER_DEPLOYMENTS,
  SERVICE_HOMES,
} from '$core/deployments/deployments.operations';
import { PROJECT_PACT_EDGES } from '$core/maintenance/maintenance.operations';
import { SERVICE_LIST } from '$core/nodes/nodes.operations';
import { formatInstant } from '$core/release-requests/release-request-model';
import { Chip } from '$ui/components/chip/chip';
import {
  computeGraphEdgeGeometry,
  type DrawnGraphEdge,
  type TileRect,
} from './deployment-graph-geometry';

interface MeasuredGrid {
  readonly width: number;
  readonly height: number;
  readonly rects: ReadonlyMap<string, TileRect>;
}

const EMPTY_GRID: MeasuredGrid = { width: 0, height: 0, rects: new Map() };

const RELATION_LABEL: Readonly<Record<'dependent' | 'dependee' | 'both', string>> = {
  dependent: 'Dependent',
  dependee: 'Dependee',
  both: 'Dependent & Dependee',
};

const RELATION_PILL_CLASSES: Readonly<Record<'dependent' | 'dependee' | 'both', string>> = {
  dependent: 'border-accent-line bg-accent-soft text-accent',
  dependee: 'border-success-line bg-success-soft text-success-strong',
  both: 'border-special-line bg-special-soft text-special',
};

const TILE_BORDER_CLASSES: Readonly<Record<TileRelation | 'none', string>> = {
  none: 'border-line bg-surface hover:border-line-strong',
  selected: 'border-accent bg-surface ring-2 ring-accent/30',
  dependent: 'border-accent-line bg-surface',
  dependee: 'border-success-line bg-surface',
  both: 'border-special-line bg-surface',
  unrelated: 'border-line bg-surface opacity-45 hover:opacity-80',
};

const STATUS_ICON_CLASSES: Readonly<Record<DeploymentStatusKind, string>> = {
  healthy: 'text-success',
  starting: 'text-warning-strong',
  problem: 'text-danger',
  stopped: 'text-fg-muted',
};

/**
 * Interactive deployment tile grid and Pact dependency overlay (qits-6077).
 *
 * By default, renders one status tile per deployed application with ZERO edges drawn. When a tile
 * is selected (pointer or keyboard Enter/Space), mounts a reactive SVG overlay drawing directed
 * Pact edges to its dependents (consumers → selected, `stroke-accent`) and dependees (selected →
 * providers, `stroke-success`), highlights connected tiles with directional borders and pills,
 * softens unrelated tiles, and displays a selection summary strip with counts, legend, external
 * Pact participants, and a Clear selection action.
 */
@Component({
  selector: 'app-deployment-graph',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, QitsExit],
  host: {
    class: 'block min-w-0',
    '(document:keydown.escape)': 'onEscape()',
  },
  template: `
    @if (selection(); as active) {
      <section
        class="mb-4 rounded-md border border-line bg-surface-subtle px-4 py-3 text-sm"
        aria-label="Selected deployment dependencies"
        data-selection-summary
        [attr.data-qits-source]="edgeMarks"
        data-qits-derived="edges"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span class="font-semibold text-fg" data-selected-name>{{
              active.selected.applicationName
            }}</span>
            @if (active.selected.repositoryName; as repo) {
              <code class="font-mono text-xs text-fg-muted">{{ repo }}</code>
            }
            <span class="text-xs text-fg-soft" data-edge-counts>
              {{ countLabel(active.totalDependents, 'dependent') }} ·
              {{ countLabel(active.totalDependees, 'dependee') }}
            </span>
          </div>
          <button
            type="button"
            class="cursor-pointer rounded-md border border-line-strong bg-surface px-2.5 py-1 text-xs font-semibold text-fg-soft hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            (click)="clearSelection()"
          >
            Clear selection
          </button>
        </div>

        <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-soft">
          <span class="inline-flex items-center gap-1.5">
            <span class="inline-block h-0.5 w-4 rounded bg-accent" aria-hidden="true"></span>
            Dependents (consumers → selected)
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="inline-block h-0.5 w-4 rounded bg-success" aria-hidden="true"></span>
            Dependees (selected → providers)
          </span>
        </div>

        @if (pactEdgesProblem(); as problem) {
          <p class="mt-2 mb-0 text-xs text-warning-strong" role="status" data-selection-edges-error>
            {{ problem }}
          </p>
        } @else if (active.totalDependents === 0 && active.totalDependees === 0) {
          <p class="mt-2 mb-0 text-xs text-fg-muted" data-no-pact-edges>
            No Pact dependency edges recorded for
            {{ active.selected.repositoryName ?? active.selected.applicationName }}.
          </p>
        } @else {
          @if (active.externalDependents.length > 0) {
            <div class="mt-2 flex flex-wrap items-center gap-1.5 text-xs" data-external-dependents>
              <span class="font-medium text-fg-muted">External / non-deployed dependents:</span>
              @for (ext of active.externalDependents; track ext.repository) {
                <span
                  class="rounded border border-accent-line bg-accent-soft px-1.5 py-0.5 font-mono text-[0.6875rem] text-accent"
                  >{{ ext.repository }}
                  @if (ext.project && ext.project !== slug()) {
                    ({{ ext.project }})
                  }
                </span>
              }
            </div>
          }
          @if (active.externalDependees.length > 0) {
            <div class="mt-2 flex flex-wrap items-center gap-1.5 text-xs" data-external-dependees>
              <span class="font-medium text-fg-muted">External / non-deployed dependees:</span>
              @for (ext of active.externalDependees; track ext.repository) {
                <span
                  class="rounded border border-success-line bg-success-soft px-1.5 py-0.5 font-mono text-[0.6875rem] text-success-strong"
                  >{{ ext.repository }}
                  @if (ext.project && ext.project !== slug()) {
                    ({{ ext.project }})
                  }
                </span>
              }
            </div>
          }
        }
      </section>
    }

    <div
      #gridContainer
      class="relative"
      data-deployment-grid-container
      [attr.data-qits-source]="tileMarks"
      data-qits-derived="applications deployments services"
      (click)="onGridBackgroundClick($event)"
    >
      <div
        class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        data-deployment-grid
        (click)="onGridBackgroundClick($event)"
      >
        @for (tile of tiles(); track tile.id) {
          @let relation = relationOf(tile.id);
          @let pill = relationPill(relation);
          <div
            role="button"
            tabindex="0"
            class="relative flex min-w-0 cursor-pointer flex-col justify-between gap-2.5 rounded-md border p-3.5 text-left transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            [class]="tileBorderClass(relation)"
            [attr.aria-pressed]="relation === 'selected'"
            [attr.data-tile-id]="tile.id"
            [attr.data-application]="tile.applicationName"
            [attr.data-relation]="relation"
            [attr.data-status-kind]="tile.statusKind"
            (click)="onTileClick(tile.id, $event)"
            (keydown)="onTileKeydown(tile.id, $event)"
          >
            <div>
              <div class="flex items-start justify-between gap-2">
                <div class="flex min-w-0 items-center gap-1.5">
                  <svg
                    viewBox="0 0 20 20"
                    aria-hidden="true"
                    class="size-4 shrink-0"
                    [class]="statusIconClass(tile.statusKind)"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    @switch (tile.statusKind) {
                      @case ('healthy') {
                        <circle cx="10" cy="10" r="8" />
                        <path d="m6.5 10.2 2.2 2.3 4.8-5" />
                      }
                      @case ('starting') {
                        <circle cx="10" cy="10" r="8" />
                        <path d="M10 5.5V10l3 2" />
                      }
                      @case ('problem') {
                        <path
                          d="M8.8 3.2 2.3 14.5A1.4 1.4 0 0 0 3.5 16.5h13a1.4 1.4 0 0 0 1.2-2L11.2 3.2a1.4 1.4 0 0 0-2.4 0Z"
                        />
                        <path d="M10 7.5v3.5M10 13.8h.01" />
                      }
                      @case ('stopped') {
                        <circle cx="10" cy="10" r="8" />
                        <path d="M6.5 10h7" />
                      }
                    }
                  </svg>
                  <ui-chip [label]="tile.statusLabel" [tone]="tile.statusTone" />
                </div>
                @if (pill) {
                  <span
                    class="shrink-0 rounded-full border px-2 py-0.5 text-[0.6875rem] leading-tight font-semibold whitespace-nowrap"
                    [class]="pill.classes"
                    data-relation-pill
                    >{{ pill.label }}</span
                  >
                }
              </div>

              <div class="mt-2 min-w-0">
                <div class="flex items-baseline gap-1.5">
                  <span
                    class="truncate text-sm font-semibold text-fg"
                    [title]="tile.applicationName"
                    >{{ tile.applicationName }}</span
                  >
                  @if (showEnvironment() && tile.environmentName) {
                    <span class="shrink-0 font-mono text-[0.6875rem] text-fg-muted">{{
                      tile.environmentName
                    }}</span>
                  }
                </div>
                @if (tile.repositoryName; as repo) {
                  <a
                    class="mt-0.5 block truncate font-mono text-xs text-accent no-underline hover:underline"
                    [qitsExit]="tileLinks.component"
                    [exitParams]="{ slug: slug(), repo }"
                    [title]="repo"
                    (click)="$event.stopPropagation()"
                    >{{ repo }}</a
                  >
                }
              </div>
            </div>

            <dl
              class="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-1 border-t border-line pt-2 text-xs"
            >
              <dt class="text-fg-muted">Version</dt>
              <dd class="m-0 min-w-0 truncate text-right font-mono text-fg">
                @if (tile.version && tile.repositoryName) {
                  <a
                    class="text-accent no-underline hover:underline"
                    [qitsExit]="tileLinks.release"
                    [exitParams]="{
                      slug: slug(),
                      repoId: tile.repositoryName,
                      version: tile.version,
                    }"
                    [title]="deployedTitle(tile)"
                    (click)="$event.stopPropagation()"
                    >{{ tile.version }}</a
                  >
                } @else if (tile.version) {
                  <span [title]="deployedTitle(tile)">{{ tile.version }}</span>
                } @else {
                  <span class="text-fg-muted">–</span>
                }
              </dd>

              <dt class="text-fg-muted">Tasks</dt>
              <dd class="m-0 min-w-0 truncate text-right tabular-nums text-fg" data-tile-tasks>
                {{ tile.runningTasks }}
              </dd>

              <dt class="text-fg-muted">Node</dt>
              <dd
                class="m-0 min-w-0 truncate text-right font-mono text-fg"
                [title]="tile.node ?? ''"
                data-tile-node
              >
                {{ tile.node ?? '–' }}
              </dd>

              @if (tile.serviceId; as serviceId) {
                <dt class="text-fg-muted">Service</dt>
                <dd class="m-0 min-w-0 truncate text-right font-mono">
                  <a
                    class="text-accent no-underline hover:underline"
                    [qitsExit]="tileLinks.service"
                    [exitParams]="{ service: serviceId }"
                    [title]="tile.serviceName ?? serviceId"
                    (click)="$event.stopPropagation()"
                    >{{ tile.serviceName ?? 'Open service' }}</a
                  >
                </dd>
              }
            </dl>
          </div>
        }
      </div>

      @if (selection() && drawnEdges().length > 0 && gridMetrics().width > 0) {
        <svg
          class="pointer-events-none absolute inset-0 z-10 hidden size-full overflow-visible sm:block"
          [attr.viewBox]="'0 0 ' + gridMetrics().width + ' ' + gridMetrics().height"
          aria-hidden="true"
          data-edges-overlay
        >
          @for (edge of drawnEdges(); track edge.id) {
            <svg:g
              [attr.data-edge]="edge.id"
              [attr.data-edge-direction]="edge.direction"
              [attr.data-edge-bidirectional]="edge.bidirectional ? 'true' : null"
            >
              <svg:path
                class="fill-none stroke-surface"
                stroke-width="5"
                stroke-linecap="round"
                [attr.d]="edge.path"
              />
              <svg:path
                class="fill-none"
                [class]="edge.direction === 'dependent' ? 'stroke-accent' : 'stroke-success'"
                stroke-width="2.25"
                stroke-linecap="round"
                [attr.d]="edge.path"
              />
              <svg:path
                [class]="edge.direction === 'dependent' ? 'fill-accent' : 'fill-success'"
                [attr.d]="edge.arrow"
                data-edge-arrow
              />
            </svg:g>
          }
        </svg>
      }
    </div>
  `,
})
export class DeploymentGraph {
  readonly slug = input.required<string>();
  readonly tiles = input.required<readonly DeploymentTile[]>();
  readonly selection = input<TileSelection | null>(null);
  readonly showEnvironment = input(false);
  readonly pactEdgesProblem = input<string | null>(null);

  readonly selectTile = output<string | null>();

  private readonly gridContainer = viewChild<ElementRef<HTMLElement>>('gridContainer');

  protected readonly gridMetrics = signal<MeasuredGrid>(EMPTY_GRID);

  protected readonly tileMarks = [
    sourceMark(DEPLOYED_APPLICATIONS),
    sourceMark(PROJECT_TIER_DEPLOYMENTS),
    sourceMark(SERVICE_HOMES),
    sourceMark(SERVICE_LIST),
  ].join(' ');
  protected readonly edgeMarks = sourceMark(PROJECT_PACT_EDGES);

  protected readonly tileLinks = outcomes('open-deployment-tile-link', {
    component: exit('projects/:slug/components/:repo'),
    release: exit('projects/:slug/deployments/requests/by-release/:repoId/:version'),
    service: exit('nodes/-/services/:service'),
  });

  protected readonly drawnEdges = computed((): readonly DrawnGraphEdge[] => {
    const active = this.selection();
    if (!active || active.edges.length === 0) return [];
    return computeGraphEdgeGeometry(active.edges, this.gridMetrics().rects);
  });

  constructor() {
    const destroy = inject(DestroyRef);

    afterNextRender(() => {
      const container = this.gridContainer()?.nativeElement;
      if (!container) return;
      this.measure();
      const onResize = () => this.measure();
      if (typeof window !== 'undefined') {
        window.addEventListener('resize', onResize, { passive: true });
        destroy.onDestroy(() => window.removeEventListener('resize', onResize));
      }
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(() => this.measure());
        observer.observe(container);
        destroy.onDestroy(() => observer.disconnect());
      }
    });

    effect(() => {
      // Re-measure whenever tiles or selection change (tiles may shift height with relation pills).
      this.tiles();
      this.selection();
      queueMicrotask(() => this.measure());
    });
  }

  protected relationOf(tileId: string): TileRelation | 'none' {
    return this.selection()?.relations.get(tileId) ?? 'none';
  }

  protected tileBorderClass(relation: TileRelation | 'none'): string {
    return TILE_BORDER_CLASSES[relation];
  }

  protected statusIconClass(kind: DeploymentStatusKind): string {
    return STATUS_ICON_CLASSES[kind];
  }

  protected relationPill(
    relation: TileRelation | 'none',
  ): { readonly label: string; readonly classes: string } | null {
    if (relation === 'dependent' || relation === 'dependee' || relation === 'both') {
      return { label: RELATION_LABEL[relation], classes: RELATION_PILL_CLASSES[relation] };
    }
    return null;
  }

  protected deployedTitle(tile: DeploymentTile): string {
    return tile.deployedAt ? `Deployed ${formatInstant(tile.deployedAt)}` : 'Active version';
  }

  protected countLabel(count: number, word: string): string {
    return `${count} ${count === 1 ? word : `${word}s`}`;
  }

  protected onTileClick(tileId: string, event: MouseEvent): void {
    event.stopPropagation();
    const current = this.selection()?.selected.id ?? null;
    this.selectTile.emit(current === tileId ? null : tileId);
  }

  protected onTileKeydown(tileId: string, event: KeyboardEvent): void {
    // Ignore key events originating from inner anchor links so links activate normally.
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const current = this.selection()?.selected.id ?? null;
      this.selectTile.emit(current === tileId ? null : tileId);
    } else if (event.key === 'Escape' && this.selection()) {
      event.preventDefault();
      this.selectTile.emit(null);
    }
  }

  protected onGridBackgroundClick(event: MouseEvent): void {
    if (event.target === event.currentTarget && this.selection()) {
      this.selectTile.emit(null);
    }
  }

  protected onEscape(): void {
    if (this.selection()) this.selectTile.emit(null);
  }

  protected clearSelection(): void {
    this.selectTile.emit(null);
  }

  /** Measures the grid container and every tile's box relative to it for the SVG edge overlay. */
  private measure(): void {
    const container = this.gridContainer()?.nativeElement;
    if (!container) return;
    const base = container.getBoundingClientRect();
    const rects = new Map<string, TileRect>();
    for (const el of container.querySelectorAll<HTMLElement>('[data-tile-id]')) {
      const id = el.dataset['tileId'];
      if (!id) continue;
      const box = el.getBoundingClientRect();
      rects.set(id, {
        x: box.left - base.left,
        y: box.top - base.top,
        width: box.width,
        height: box.height,
      });
    }
    this.gridMetrics.set({ width: base.width, height: base.height, rects });
  }
}
