import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  untracked,
  viewChild,
} from '@angular/core';
import { QitsEntity, QitsExit, QitsField } from '@qits/angular';
import {
  createEdge,
  createNode,
  type Edge,
  type Node,
  type ViewportState,
  provideVflow,
  Vflow,
  VflowComponent,
  withAccessibility,
} from 'ngx-vflow';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  type AdoptionChart,
  type ChartEdge,
  type ChartNode,
} from '$core/maintenance/adoption-chart';
import type { AdoptionJourney } from '$core/maintenance/maintenance.consumes';
import { MaintenanceRepositoryLinks } from '$core/maintenance/repository-links';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { Chip } from '$ui/components/chip/chip';
import { CalmZoom } from '$ui/dom/calm-zoom';

/** What a node of the canvas stands for; what it says is looked up, so it may change in place. */
interface CanvasNode {
  readonly key: string;
}

/** A node before it is made: its id, its place and what it stands for. */
interface Placed {
  readonly id: string;
  readonly point: { readonly x: number; readonly y: number };
  readonly data: CanvasNode;
}

/** Free space around the drawing, and the tallest the canvas grows, in px. */
const MARGIN = 16;
const TALLEST = 640;
/** The strip under the drawing that the zoom buttons take, so they cover no card at first. */
const CONTROLS = 32;

/**
 * One release's adoption (`adoptionChart`) on a canvas (`ngx-vflow`, qits-5149): a header over each
 * column of hops, a card per repository, and a line into each card from every card it is reached
 * from. The places and the curves are the chart's own arithmetic; nothing is measured.
 *
 * The canvas is for reading: dragging pans it; the wheel, a pinch and its buttons zoom. At the
 * nearest and the furthest the wheel scrolls the page. No card moves and no line can be drawn. A chart
 * wider than the page starts zoomed out to fit, as far as it stays readable, with the release at
 * the left. A link that takes the keyboard's focus outside the view is brought into it.
 *
 * What still lacks the release stands out: the repositories that carry it, and the lines to them,
 * are faded.
 *
 * A card or a line that stays where it was after a new read keeps its element, so a refresh takes
 * neither the view nor the focus away.
 */
@Component({
  selector: 'app-adoption-graph',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CalmZoom, Chip, QitsEntity, QitsExit, QitsField, Vflow],
  providers: [
    provideVflow(
      withAccessibility({
        flowLabel: 'Adoption graph',
        nodeLabel: (node) => node.id,
        nodeInstructions: '',
        edgeInstructions: '',
        movementUnavailable: '',
        selectionUnavailable: '',
      }),
    ),
  ],
  host: { class: 'block min-w-0' },
  template: `
    <div
      #canvas
      uiCalmZoom
      class="relative overflow-hidden rounded-md border border-line"
      [style.height.px]="height()"
      [qitsEntity]="journey()"
      entityKey="repository"
      data-canvas
    >
      <vflow
        class="block size-full [--v-background-pattern:var(--color-line)] [--v-background:var(--color-surface-subtle)]"
        [nodes]="nodes()"
        [edges]="edges()"
        [background]="background"
        [minZoom]="0.2"
        [maxZoom]="1.5"
        [nodesDraggable]="false"
        [nodesSelectable]="false"
        [nodesFocusable]="false"
        [edgesSelectable]="false"
        [edgesFocusable]="false"
        (initialized)="frame()"
      >
        <svg:path
          *vEdge="let line of edges()"
          class="fill-none"
          [class]="
            adoptedEdges().has(line.data().key) ? 'stroke-line-strong opacity-30' : 'stroke-accent'
          "
          stroke-width="1.75"
          [attr.d]="line.path()"
          [attr.data-from]="line.data().from"
          [attr.data-to]="line.data().to"
          data-edge
        />

        <ng-template let-placed vNode [vNodeOf]="nodes()">
          @if (columns().get(placed.data().key); as column) {
            <div
              class="flex flex-col overflow-hidden rounded bg-accent-soft px-2 py-0.5 text-xs leading-normal whitespace-nowrap"
              [style.width.px]="cardWidth"
              [attr.data-depth]="column.depth"
              [fieldOf]="journey()"
              [qitsField]="marks.column"
              data-column-head
            >
              <span class="font-semibold text-accent">{{ column.label }}</span>
              @if (column.summary) {
                <span class="text-fg-soft">{{ column.summary }}</span>
              }
            </div>
          } @else if (cards().get(placed.data().key); as node) {
            <div class="relative" [style.width.px]="cardWidth" [style.height.px]="cardHeight">
              <span
                vHandle
                handleType="target"
                position="left"
                class="pointer-events-none size-px opacity-0"
                [canStart]="false"
                [canAccept]="false"
              ></span>
              <div
                class="box-border size-full overflow-hidden rounded-md border px-2.5 py-2"
                [class]="cardClass(node)"
                [attr.data-repository]="node.repository"
                [attr.data-column]="node.column"
                [attr.data-row]="node.row"
                [fieldOf]="journey()"
                [qitsField]="node.root ? marks.root : marks.adopter"
                data-card
              >
                <p class="m-0 mb-0.5 flex min-w-0 items-center gap-1.5 font-semibold">
                  @if (!node.root && node.linkable) {
                    <a
                      class="truncate text-accent no-underline hover:underline"
                      [qitsExit]="repositoryLinks.opening.repository"
                      [exitParams]="repositoryLinks.params(node.repository)"
                      [title]="node.repository"
                      (focus)="reveal(node)"
                      >{{ node.repository }}</a
                    >
                  } @else {
                    <span class="truncate text-fg" [title]="node.repository">{{
                      node.repository
                    }}</span>
                  }
                  @if (node.absent) {
                    <ui-chip
                      label="absent"
                      tone="waiting"
                      title="no longer in the catalog"
                      data-absent
                    />
                  }
                </p>
                @if (node.root) {
                  <p class="m-0 truncate font-mono text-xs text-fg">
                    {{ node.version }}
                  </p>
                  <p class="m-0 truncate text-xs text-fg-muted">the release this page is about</p>
                } @else {
                  <p class="m-0 truncate text-xs text-fg-muted">{{ node.archetype }}</p>
                  <p class="m-0 flex min-w-0 items-center gap-1.5 text-xs">
                    <ui-chip
                      [label]="node.state ?? 'unknown'"
                      [tone]="node.adopted ? 'ok' : 'neutral'"
                      data-state
                    />
                    @if (node.adopted) {
                      <span class="truncate font-mono text-fg" [title]="node.version">{{
                        node.version
                      }}</span>
                    }
                  </p>
                  <p class="m-0 mt-0.5 truncate text-xs text-fg-muted">
                    @if (node.adopted) {
                      <span [title]="instant(node.adoptedAt)">{{ ago(node.adoptedAt) }}</span>
                    } @else {
                      {{ node.note }}
                    }
                  </p>
                }
                @if (node.reachedFrom) {
                  <span class="sr-only">Reached from {{ node.reachedFrom }}.</span>
                }
              </div>
              <span
                vHandle
                handleType="source"
                position="right"
                class="pointer-events-none size-px opacity-0"
                [canStart]="false"
                [canAccept]="false"
              ></span>
            </div>
          }
        </ng-template>

        <div
          vPanel="bottom-right"
          class="flex overflow-hidden rounded border border-line bg-surface text-xs text-fg-soft"
          role="group"
          aria-label="Zoom"
        >
          @for (control of controls; track control.label) {
            <button
              type="button"
              class="cursor-pointer border-0 bg-transparent px-2.5 py-1 hover:bg-surface-muted"
              [attr.aria-label]="control.label"
              [title]="control.label"
              (click)="control.press()"
            >
              {{ control.text }}
            </button>
          }
        </div>
      </vflow>
    </div>
  `,
})
export class AdoptionGraph {
  readonly chart = input.required<AdoptionChart>();
  /** The answer the chart was drawn from, which the data marks name. */
  readonly journey = input.required<AdoptionJourney>();

  /** An adopter's Depends on page. */
  protected readonly repositoryLinks = inject(MaintenanceRepositoryLinks);

  private readonly flow = viewChild(VflowComponent);
  private readonly canvas = viewChild<ElementRef<HTMLElement>>('canvas');

  protected readonly cardWidth = CARD_WIDTH;
  protected readonly cardHeight = CARD_HEIGHT;
  protected readonly marks = MARKS;
  protected readonly background = { type: 'dots' } as const;
  protected readonly instant = formatInstant;
  protected readonly ago = (iso: string | null) => formatRelativeTime(iso);
  protected readonly controls = [
    { text: '−', label: 'Zoom out', press: () => void this.flow()?.zoomOut() },
    { text: '+', label: 'Zoom in', press: () => void this.flow()?.zoomIn() },
    {
      text: 'Fit',
      label: 'Show the whole graph',
      press: () => void this.flow()?.fitView({ maxZoom: 1, padding: 0.05 }),
    },
  ];

  protected readonly columns = computed(
    () => new Map(this.chart().columns.map((column) => [columnId(column.key), column])),
  );
  protected readonly cards = computed(
    () => new Map(this.chart().nodes.map((node) => [cardId(node.repository), node])),
  );
  protected readonly adoptedEdges = computed(
    () => new Set(this.chart().edges.flatMap((edge) => (edge.adopted ? [edge.key] : []))),
  );

  protected readonly height = computed(() =>
    Math.min(this.chart().height + 2 * MARGIN + CONTROLS, TALLEST),
  );

  /** The column headers and the cards. One that stays where it was is kept. */
  protected readonly nodes = linkedSignal<readonly Placed[], Node<CanvasNode>[]>({
    source: () => {
      const { columns, nodes } = this.chart();
      return [
        ...columns.map(({ key, x }) => {
          const id = columnId(key);
          return { id, point: { x, y: 0 }, data: { key: id } };
        }),
        ...nodes.map(({ repository, x, y }) => {
          const id = cardId(repository);
          return { id, point: { x, y }, data: { key: id } };
        }),
      ];
    },
    computation: (placed, previous) => {
      const known = new Map(previous?.value.map((node) => [node.id, node]));
      return placed.map((next) => {
        const kept = known.get(next.id);
        const at = kept && untracked(kept.point);
        return kept && at?.x === next.point.x && at.y === next.point.y
          ? kept
          : createNode<CanvasNode>(next);
      });
    },
  });

  protected readonly edges = linkedSignal<readonly ChartEdge[], Edge<ChartEdge>[]>({
    // The faded ones first, so none lies over a line that still waits.
    source: () => [...this.chart().edges].sort((a, b) => +b.adopted - +a.adopted),
    computation: (lines, previous) => {
      const known = new Map(previous?.value.map((edge) => [edge.id, edge]));
      return lines.map((line) => {
        const kept = known.get(line.key);
        return kept && untracked(kept.data!).path === line.path
          ? kept
          : createEdge<ChartEdge>({
              id: line.key,
              source: cardId(line.from),
              target: cardId(line.to),
              curve: () => ({ path: line.path }),
              data: line,
            });
      });
    },
  });

  /** Whether a repository still lacks the release: only then does the rest fade behind it. */
  private readonly waiting = computed(() =>
    this.chart().nodes.some((node) => !node.root && !node.adopted),
  );

  /**
   * A card's box: the release accented, one that lacks it outlined, and one that carries it faded,
   * until it is pointed at or focused.
   */
  protected cardClass(node: ChartNode): string {
    if (node.root) return 'border-accent-line bg-accent-soft text-fg';
    if (!node.adopted) return 'border-accent bg-surface text-fg';
    return this.waiting()
      ? 'border-line bg-surface text-fg opacity-40 transition-opacity focus-within:opacity-100 hover:opacity-100'
      : 'border-line bg-surface text-fg';
  }

  /** The first view: the release at the left, zoomed out to the width while readable. */
  protected frame(): void {
    const width = this.canvas()?.nativeElement.clientWidth ?? 0;
    if (!width) return;
    const zoom = Math.min(1, Math.max(0.6, (width - 2 * MARGIN) / this.chart().width));
    this.start = { x: MARGIN, y: MARGIN, zoom };
    void this.flow()?.setViewport(this.start);
  }

  /** The first view, while the reader has not moved it. */
  private start?: ViewportState;

  constructor() {
    // A canvas that changes width is framed again, unless the reader has moved the view.
    effect((onCleanup) => {
      const canvas = this.canvas()?.nativeElement;
      if (!canvas || typeof ResizeObserver === 'undefined') return;
      let width = canvas.clientWidth;
      const observer = new ResizeObserver(() => {
        if (canvas.clientWidth === width) return;
        width = canvas.clientWidth;
        const now = untracked(() => this.flow()?.viewport());
        const { start } = this;
        if (!start || now?.x !== start.x || now.y !== start.y || now.zoom !== start.zoom) return;
        this.frame();
      });
      observer.observe(canvas);
      onCleanup(() => observer.disconnect());
    });
  }

  /** Brings a card whose link took the focus outside the view into its middle. */
  protected reveal(node: ChartNode): void {
    const canvas = this.canvas()?.nativeElement;
    const flow = this.flow();
    if (!canvas || !flow) return;
    const { x, y, zoom } = flow.viewport();
    const left = node.x * zoom + x;
    const top = node.y * zoom + y;
    const outside =
      left < 0 ||
      top < 0 ||
      left + CARD_WIDTH * zoom > canvas.clientWidth ||
      top + CARD_HEIGHT * zoom > canvas.clientHeight;
    if (outside) {
      void flow.setCenter({ x: node.x + CARD_WIDTH / 2, y: node.y + CARD_HEIGHT / 2 });
    }
  }
}

const columnId = (key: string) => `column ${key}`;
const cardId = (repository: string) => `repository ${repository}`;

/** The data marks of what the graph derives from the journey (class constants, as the rule reads). */
const MARKS = {
  column: { derived: ['adopters'] },
  root: { derived: ['repository', 'version'] },
  adopter: { derived: ['adopters'] },
} as const;
