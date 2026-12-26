import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  input,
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
  provideVflow,
  Vflow,
  VflowComponent,
  type ViewportState,
  withAccessibility,
} from 'ngx-vflow';
import type { DiagramColumn, DiagramRelation, DiagramTable } from '$core/contracts/er-diagram';
import { CalmZoom } from '$ui/dom/calm-zoom';
import { keyCards, linesOf, relatedCards } from './entity-cards';
import {
  type CardWidths,
  drawAround,
  drawUnit,
  lastKeyRow,
  type PlacedCard,
} from './entity-layout';

/** What the `link` template is given: the table, and what the tooltip of its card says. */
export interface EntityLink {
  readonly $implicit: string;
  readonly title: string;
}

/** What became of a table, on its card: the word, or on a narrow canvas the sign alone. */
export interface EntitySign {
  readonly sign: string;
  readonly word: string;
  readonly tone: 'ok' | 'failed' | 'neutral';
}

/** The colours of a card with a sign, and of the sign. */
const SIGNED: Readonly<
  Record<EntitySign['tone'], { readonly box: string; readonly text: string }>
> = {
  ok: { box: 'border-success bg-success-soft', text: 'text-success-strong' },
  failed: { box: 'border-danger bg-danger-soft', text: 'text-danger-strong' },
  neutral: { box: 'border-accent bg-accent-soft', text: 'text-fg' },
};

/** Free space around the drawing, in px; and the strip below it for the zoom buttons. */
const MARGIN = 12;
const CONTROLS = 28;
/** The room assumed where none can be measured. */
const DEFAULT_ROOM = 960;
/** Below this width the cards are narrower and do not say the columns' types; from the other on wider. */
const NARROW = 560;
const ROOMY = 1040;
const MIDDLE = 232;
/** The smallest size the canvas shows a drawing at. */
const SMALLEST = 0.2;

interface CardData {
  readonly name: string;
}
interface LineData {
  readonly id: string;
}

/**
 * The tables of a persistence unit on a canvas (`ngx-vflow`, qits-5221): a card per table with its
 * columns, and a line per foreign key, from its column's row to the head or key of the table it
 * points at. A line is dashed when its foreign key may be empty.
 *
 * With `about`, that table stands in the middle with every column, and only the tables it is related
 * to around it, shared between its two sides, or in one column where the canvas is too narrow for
 * three. Without it, the whole unit is drawn with each table's keys: every group of connected tables around its busiest one (or
 * around `centre`), in two columns on a phone, and the tables without a relation below them.
 *
 * `link` draws a table's name for the tables in `linked`: a link whose `after:absolute after:inset-0`
 * makes the whole card the link. A table that is not in `linked` has its name alone. The tables in
 * `marked` stand out. With `signs`, a table in it says what became of it, and the others are plain.
 *
 * `entity-layout.ts` says where everything stands, from the numbers of rows and the canvas's width
 * alone. The canvas is for reading: dragging pans it; a pinch, Ctrl and the wheel or its buttons zoom; the
 * wheel alone scrolls the page. Pointing at a card, or focusing it, brings out its lines. A link that
 * takes the focus outside the view is brought into it.
 */
@Component({
  selector: 'ui-entity-graph',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CalmZoom, NgTemplateOutlet, Vflow],
  providers: [
    provideVflow(
      withAccessibility({
        flowLabel: 'Tables and their foreign keys',
        nodeLabel: (node) => `Table ${(node.data?.() as CardData | undefined)?.name ?? ''}`,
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
      class="relative overflow-hidden rounded-md border border-line max-sm:max-h-[80dvh]"
      [style.height.px]="height()"
      data-canvas
    >
      @if (room()) {
        <vflow
          class="absolute inset-0 block size-full [--v-background-pattern:var(--color-line)] [--v-background:var(--color-surface-subtle)]"
          [nodes]="nodes()"
          [edges]="edges()"
          [background]="background"
          [minZoom]="smallest"
          [maxZoom]="1.5"
          [nodesDraggable]="false"
          [nodesSelectable]="false"
          [nodesFocusable]="false"
          [edgesSelectable]="false"
          [edgesFocusable]="false"
          (initialized)="frame()"
        >
          <svg:g *vEdge="let edge of edges()">
            @if (lineOf().get(edge.data().id); as line) {
              <svg:g
                [class]="toneOf(line)"
                [attr.data-line]="line.id"
                [attr.data-from]="line.from"
                [attr.data-to]="line.to"
              >
                <svg:path
                  class="fill-none stroke-current"
                  stroke-width="1.5"
                  [attr.d]="line.path"
                  [attr.stroke-dasharray]="line.optional ? '5 4' : null"
                />
                <svg:path class="fill-current stroke-none" [attr.d]="line.head" />
              </svg:g>
            }
          </svg:g>

          <ng-template let-node vNode [vNodeOf]="nodes()">
            @if (titleText(); as text) {
              @if (node.data().name === titleKey) {
                <p class="m-0 text-xs font-semibold whitespace-nowrap text-fg-soft">{{ text }}</p>
              }
            }
            @if (cardOf().get(node.data().name); as card) {
              <div class="relative" [style.width.px]="card.width" [style.height.px]="card.height">
                <span
                  vHandle
                  handleType="target"
                  position="left"
                  class="pointer-events-none size-px opacity-0"
                  [canStart]="false"
                  [canAccept]="false"
                ></span>
                <div
                  class="relative box-border flex size-full flex-col overflow-hidden rounded-md border text-xs leading-[18px] text-fg"
                  [class]="boxClass(card.name)"
                  [attr.data-table]="card.name"
                  [attr.title]="card.linked ? null : card.title"
                  (mouseenter)="active.set(card.name)"
                  (mouseleave)="active.set('')"
                  (focusin)="active.set(card.name); reveal(card)"
                  (focusout)="active.set('')"
                >
                  <p
                    class="m-0 box-border flex h-[26px] shrink-0 items-center px-2 font-semibold"
                    [class]="card.name === about() ? 'text-sm' : ''"
                  >
                    @if (card.linked) {
                      <ng-container
                        [ngTemplateOutlet]="link() ?? null"
                        [ngTemplateOutletContext]="{ $implicit: card.name, title: card.title }"
                      />
                    } @else {
                      <span class="truncate" [title]="card.name">{{ card.name }}</span>
                    }
                    @if (signs().get(card.name); as sign) {
                      <span
                        class="ml-auto shrink-0 pl-1.5 text-[11px] font-bold"
                        [class]="signed[sign.tone].text"
                        [title]="sign.word"
                        data-sign
                      >
                        @if (narrow()) {
                          <span aria-hidden="true">{{ sign.sign }}</span
                          ><span class="sr-only">{{ sign.word }}</span>
                        } @else {
                          {{ sign.word }}
                        }
                      </span>
                    }
                  </p>
                  @if (card.rows.length || card.keyRoom) {
                    <ul class="m-0 list-none p-0" [attr.aria-label]="'Columns of ' + card.name">
                      @for (row of card.rows; track row.name) {
                        <li
                          class="box-border flex h-[18px] items-center gap-1.5 px-2 font-mono text-[11px]"
                          [class]="row.primary || row.foreign ? 'text-fg' : 'text-fg-muted'"
                          [title]="about() === card.name ? tipOf(row) : ''"
                        >
                          <span class="min-w-0 flex-1 truncate">{{ row.name }}</span>
                          @if (types()) {
                            <span class="max-w-[45%] shrink-0 truncate text-[10px] text-fg-muted">{{
                              row.type
                            }}</span>
                          }
                          @if (row.primary) {
                            <abbr
                              class="shrink-0 font-sans text-[9px] font-bold text-fg-soft no-underline"
                              title="Primary key"
                              >PK</abbr
                            >
                          }
                          @if (row.foreign) {
                            <abbr
                              class="shrink-0 font-sans text-[9px] font-bold text-accent no-underline"
                              title="Foreign key"
                              >FK</abbr
                            >
                          }
                        </li>
                        @if (card.keyRoom && $index === card.keyEnd) {
                          <li
                            class="box-border overflow-hidden px-2 text-[11px] text-fg-muted"
                            [style.height.px]="card.keyRoom"
                          >
                            @if (card.keyRoom >= 18) {
                              {{ card.pointing }} foreign keys point here
                            }
                          </li>
                        }
                      }
                    </ul>
                  }
                  @if (card.more) {
                    <p class="m-0 h-[18px] shrink-0 px-2 text-[11px] text-fg-muted">
                      +{{ card.left.length }} more
                    </p>
                  }
                  @if (card.refers) {
                    <span class="sr-only">{{ card.refers }}</span>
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
      }
    </div>
  `,
})
export class EntityGraph {
  readonly tables = input.required<readonly DiagramTable[]>();
  readonly relations = input.required<readonly DiagramRelation[]>();
  /** The table to stand in the middle, with only what it is related to around it. */
  readonly about = input<string>();
  /** Of a whole unit, the table its group is drawn around. */
  readonly centre = input<string>();
  /** The tables that stand out; the lines at them are brought out and the others faded. */
  readonly marked = input<ReadonlySet<string>>(new Set());
  /** The tables with a page to open. */
  readonly linked = input<ReadonlySet<string>>(new Set());
  readonly link = input<TemplateRef<EntityLink>>();

  /** What became of the tables that changed, by name; without any, no card has a sign. */
  readonly signs = input<ReadonlyMap<string, EntitySign>>(new Map());

  private readonly flow = viewChild(VflowComponent);
  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');

  protected readonly background = { type: 'dots' } as const;
  protected readonly smallest = SMALLEST;
  protected readonly signed = SIGNED;
  protected readonly titleKey = ' alone';
  protected readonly controls = [
    { text: '−', label: 'Zoom out', press: () => void this.flow()?.zoomOut() },
    { text: '+', label: 'Zoom in', press: () => void this.flow()?.zoomIn() },
    {
      text: 'Fit',
      label: 'Show the whole graph',
      press: () => void this.flow()?.fitView({ maxZoom: 1, padding: 0.03 }),
    },
  ];

  /** The canvas's width, once it is there. */
  protected readonly room = signal(0);

  /** The table pointed at, or holding the focus. */
  protected readonly active = signal('');

  protected readonly narrow = computed(() => (this.room() || DEFAULT_ROOM) - 2 * MARGIN < NARROW);
  /** Whether the cards say each column's type. */
  protected readonly types = computed(() => this.about() !== undefined && !this.narrow());

  /** The width there is for the drawing, and the cards' widths in it. */
  private readonly fitted = computed((): { room: number; widths: CardWidths } => {
    const room = (this.room() || DEFAULT_ROOM) - 2 * MARGIN;
    const card = this.narrow() ? 148 : room < ROOMY ? 184 : 208;
    const middle = this.about() === undefined || this.narrow() ? card : MIDDLE;
    return { room, widths: { card, middle } };
  });

  private readonly cards = computed(() => {
    const about = this.about();
    const { room, widths } = this.fitted();
    return about === undefined
      ? keyCards(this.tables(), this.relations())
      : relatedCards(about, this.tables(), this.relations(), widths, room);
  });

  private readonly drawing = computed(() => {
    const about = this.about();
    const { room, widths } = this.fitted();
    const lines = linesOf(this.relations());
    if (about === undefined) return drawUnit(this.cards(), lines, widths, room, this.centre());
    return { ...drawAround(about, this.cards(), lines, widths, room), title: null };
  });

  /** Everything a card shows, by its table. */
  protected readonly cardOf = computed(() => {
    const inputs = new Map(this.cards().map((card) => [card.name, card]));
    const relations = this.relations();
    return new Map(
      this.drawing().cards.map((placed) => {
        const { rows, left, more } = inputs.get(placed.name)!;
        const own = relations.filter(({ from }) => from === placed.name);
        const refers = own.map(({ columns, to }) => `${columns.join(', ')} points at ${to}.`);
        return [
          placed.name,
          {
            ...placed,
            rows,
            left,
            more,
            keyEnd: lastKeyRow(rows),
            pointing: relations.filter(({ to }) => to === placed.name).length,
            linked: this.linked().has(placed.name),
            refers: refers.join(' '),
            title: [
              placed.name,
              ...[...rows, ...left].map((column) => `  ${this.tipOf(column)}`),
            ].join('\n'),
          },
        ];
      }),
    );
  });

  protected readonly lineOf = computed(() => {
    const relations = this.relations();
    const known = new Map(linesOf(relations).map((line, index) => [line.id, relations[index]]));
    return new Map(
      this.drawing().lines.map((line) => {
        const { from, to, optional } = known.get(line.id)!;
        return [line.id, { ...line, from, to, optional }];
      }),
    );
  });

  protected readonly titleText = computed(() => {
    const { title, cards, lines } = this.drawing();
    if (!title) return '';
    const touched = new Set(
      lines.flatMap(({ id }) => {
        const line = this.lineOf().get(id)!;
        return [line.from, line.to];
      }),
    );
    const alone = cards.length - touched.size;
    return alone === 1
      ? '1 table without a foreign key to or from it'
      : `${alone} tables without a foreign key to or from them`;
  });

  private readonly zoom = signal(1);
  protected readonly height = computed(
    () => Math.ceil(this.drawing().height * this.zoom()) + 2 * MARGIN + CONTROLS,
  );

  protected readonly nodes = computed((): Node<CardData>[] => {
    const { cards, title } = this.drawing();
    return [
      ...cards.map(({ name, x, y }) =>
        createNode<CardData>({ id: `table ${name}`, point: { x, y }, data: { name } }),
      ),
      ...(title
        ? [createNode<CardData>({ id: 'title', point: title, data: { name: this.titleKey } })]
        : []),
    ];
  });

  protected readonly edges = computed((): Edge<LineData>[] =>
    [...this.lineOf().values()].map((line) =>
      createEdge<LineData>({
        id: line.id,
        source: `table ${line.from}`,
        target: `table ${line.to}`,
        curve: () => ({ path: line.path }),
        data: { id: line.id },
      }),
    ),
  );

  /** The table whose lines are brought out: the one pointed at, else the page's own. */
  private readonly foremost = computed((): ReadonlySet<string> => {
    const active = this.active();
    if (active) return new Set([active]);
    const about = this.about();
    return about === undefined ? this.marked() : new Set([about]);
  });

  protected toneOf({ from, to }: { readonly from: string; readonly to: string }): string {
    const foremost = this.foremost();
    if (!foremost.size) return 'text-accent-muted';
    return foremost.has(from) || foremost.has(to) ? 'text-accent' : 'text-accent-muted opacity-40';
  }

  protected boxClass(name: string): string {
    const signs = this.signs();
    const sign = signs.get(name);
    if (sign) return SIGNED[sign.tone].box;
    if (signs.size) return 'border-line-strong bg-surface';
    if (name === this.about() || this.marked().has(name)) {
      return 'border-accent bg-accent-soft';
    }
    return this.linked().has(name)
      ? 'border-line-strong bg-surface hover:border-accent focus-within:border-accent'
      : 'border-line-strong border-dashed bg-surface';
  }

  protected tipOf({ name, type, primary, foreign, unique, note }: DiagramColumn): string {
    const keys = [primary && 'primary key', foreign && 'foreign key', unique && 'unique', note];
    return [`${name} ${type}`, ...keys.filter(Boolean)].join(', ');
  }

  /**
   * The first view: the whole width of the drawing, so nothing is hidden at a side. That it stays
   * readable is the layout's work (two columns on a phone).
   */
  protected frame(): void {
    const { clientWidth } = this.canvas().nativeElement;
    if (!clientWidth) return;
    const { width } = untracked(this.drawing);
    const zoom = Math.min(1, Math.max(SMALLEST, (clientWidth - 2 * MARGIN) / width));
    this.zoom.set(zoom);
    const x = Math.max(MARGIN, (clientWidth - width * zoom) / 2);
    this.start = { x, y: MARGIN, zoom };
    void this.flow()?.setViewport(this.start);
  }

  /** The first view, while the reader has not moved it. */
  private start?: ViewportState;

  private unmoved(): boolean {
    const now = untracked(() => this.flow()?.viewport());
    const { start } = this;
    return !start || (now?.x === start.x && now.y === start.y && now.zoom === start.zoom);
  }

  constructor() {
    // Another drawing is seen from its start.
    let drawn: unknown;
    effect(() => {
      const names = this.drawing()
        .cards.map(({ name }) => name)
        .join(' ');
      if (names !== drawn || this.unmoved()) this.frame();
      drawn = names;
    });

    effect((onCleanup) => {
      const canvas = this.canvas().nativeElement;
      const measure = () => this.room.set(canvas.clientWidth || DEFAULT_ROOM);
      measure();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(measure);
      observer.observe(canvas);
      onCleanup(() => observer.disconnect());
    });
  }

  /** Brings a card whose link took the focus outside the view into it. */
  protected reveal(card: PlacedCard): void {
    const canvas = this.canvas().nativeElement.getBoundingClientRect();
    const flow = this.flow();
    if (!flow) return;
    const { x, y, zoom } = flow.viewport();
    // On a canvas taller than the window, only what the canvas itself cuts off counts.
    const shift = (from: number, size: number, room: number) =>
      from < 0 ? MARGIN - from : from + size > room ? room - MARGIN - from - size : 0;
    const by = {
      x: shift(card.x * zoom + x, card.width * zoom, canvas.width),
      y: shift(card.y * zoom + y, card.height * zoom, canvas.height),
    };
    if (by.x || by.y) void flow.setViewport({ x: x + by.x, y: y + by.y, zoom });
  }
}
