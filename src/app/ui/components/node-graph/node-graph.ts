import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  input,
  linkedSignal,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { QitsExit, type ExitOutcome } from '@qits/angular';
import {
  createEdge,
  createNode,
  provideVflow,
  Vflow,
  VflowComponent,
  withAccessibility,
  type Connection,
  type CurveFactoryParams,
  type Edge,
  type Node,
  type ViewportState,
} from 'ngx-vflow';
import { Chip } from '$ui/components/chip/chip';
import { CARD, MARK_ROW, lineBetween, placeNodes } from './node-graph-layout';

/** One node's card. */
export interface GraphNode {
  readonly name: string;
  readonly address: string;
  /** When it was last in contact, for a person, and in full on hover. */
  readonly contact: string;
  readonly contactTitle: string;
  readonly gateway: boolean;
  /** How busy its processors are, beside a small icon. */
  readonly cpu: GraphCpu;
  /** What of it conflicts with others, in full: the card is marked, and this is its title. */
  readonly conflict?: string | null;
  /** That it is in maintenance, in full: the card says "maintenance", and this is its title. */
  readonly maintenance?: string | null;
}

/** A node's CPU utilization, in the page's words. */
export interface GraphCpu {
  /** `13%`, or a dash. */
  readonly text: string;
  /** How old the value is (`2m ago`), only when it is out of date. */
  readonly age: string | null;
  /** All of it in words: the icon's name and its text on hover. */
  readonly title: string;
}

/** How a line is drawn: thin, strong with an arrow, marked, dashed, dotted. */
export type GraphLineState = 'gateway' | 'direct' | 'broken' | 'suggested' | 'unknown';

/** One line between two cards. */
export interface GraphLine {
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly state: GraphLineState;
  /** The word on the line. */
  readonly label: string;
  /** What the line means, in full: its label's name and its text on hover. */
  readonly title: string;
}

interface CanvasNode {
  readonly name: string;
}

/** A node before it is made: its id and its place. */
interface Placed {
  readonly id: string;
  readonly point: { readonly x: number; readonly y: number };
}

/** Free space around the drawing, and the canvas's height, in px. */
const MARGIN = 28;
const SHORTEST = 220;
const TALLEST = 620;
/** The strip under the drawing that the zoom buttons take. */
const CONTROLS = 32;

/** A line's stroke, written out in full so Tailwind finds it. */
const STROKES: Readonly<Record<GraphLineState, string>> = {
  gateway: 'stroke-line-strong',
  direct: 'stroke-success',
  broken: 'stroke-danger',
  suggested: 'stroke-accent',
  unknown: 'stroke-line-strong',
};
const WIDTHS: Readonly<Record<GraphLineState, number>> = {
  gateway: 1.25,
  direct: 3,
  broken: 2.5,
  suggested: 2,
  unknown: 1.25,
};
const DASHES: Readonly<Partial<Record<GraphLineState, string>>> = {
  suggested: '8 6',
  unknown: '2 5',
};
const LABELS: Readonly<Record<GraphLineState, string>> = {
  gateway: 'border-line bg-surface text-fg-soft',
  direct: 'border-success bg-success-soft text-success-strong',
  broken: 'border-danger-line bg-danger-soft text-danger-strong',
  suggested: 'border-accent-line bg-accent-soft text-accent',
  unknown: 'border-line bg-surface text-fg-muted',
};

/**
 * Nodes and how they reach each other, on a canvas (`ngx-vflow`, qits-5015): a card per node and one
 * line per pair. It is dumb: it draws what it is given and says what was pressed or drawn.
 *
 * - A line's label is a button: pressing it, or the line, emits `pick`.
 * - Dragging from a card's round button onto another card emits `draw`: `from` calls `to`.
 * - A card's name opens the node through `open`, an exit that takes the param `node`.
 * - A card with a `conflict` has a danger border and one row more, "subnet conflict"; one with a
 *   `maintenance` says "maintenance" in the same row. Every place has room for that row, so a mark
 *   that comes or goes moves no card.
 *
 * Dragging elsewhere pans, a pinch or Ctrl and the wheel zooms, and the wheel alone scrolls the page.
 * Drawing needs a pointer, so the page that shows this offers the same in a list.
 */
@Component({
  selector: 'ui-node-graph',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, QitsExit, Vflow],
  providers: [
    provideVflow(
      withAccessibility({
        flowLabel: 'Nodes and their connections',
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
      class="relative overflow-hidden rounded-md border border-line"
      [style.height.px]="height()"
      data-canvas
    >
      <vflow
        class="block size-full [--v-background-pattern:var(--color-line)] [--v-background:var(--color-surface-subtle)]"
        [nodes]="placed()"
        [edges]="edges()"
        [background]="background"
        [connection]="connection"
        [minZoom]="0.2"
        [maxZoom]="1.5"
        [zoomOnScroll]="false"
        [nodesDraggable]="false"
        [nodesSelectable]="false"
        [nodesFocusable]="false"
        [edgesSelectable]="false"
        [edgesFocusable]="false"
        (connect)="drawn($event)"
        (initialized)="frame()"
      >
        <ng-template let-line vEdge [vEdgeOf]="edges()">
          @if (shown().get(line.data().key); as shownLine) {
            <svg:g
              class="cursor-pointer"
              [attr.data-line]="shownLine.key"
              [attr.data-state]="shownLine.state"
              (click)="pick.emit(shownLine.key)"
            >
              <svg:path
                class="fill-none stroke-transparent"
                stroke-width="18"
                [attr.d]="line.path()"
              />
              @if (shownLine.key === picked()) {
                <svg:path
                  class="fill-none stroke-accent-soft"
                  stroke-width="12"
                  [attr.d]="line.path()"
                />
              }
              <svg:path
                class="fill-none"
                [class]="strokes[shownLine.state]"
                [attr.stroke-width]="widths[shownLine.state]"
                [attr.stroke-dasharray]="dashes[shownLine.state] ?? null"
                [attr.d]="line.path()"
              />
              @if (shownLine.state === 'direct') {
                <svg:path class="fill-success" [attr.d]="arrows().get(shownLine.key)" data-arrow />
              }
            </svg:g>
            <button
              *vEdgeLabel
              type="button"
              class="cursor-pointer rounded-full border px-2 py-0 text-[0.6875rem] leading-5 font-semibold whitespace-nowrap"
              [class]="labels[shownLine.state]"
              [attr.aria-label]="shownLine.title"
              [title]="shownLine.title"
              (click)="pick.emit(shownLine.key)"
            >
              {{ shownLine.label }}
            </button>
          }
        </ng-template>

        <ng-template let-placed vNode [vNodeOf]="placed()">
          @if (cards().get(placed.data().name); as node) {
            <div
              vHandle
              handleType="target"
              position="center"
              [canStart]="false"
              class="relative box-border overflow-hidden rounded-md border bg-surface px-3 py-1.5"
              [class]="
                node.conflict
                  ? 'border-danger'
                  : node.gateway
                    ? 'border-accent-line'
                    : 'border-line'
              "
              [style.width.px]="cardWidth"
              [style.height.px]="heightOf(node)"
              [title]="titleOf(node)"
              [attr.data-node]="node.name"
            >
              <p class="m-0 flex min-w-0 items-center gap-1.5 pr-7 font-semibold">
                <a
                  class="truncate text-accent no-underline hover:underline"
                  [qitsExit]="open()"
                  [exitParams]="{ node: node.name }"
                  [title]="node.name"
                  >{{ node.name }}</a
                >
                @if (node.gateway) {
                  <ui-chip label="gateway" tone="ok" />
                }
              </p>
              <p class="m-0 truncate font-mono text-xs text-fg">{{ node.address }}</p>
              <p class="m-0 truncate text-xs text-fg-muted" [title]="node.contactTitle">
                {{ node.contact }}
              </p>
              <p
                role="img"
                class="m-0 flex items-center gap-1 text-xs tabular-nums"
                [class]="node.cpu.age ? 'text-warning-strong italic' : 'text-fg-soft'"
                [attr.aria-label]="node.cpu.title"
                [title]="node.cpu.title"
                data-cpu
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  class="size-3.5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <rect x="6" y="6" width="12" height="12" rx="1.5" />
                  <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
                </svg>
                {{ node.cpu.text }}
                @if (node.cpu.age; as age) {
                  <span>{{ age }}</span>
                }
              </p>
              @if (node.conflict || node.maintenance) {
                <p class="m-0 flex gap-2 text-xs leading-5 font-semibold">
                  @if (node.maintenance; as maintenance) {
                    <span
                      role="img"
                      class="text-warning-strong"
                      [attr.aria-label]="maintenance"
                      data-maintenance
                      >maintenance</span
                    >
                  }
                  @if (node.conflict; as conflict) {
                    <span role="img" class="text-danger" [attr.aria-label]="conflict" data-conflict
                      >subnet conflict</span
                    >
                  }
                </p>
              }
              <span
                vHandle
                handleType="source"
                position="auto"
                [canAccept]="false"
                class="absolute top-1.5 right-1.5 flex size-6 cursor-crosshair items-center justify-center rounded-full border border-accent-line bg-accent-soft text-accent"
                [title]="'Drag to the node that ' + node.name + ' calls directly'"
                aria-hidden="true"
                data-draw
              >
                <svg
                  viewBox="0 0 24 24"
                  class="size-3.5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M5 19 19 5M9 5h10v10" />
                </svg>
              </span>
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
export class NodeGraph {
  readonly nodes = input.required<readonly GraphNode[]>();
  /** The lines; one to a node that is not shown is left out. */
  readonly lines = input.required<readonly GraphLine[]>();
  /** The exit a card's name takes; its param is `node`. */
  readonly open = input.required<ExitOutcome>();
  /** The key of the line whose details the page shows. */
  readonly picked = input<string | null>(null);

  readonly pick = output<string>();
  readonly draw = output<{ readonly from: string; readonly to: string }>();

  private readonly flow = viewChild(VflowComponent);
  private readonly canvas = viewChild<ElementRef<HTMLElement>>('canvas');

  protected readonly cardWidth = CARD.width;
  protected readonly heightOf = (node?: GraphNode): number =>
    CARD.height + (node?.conflict || node?.maintenance ? MARK_ROW : 0);
  protected readonly titleOf = (node: GraphNode): string =>
    [node.maintenance, node.conflict].filter(Boolean).join('\n');
  protected readonly strokes = STROKES;
  protected readonly widths = WIDTHS;
  protected readonly dashes = DASHES;
  protected readonly labels = LABELS;
  protected readonly background = { type: 'dots' } as const;
  // A pair that has a line may be drawn again: that changes its direct connection.
  protected readonly connection = { curve: 'straight', allowDuplicateConnections: true } as const;
  protected readonly controls = [
    { text: '−', label: 'Zoom out', press: () => void this.flow()?.zoomOut() },
    { text: '+', label: 'Zoom in', press: () => void this.flow()?.zoomIn() },
    { text: 'Fit', label: 'Show the whole graph', press: () => this.frame() },
  ];

  protected readonly cards = computed(
    () => new Map(this.nodes().map((node) => [node.name, node] as const)),
  );
  protected readonly shown = computed(
    () => new Map(this.lines().map((line) => [line.key, line] as const)),
  );

  /**
   * The cards' names, in their order: all that the places depend on. Another value on a card is no
   * other name, so it makes nothing anew and frames nothing again.
   */
  private readonly names = computed(() => this.nodes().map(({ name }) => name), {
    equal: (a, b) => a.length === b.length && a.every((name, index) => name === b[index]),
  });
  private readonly layout = computed(() => placeNodes(this.names().length));
  protected readonly height = computed(() =>
    Math.min(TALLEST, Math.max(SHORTEST, this.layout().height + 2 * MARGIN + CONTROLS)),
  );

  /** The cards. One that stays where it was keeps its element, and so the focus in it. */
  protected readonly placed = linkedSignal<readonly Placed[], Node<CanvasNode>[]>({
    source: () => {
      const { places } = this.layout();
      return this.names().map((id, index) => ({ id, point: places[index] }));
    },
    computation: (places, previous) => {
      const known = new Map(previous?.value.map((node) => [node.id, node]));
      return places.map(({ id, point }) => {
        const kept = known.get(id);
        const at = kept && untracked(kept.point);
        return kept && at?.x === point.x && at.y === point.y
          ? kept
          : createNode<CanvasNode>({ id, point, data: { name: id } });
      });
    },
  });

  /** The cards' heights, in their order: the lines end at the cards' borders. */
  private readonly heights = computed(() => this.nodes().map(this.heightOf), {
    equal: (a, b) => a.length === b.length && a.every((height, index) => height === b[index]),
  });

  /** Every line's geometry, from the places and the heights of the cards. */
  private readonly geometry = computed(() => {
    const { places } = this.layout();
    const heights = this.heights();
    const boxes = new Map(
      this.names().map(
        (name, index) =>
          [name, { ...places[index], width: CARD.width, height: heights[index] }] as const,
      ),
    );
    return new Map(
      this.lines().flatMap((line) => {
        const from = boxes.get(line.from);
        const to = boxes.get(line.to);
        return from && to ? [[line.key, lineBetween(from, to)] as const] : [];
      }),
    );
  });
  protected readonly arrows = computed(
    () => new Map([...this.geometry()].map(([key, { arrow }]) => [key, arrow])),
  );

  protected readonly edges = computed((): Edge<{ key: string }>[] =>
    this.lines().flatMap((line) => {
      const drawnLine = this.geometry().get(line.key);
      if (!drawnLine) return [];
      return createEdge<{ key: string }>({
        id: line.key,
        source: line.from,
        target: line.to,
        curve: (_: CurveFactoryParams) => ({
          path: drawnLine.path,
          labelPoints: { center: drawnLine.middle },
        }),
        data: { key: line.key },
      });
    }),
  );

  /** The first view, while the reader has not moved it. */
  private start?: ViewportState;

  constructor() {
    // Another width, or another drawing, is framed again, unless the reader has moved the view.
    effect((onCleanup) => {
      this.layout();
      const canvas = this.canvas()?.nativeElement;
      if (!canvas || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => {
        const now = untracked(() => this.flow()?.viewport());
        const { start } = this;
        const moved = start && (now?.x !== start.x || now.y !== start.y || now.zoom !== start.zoom);
        if (!moved) this.frame();
      });
      observer.observe(canvas);
      onCleanup(() => observer.disconnect());
    });
  }

  /** Shows the whole drawing in the middle, never enlarged. */
  protected frame(): void {
    const canvas = this.canvas()?.nativeElement;
    const { width, height } = this.layout();
    if (!canvas?.clientWidth || !width) return;
    const room = { x: canvas.clientWidth, y: canvas.clientHeight - CONTROLS };
    const zoom = Math.min(
      1,
      Math.max(0.2, Math.min((room.x - 2 * MARGIN) / width, (room.y - 2 * MARGIN) / height)),
    );
    this.start = {
      x: Math.round((room.x - width * zoom) / 2),
      y: Math.round((room.y - height * zoom) / 2),
      zoom,
    };
    void this.flow()?.setViewport(this.start);
  }

  protected drawn({ source, target }: Connection): void {
    if (source !== target) this.draw.emit({ from: source, to: target });
  }
}
