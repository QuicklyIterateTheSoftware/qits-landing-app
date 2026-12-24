import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  input,
  linkedSignal,
  output,
  signal,
  type TemplateRef,
  untracked,
  viewChild,
} from '@angular/core';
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
import type { CommitGraph } from '$core/release-requests/commit-graph';
import { QitsCommitMessage } from '$ui/components/work-refs/commit-message';
import {
  CARD,
  cardAt,
  graphLines,
  graphSize,
  HEADER_HEIGHT,
  type GraphLine,
  type Point,
} from './card-layout';

/** What a commit's card says. */
export interface GraphEntry {
  readonly hash: string;
  readonly shortHash: string;
  readonly subject: string;
  readonly author: string;
  /** When, for reading ("3h ago"). */
  readonly when: string;
  /** When, exactly, for the tooltip. */
  readonly title: string;
  /** A mark on the card (a branch name, "not yet folded"), if it has one. */
  readonly label?: string;
  /** A button on this card's edge, with this text ("22 earlier folds"); pressing it emits `more`. */
  readonly more?: string;
}

/** What a card's outer element is drawn from (`cardFrame`). */
export interface CardFrame {
  readonly $implicit: GraphEntry;
  /** What the card says. */
  readonly body: TemplateRef<unknown>;
  readonly colour: string;
}

/** A lane of the graph. */
export interface GraphLane {
  readonly label: string;
}

/** The look of a card's outer element; its left border takes the lane's colour. */
export const COMMIT_CARD =
  'flex size-full cursor-pointer flex-col justify-between rounded-md border border-l-4 bg-surface px-2.5 py-2 text-left text-sm shadow-sm hover:bg-surface-muted';

/** Lane colours, in turn. */
const COLOURS = [
  'var(--color-accent)',
  'var(--color-success)',
  'var(--color-warning)',
  'var(--color-danger)',
  'var(--color-special)',
  'var(--color-fg-muted)',
];

/** What a node of the canvas stands for; what it says is looked up, so it may change in place. */
interface CommitNode {
  readonly kind: 'commit';
  readonly hash: string;
  readonly lane: number;
}
interface LaneNode {
  readonly kind: 'lane';
  readonly lane: number;
}
type CanvasNode = CommitNode | LaneNode;

/** Free space around the drawing, and the tallest the canvas grows, in px. */
const MARGIN = 24;
const TALLEST = 640;
/** The smallest the first view starts at: below it, a card's text is hard to read. */
const READABLE = 0.75;
/** Free space kept over the lane headers, which grow upwards (a source's move asks for a reason). */
const HEADER_SLACK = 48;

/**
 * A commit graph on a canvas (`ngx-vflow`): a card per commit, in its line of history's lane
 * (column), newest at the top, with a line down to each of its parents (`placeCommits`). A card
 * says the commit's short sha, subject, author and time; it is a button, and pressing it emits the
 * commit's hash (`toggle`). For each hash in `expanded` the `expansion` template is drawn below the
 * canvas, in the graph's order, with a button that closes it (`toggle` again). A card with `more`
 * has a button on its lower edge (emits `more`), for commits the caller keeps folded away.
 *
 * Given `lanes`, a legend above names each lane in its colour; given `header` too, each lane has it
 * at its top on the canvas instead.
 *
 * The canvas is for reading: dragging pans it, a pinch or Ctrl and the wheel zooms, as do its
 * buttons, and the wheel alone scrolls the page. No card moves and no line can be drawn. A graph
 * wider than the page starts zoomed out to fit, as far as it stays readable. A card that takes the
 * keyboard's focus outside the view is brought into it.
 *
 * With `scrolled` the graph is drawn whole in a box that scrolls as any other does, by wheel, finger
 * or keyboard, for a long history: the canvas then takes no gesture and has no zoom buttons.
 *
 * Given `cardFrame`, that template draws each card's outer element instead of the button (a link to
 * the commit's page). Its context is the entry, `body` (what the card says, to be drawn inside) and
 * `colour` (the lane's); it takes its look from `COMMIT_CARD`.
 *
 * Given `project` (a slug), each subject's work ids of that project (`qits-1897`) are work
 * references (`<qits-commit-message>`): a brief of the item in a popover on hover, or on a tap,
 * which then does not press the card. Without one, the subject is plain text.
 */
@Component({
  selector: 'ui-commit-graph',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, QitsCommitMessage, Vflow],
  providers: [
    provideVflow(
      withAccessibility({
        flowLabel: 'Commit graph',
        nodeLabel: (node) => {
          const data = node.data?.() as CanvasNode | undefined;
          return data?.kind === 'commit' ? `Commit ${data.hash.slice(0, 7)}` : 'Lane';
        },
        nodeInstructions: '',
        edgeInstructions: '',
        movementUnavailable: '',
        selectionUnavailable: '',
      }),
    ),
  ],
  host: { class: 'block' },
  template: `
    @if (!header() && lanes().length) {
      <ul class="m-0 mb-1 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 text-xs" aria-label="Lanes">
        @for (lane of lanes(); track $index) {
          <li class="flex items-center gap-1 font-mono">
            <span
              class="inline-block size-2.5 rounded-full"
              [style.background-color]="colourOf($index)"
              aria-hidden="true"
            ></span>
            {{ lane.label }}
          </li>
        }
      </ul>
    }
    @if (graph().rows.length) {
      <div
        #canvas
        class="relative rounded-md border border-line-subtle"
        [class]="scrolled() ? 'max-h-[80dvh] overflow-auto' : 'overflow-hidden'"
        [style.height.px]="scrolled() ? null : height()"
      >
        <vflow
          [style.width.px]="scrolled() ? drawing().width : null"
          [style.height.px]="scrolled() ? drawing().height : null"
          class="block size-full min-w-full [--v-background-pattern:var(--color-line)] [--v-background:var(--color-surface)]"
          [nodes]="nodes()"
          [edges]="edges()"
          [background]="background"
          [minZoom]="0.2"
          [maxZoom]="1.5"
          [zoomOnScroll]="false"
          [zoomOnPinch]="!scrolled()"
          [zoomOnDoubleClick]="!scrolled()"
          [panOnDrag]="!scrolled()"
          [nodesDraggable]="false"
          [nodesSelectable]="false"
          [nodesFocusable]="false"
          [edgesSelectable]="false"
          [edgesFocusable]="false"
          (initialized)="frame()"
        >
          <svg:path
            *vEdge="let line of edges()"
            fill="none"
            stroke-width="2"
            [attr.d]="line.path()"
            [attr.stroke]="colourOf(line.data().lane)"
          />

          <div
            *vNode="let node of nodes(); when: isLane"
            class="flex flex-col justify-end pb-2"
            [style.width.px]="card.width"
            [style.height.px]="headerHeight"
          >
            <div
              class="border-b-2 bg-surface px-1 pb-1"
              vNoPan
              data-lane-header
              [style.border-color]="colourOf(node.data().lane)"
            >
              <ng-container
                [ngTemplateOutlet]="header() ?? null"
                [ngTemplateOutletContext]="{
                  $implicit: lanes()[node.data().lane],
                  index: node.data().lane,
                }"
              />
            </div>
          </div>

          <ng-template let-node vNode [vNodeOf]="nodes()" [vNodeWhen]="isCommit">
            @let hash = node.data().hash;
            @let colour = colourOf(node.data().lane);
            @let open = expanded().has(hash);
            @if (entryOf().get(hash); as entry) {
              <div class="relative" [style.width.px]="card.width" [style.height.px]="card.height">
                <span
                  vHandle
                  handleType="target"
                  position="top"
                  class="pointer-events-none size-px opacity-0"
                  [canStart]="false"
                  [canAccept]="false"
                ></span>
                <ng-template #body>
                  <span class="block w-full truncate text-fg" [title]="entry.subject"
                    ><qits-commit-message [message]="entry.subject" [project]="project()"
                  /></span>
                  <span class="flex w-full items-center gap-2 text-xs text-fg-muted">
                    <span class="shrink-0 font-mono text-fg-soft" [title]="entry.hash">{{
                      entry.shortHash
                    }}</span>
                    @if (entry.label) {
                      <span
                        class="min-w-0 truncate rounded border px-1 font-mono text-[0.6875rem] leading-4"
                        [style.border-color]="colour"
                        [style.color]="colour"
                        [title]="entry.label"
                        >{{ entry.label }}</span
                      >
                    }
                    <span class="min-w-0 flex-1 truncate" [title]="entry.author">{{
                      entry.author
                    }}</span>
                    <span class="shrink-0 whitespace-nowrap" [title]="entry.title">{{
                      entry.when
                    }}</span>
                  </span>
                </ng-template>
                @if (cardFrame(); as frame) {
                  <ng-container
                    [ngTemplateOutlet]="frame"
                    [ngTemplateOutletContext]="{ $implicit: entry, body, colour }"
                  />
                } @else {
                  <button
                    type="button"
                    [class]="[look, open ? 'border-accent' : 'border-line']"
                    [style.border-left-color]="colour"
                    [attr.aria-expanded]="open"
                    [attr.data-commit]="hash"
                    (click)="toggle.emit(hash)"
                    (focus)="reveal(hash)"
                  >
                    <ng-container [ngTemplateOutlet]="body" />
                  </button>
                }
                @if (entry.more) {
                  <button
                    type="button"
                    class="absolute right-2 bottom-0 translate-y-1/2 cursor-pointer rounded border border-dashed border-line-strong bg-surface px-2 text-xs text-fg-soft hover:bg-surface-muted"
                    (click)="more.emit(hash)"
                  >
                    {{ entry.more }}
                  </button>
                }
                <span
                  vHandle
                  handleType="source"
                  position="bottom"
                  class="pointer-events-none size-px opacity-0"
                  [canStart]="false"
                  [canAccept]="false"
                ></span>
              </div>
            }
          </ng-template>

          <div
            vPanel="bottom-right"
            [class.hidden]="scrolled()"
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
    }
    @for (entry of openEntries(); track entry.hash) {
      <section
        class="mt-3 rounded-md border border-line-subtle px-3 py-2"
        [attr.aria-label]="'Changes of ' + entry.shortHash"
      >
        <div class="mb-1 flex items-center gap-2 text-sm">
          <span class="shrink-0 font-mono text-fg-soft" [title]="entry.hash">{{
            entry.shortHash
          }}</span>
          <span class="min-w-0 flex-1 truncate font-semibold" [title]="entry.subject">{{
            entry.subject
          }}</span>
          <button
            type="button"
            class="shrink-0 cursor-pointer rounded border border-line bg-surface px-2 text-xs text-fg-soft hover:bg-surface-muted"
            [attr.aria-label]="'Close the changes of ' + entry.shortHash"
            [attr.aria-expanded]="true"
            (click)="toggle.emit(entry.hash)"
          >
            Close
          </button>
        </div>
        <ng-container
          [ngTemplateOutlet]="expansion() ?? null"
          [ngTemplateOutletContext]="{ $implicit: entry.hash }"
        />
      </section>
    }
  `,
})
export class CommitGraphView {
  readonly graph = input.required<CommitGraph>();
  /** What each card says, by its hash. */
  readonly entries = input.required<readonly GraphEntry[]>();
  /** The hashes of the opened commits. */
  readonly expanded = input<ReadonlySet<string>>(new Set());
  /** Drawn below the canvas for each opened commit, with its hash. */
  readonly expansion = input<TemplateRef<unknown>>();
  readonly toggle = output<string>();
  /** The lanes, in order: a legend, or with `header`, a header at the top of each lane. */
  readonly lanes = input<readonly GraphLane[]>([]);
  /** Drawn at the top of each lane, with the lane and its index. */
  readonly header = input<TemplateRef<unknown>>();
  /** Draws the whole graph in a box that scrolls, instead of a canvas to pan and zoom. */
  readonly scrolled = input(false);
  /** Draws a card's outer element, with a `CardFrame` as its context; none draws a button. */
  readonly cardFrame = input<TemplateRef<CardFrame>>();
  /** A card's `more` button was pressed. */
  readonly more = output<string>();
  /** The slug of the project whose work ids the subjects name; none draws them as plain text. */
  readonly project = input<string | undefined>(undefined);

  private readonly flow = viewChild(VflowComponent);
  private readonly canvas = viewChild<ElementRef<HTMLElement>>('canvas');

  protected readonly look = COMMIT_CARD;
  protected readonly card = CARD;
  protected readonly headerHeight = HEADER_HEIGHT;
  protected readonly background = { type: 'dots' } as const;
  protected readonly controls = [
    { text: '−', label: 'Zoom out', press: () => void this.flow()?.zoomOut() },
    { text: '+', label: 'Zoom in', press: () => void this.flow()?.zoomIn() },
    { text: 'Fit', label: 'Show the whole graph', press: () => void this.fit() },
  ];

  protected readonly isLane = (data: CanvasNode): data is LaneNode => data.kind === 'lane';
  protected readonly isCommit = (data: CanvasNode): data is CommitNode => data.kind === 'commit';

  protected colourOf(lane: number): string {
    return COLOURS[lane % COLOURS.length];
  }

  protected readonly entryOf = computed(
    () => new Map(this.entries().map((entry) => [entry.hash, entry])),
  );

  protected readonly openEntries = computed(() =>
    this.graph().rows.flatMap(({ hash }) => {
      const entry = this.expanded().has(hash) ? this.entryOf().get(hash) : undefined;
      return entry ? [entry] : [];
    }),
  );

  private readonly headed = computed(() => !!this.header() && this.lanes().length > 0);
  private readonly size = computed(() =>
    graphSize(this.graph(), this.lanes().length, this.headed()),
  );
  /** How the first view was framed: its zoom, and the height of the tallest header then. */
  private readonly framed = signal({ zoom: 1, header: HEADER_HEIGHT });
  protected readonly height = computed(() => {
    const { zoom, header } = this.framed();
    const unused = this.headed() ? HEADER_HEIGHT - header : 0;
    return Math.min((this.size().height - unused) * zoom + 2 * MARGIN, TALLEST);
  });

  /** The size of the whole drawing on the screen, its margins included. */
  protected readonly drawing = computed(() => {
    const { zoom } = this.framed();
    return {
      width: this.size().width * zoom + 2 * MARGIN,
      height: this.size().height * zoom + 2 * MARGIN,
    };
  });

  /** The headers and the cards. A node that stays where it was is kept, so its element is too. */
  protected readonly nodes = linkedSignal<readonly Placed[], Node<CanvasNode>[]>({
    source: () => [
      ...(this.headed()
        ? this.lanes().map((_, lane) => ({
            id: `lane-${lane}`,
            point: { x: cardAt({ lane, level: 0 }).x, y: -HEADER_HEIGHT },
            data: { kind: 'lane', lane } as const,
          }))
        : []),
      ...this.graph().rows.map((row) => ({
        id: row.hash,
        point: cardAt(row),
        data: { kind: 'commit', hash: row.hash, lane: row.lane } as const,
      })),
    ],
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

  protected readonly edges = linkedSignal<readonly GraphLine[], Edge<GraphLine>[]>({
    source: () => graphLines(this.graph()),
    computation: (lines, previous) => {
      const known = new Map(previous?.value.map((edge) => [edge.id, edge]));
      return lines.map((line) => {
        const kept = known.get(line.id);
        return kept && untracked(kept.data!).path === line.path
          ? kept
          : createEdge<GraphLine>({
              id: line.id,
              source: line.from,
              target: line.to,
              curve: () => ({ path: line.path }),
              data: line,
            });
      });
    },
  });

  /** The first view: the newest commits at the top, zoomed out to the width while readable. */
  protected frame(): void {
    const canvas = this.canvas()?.nativeElement;
    if (!canvas?.clientWidth) return;
    const width = canvas.clientWidth;
    const size = this.size();
    const zoom = Math.min(1, Math.max(READABLE, (width - 2 * MARGIN) / size.width));
    const tallest = Math.max(
      0,
      ...[...canvas.querySelectorAll<HTMLElement>('[data-lane-header]')].map(
        (header) => header.offsetHeight,
      ),
    );
    const header = !this.headed()
      ? 0
      : this.scrolled()
        ? HEADER_HEIGHT
        : Math.min(HEADER_HEIGHT, tallest + HEADER_SLACK);
    this.framed.set({ zoom, header });
    this.start = {
      x: Math.max(MARGIN, (width - size.width * zoom) / 2),
      y: MARGIN + header * zoom,
      zoom,
    };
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

  protected fit(): Promise<boolean> | undefined {
    return this.flow()?.fitView({ maxZoom: 1, padding: 0.05 });
  }

  /** Brings a card that took the focus outside the view into its middle. */
  protected reveal(hash: string): void {
    const canvas = this.canvas()?.nativeElement;
    const flow = this.flow();
    const row = this.graph().rows.find((candidate) => candidate.hash === hash);
    if (!canvas || !flow || !row || this.scrolled()) return;
    const { x, y, zoom } = flow.viewport();
    const at = cardAt(row);
    const left = at.x * zoom + x;
    const top = at.y * zoom + y;
    const outside =
      left < 0 ||
      top < 0 ||
      left + CARD.width * zoom > canvas.clientWidth ||
      top + CARD.height * zoom > canvas.clientHeight;
    if (!outside) return;
    void flow.setCenter({ x: at.x + CARD.width / 2, y: at.y + CARD.height / 2 });
  }
}

/** A node before it is made: its id, its place and what it stands for. */
interface Placed {
  readonly id: string;
  readonly point: Point;
  readonly data: CanvasNode;
}
