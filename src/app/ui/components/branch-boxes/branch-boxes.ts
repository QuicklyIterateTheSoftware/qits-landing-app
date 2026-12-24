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
  viewChildren,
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
import type { BranchBox } from '$core/release-requests/branch-boxes';
import { QitsCommitMessage } from '$ui/components/work-refs/commit-message';
import { CalmZoom } from '$ui/dom/calm-zoom';
import { BOX_WIDTH, placeBoxes } from './box-layout';

/** What a commit's card says. */
export interface CommitEntry {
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
}

/** The boxes' colours, in turn. */
const COLOURS = [
  'var(--color-accent)',
  'var(--color-success)',
  'var(--color-warning)',
  'var(--color-danger)',
  'var(--color-special)',
  'var(--color-fg-muted)',
];

/** Free space around the drawing, and the tallest the canvas grows, in px. */
const MARGIN = 24;
const TALLEST = 900;
/** Room under the drawing for the zoom buttons, so they cover no box. */
const CONTROLS = 24;
/** How many commits a box shows at first; of the fold merges, only the newest. */
const FIRST = 5;
/** A box's height until it is measured. */
const GUESSED_HEIGHT = 160;

interface BoxData {
  readonly label: string;
}
interface LineData {
  readonly index: number;
}

/**
 * A release request's branches on a canvas (`ngx-vflow`): a box per branch, holding its commits as
 * cards, the newest at the top. The first, which the others are folded into, stands in the middle and
 * the others around it, each with a line of its own to it; a branch merged into another (`into`)
 * stands next to that one's box and is joined to it. The line of a box whose tip is not folded yet
 * (`pending`) is dashed. `box-layout.ts` says where the boxes stand in less room.
 *
 * `header` is drawn at the top of each box, with the box. A card is a button; pressing it emits the
 * commit's hash (`toggle`), and for each hash in `expanded` the `expansion` template is drawn below
 * the canvas with a button that closes it. A box shows its first commits, and the rest on request.
 *
 * The canvas is for reading: dragging pans it; the wheel, a pinch and its buttons zoom. At the
 * nearest and the furthest the wheel scrolls the page. No box moves and no line can be drawn. What takes
 * the keyboard's focus outside the view is brought into it.
 *
 * Given `project` (a slug), each subject's work ids of that project are work references
 * (`<qits-commit-message>`). Without one, the subject is plain text.
 */
@Component({
  selector: 'ui-branch-boxes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CalmZoom, NgTemplateOutlet, QitsCommitMessage, Vflow],
  providers: [
    provideVflow(
      withAccessibility({
        flowLabel: 'Branches of the release',
        nodeLabel: (node) => `Branch ${(node.data?.() as BoxData | undefined)?.label ?? ''}`,
        nodeInstructions: '',
        edgeInstructions: '',
        movementUnavailable: '',
        selectionUnavailable: '',
      }),
    ),
  ],
  host: { class: 'block' },
  template: `
    @if (boxes().length) {
      <div
        #canvas
        uiCalmZoom
        class="relative max-h-[80dvh] overflow-hidden rounded-md border border-line-subtle"
        [style.height.px]="height()"
      >
        <vflow
          class="block size-full [--v-background-pattern:var(--color-line)] [--v-background:var(--color-surface)]"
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
            fill="none"
            stroke-width="2"
            [attr.d]="line.path()"
            [attr.stroke]="colourOf(line.data().index)"
            [attr.stroke-dasharray]="boxes()[line.data().index]?.pending ? '6 5' : null"
          />

          <ng-template let-node vNode [vNodeOf]="nodes()">
            @if (boxOf().get(node.data().label); as shown) {
              <section
                #box
                class="relative rounded-lg border border-t-4 border-line bg-surface-muted"
                [style.width.px]="boxWidth"
                [style.border-top-color]="colourOf(shown.index)"
                [attr.aria-label]="shown.box.label"
                [attr.data-branch]="shown.box.label"
                (focusin)="reveal($event)"
              >
                <span
                  vHandle
                  handleType="source"
                  position="top"
                  class="pointer-events-none size-px opacity-0"
                  [canStart]="false"
                  [canAccept]="false"
                ></span>
                <div class="px-3 pt-2 pb-2" vNoPan>
                  <ng-container
                    [ngTemplateOutlet]="header() ?? null"
                    [ngTemplateOutletContext]="{ $implicit: shown.box }"
                  />
                </div>
                @if (shown.cards.length) {
                  <ul
                    class="m-0 flex list-none flex-col gap-1.5 px-2 pb-2"
                    [attr.aria-label]="'Commits of ' + shown.box.label"
                  >
                    @for (entry of shown.cards; track entry.hash) {
                      @let open = expanded().has(entry.hash);
                      <li>
                        <button
                          type="button"
                          class="flex w-full cursor-pointer flex-col gap-1 rounded-md border bg-surface px-2.5 py-1.5 text-left text-sm hover:border-line-strong"
                          [class]="open ? 'border-accent' : 'border-line'"
                          [attr.aria-expanded]="open"
                          [attr.data-commit]="entry.hash"
                          (click)="toggle.emit(entry.hash)"
                        >
                          <span class="block w-full truncate text-fg" [title]="entry.subject"
                            ><qits-commit-message [message]="entry.subject" [project]="project()"
                          /></span>
                          <span class="flex w-full items-center gap-2 text-xs text-fg-muted">
                            <span class="shrink-0 font-mono text-fg-soft" [title]="entry.hash">{{
                              entry.shortHash
                            }}</span>
                            @if (entry.label) {
                              <span
                                class="shrink-0 rounded border border-line-strong px-1 text-[0.6875rem] leading-4 text-fg-soft"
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
                        </button>
                      </li>
                    }
                  </ul>
                }
                @if (shown.more) {
                  <button
                    type="button"
                    class="mx-2 mb-2 cursor-pointer rounded border border-dashed border-line-strong bg-surface px-2 py-0.5 text-xs text-fg-soft hover:bg-surface-muted"
                    [attr.aria-expanded]="shown.whole"
                    (click)="showWhole(shown.box.label)"
                  >
                    {{ shown.more }}
                  </button>
                }
                <span
                  vHandle
                  handleType="target"
                  position="bottom"
                  class="pointer-events-none size-px opacity-0"
                  [canStart]="false"
                  [canAccept]="false"
                ></span>
              </section>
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
export class BranchBoxesView {
  /** The branches; the others are folded into the first. */
  readonly boxes = input.required<readonly BranchBox[]>();
  /** What each commit's card says. */
  readonly entries = input.required<readonly CommitEntry[]>();
  /** Drawn at the top of each box, with the box. */
  readonly header = input<TemplateRef<unknown>>();
  /** The hashes of the opened commits. */
  readonly expanded = input<ReadonlySet<string>>(new Set());
  /** Drawn below the canvas for each opened commit, with its hash. */
  readonly expansion = input<TemplateRef<unknown>>();
  readonly toggle = output<string>();
  /** The slug of the project whose work ids the subjects name; none draws them as plain text. */
  readonly project = input<string | undefined>(undefined);

  private readonly flow = viewChild(VflowComponent);
  private readonly canvas = viewChild<ElementRef<HTMLElement>>('canvas');
  private readonly elements = viewChildren<ElementRef<HTMLElement>>('box');

  protected readonly boxWidth = BOX_WIDTH;
  protected readonly background = { type: 'dots' } as const;
  protected readonly controls = [
    { text: '−', label: 'Zoom out', press: () => void this.flow()?.zoomOut() },
    { text: '+', label: 'Zoom in', press: () => void this.flow()?.zoomIn() },
    {
      text: 'Fit',
      label: 'Show every branch',
      press: () => void this.flow()?.fitView({ maxZoom: 1, padding: 0.05 }),
    },
  ];

  protected colourOf(index: number): string {
    return COLOURS[index % COLOURS.length];
  }

  /** The branches whose every commit is shown, by name. */
  private readonly whole = signal<ReadonlySet<string>>(new Set());

  protected showWhole(label: string): void {
    const next = new Set(this.whole());
    if (!next.delete(label)) next.add(label);
    this.whole.set(next);
  }

  private readonly entryOf = computed(
    () => new Map(this.entries().map((entry) => [entry.hash, entry])),
  );

  /** What each box shows, by its branch's name. */
  protected readonly boxOf = computed(
    () =>
      new Map(
        this.boxes().map((box, index) => {
          const whole = this.whole().has(box.label);
          const first = box.folds ? 1 : FIRST;
          const rest = box.hashes.length - first;
          const cards = (whole ? box.hashes : box.hashes.slice(0, first)).flatMap(
            (hash) => this.entryOf().get(hash) ?? [],
          );
          const noun = box.folds ? 'earlier fold' : 'older commit';
          const more =
            rest <= 0 ? '' : `${whole ? 'Hide ' : ''}${rest} ${noun}${rest === 1 ? '' : 's'}`;
          return [box.label, { box, index, whole, cards, more }];
        }),
      ),
  );

  protected readonly openEntries = computed(() =>
    this.boxes().flatMap((box) =>
      box.hashes.flatMap((hash) =>
        this.expanded().has(hash) ? (this.entryOf().get(hash) ?? []) : [],
      ),
    ),
  );

  /** The canvas's width, and each box's height by its branch's name, as measured. */
  private readonly room = signal(0);
  private readonly heights = signal<ReadonlyMap<string, number>>(new Map());

  private readonly layout = computed(() =>
    placeBoxes(
      this.boxes().map(({ label, into, hashes, folds }) => ({
        height: this.heights().get(label) ?? GUESSED_HEIGHT,
        weight: Math.min(hashes.length, folds ? 1 : FIRST),
        under: into === undefined ? undefined : this.boxes().findIndex((box) => box.label === into),
      })),
      this.room() - 2 * MARGIN,
    ),
  );

  private readonly zoom = signal(1);
  protected readonly height = computed(() =>
    Math.min(this.layout().height * this.zoom() + 2 * MARGIN + CONTROLS, TALLEST),
  );

  /** A node per box, kept while its branch is there: an effect moves it. */
  protected readonly nodes = linkedSignal<readonly string[], Node<BoxData>[]>({
    source: computed(() => this.boxes().map((box) => box.label), {
      equal: (a, b) => a.length === b.length && a.every((label, index) => label === b[index]),
    }),
    computation: (labels, previous) => {
      const known = new Map(previous?.value.map((node) => [node.id, node]));
      const { points } = untracked(this.layout);
      return labels.map(
        (label, index) =>
          known.get(label) ??
          createNode<BoxData>({ id: label, point: points[index], data: { label } }),
      );
    },
  });

  protected readonly edges = linkedSignal<
    readonly { readonly id: string; readonly to: string; readonly path: string }[],
    Edge<LineData>[]
  >({
    source: () => {
      const { paths } = this.layout();
      const [first] = this.boxes();
      return this.boxes().map(({ label, into }, index) => ({
        id: label,
        to: into ?? first.label,
        path: paths[index],
      }));
    },
    computation: (lines, previous) => {
      const before = new Map(previous?.source.map((line, index) => [`${index} ${line.id}`, line]));
      const known = new Map(previous?.value.map((edge) => [edge.id, edge]));
      return lines.slice(1).map((line, at) => {
        const index = at + 1;
        const id = `${line.id}>${line.to}`;
        const kept = known.get(id);
        return kept && before.get(`${index} ${line.id}`)?.path === line.path
          ? kept
          : createEdge<LineData>({
              id,
              source: line.id,
              target: line.to,
              curve: () => ({ path: line.path }),
              data: { index },
            });
      });
    },
  });

  /** The first view, while the reader has not moved it. */
  private start?: ViewportState;

  /**
   * The first view: the whole width, and of a drawing taller than the canvas the part around the
   * release's own box.
   */
  protected frame(): void {
    const canvas = this.canvas()?.nativeElement;
    if (!canvas?.clientWidth) return;
    this.room.set(canvas.clientWidth);
    const { width, height, points } = untracked(this.layout);
    const zoom = Math.min(1, (canvas.clientWidth - 2 * MARGIN) / width);
    this.zoom.set(zoom);
    // What the canvas is about to be: its height follows the drawing's.
    const tallest = parseFloat(getComputedStyle(canvas).maxHeight) || Infinity;
    const seen = Math.min(untracked(this.height), tallest) - CONTROLS;
    const [first] = untracked(this.boxes);
    const own = untracked(this.heights).get(first?.label) ?? GUESSED_HEIGHT;
    const centred = seen / 2 - ((points[0]?.y ?? 0) + own / 2) * zoom;
    const y = Math.min(MARGIN, Math.max(centred, seen - MARGIN - height * zoom));
    this.start = { x: (canvas.clientWidth - width * zoom) / 2, y, zoom };
    void this.flow()?.setViewport(this.start);
  }

  /** Whether the view is still the first one. */
  private unmoved(): boolean {
    const now = untracked(() => this.flow()?.viewport());
    const { start } = this;
    return !!start && now?.x === start.x && now.y === start.y && now.zoom === start.zoom;
  }

  constructor() {
    effect(() => {
      const { points } = this.layout();
      this.nodes().forEach((node, index) => {
        const at = untracked(node.point);
        const next = points[index];
        if (next && (at.x !== next.x || at.y !== next.y)) node.point.set(next);
      });
      // Boxes that were measured, or opened, move the release's own: the view stays on it.
      if (this.unmoved()) this.frame();
    });

    // A box is as tall as what it holds: a reason being asked for, a refusal, commits on request.
    effect((onCleanup) => {
      const elements = this.elements().map((element) => element.nativeElement);
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => {
        const heights = new Map(
          elements.map((element) => [element.dataset['branch'] ?? '', element.offsetHeight]),
        );
        const now = untracked(this.heights);
        if (heights.size !== now.size || [...heights].some(([key, h]) => now.get(key) !== h)) {
          this.heights.set(heights);
        }
      });
      elements.forEach((element) => observer.observe(element));
      onCleanup(() => observer.disconnect());
    });

    // A canvas that changes width is laid out for it, and framed again unless the reader moved it.
    effect((onCleanup) => {
      const canvas = this.canvas()?.nativeElement;
      if (!canvas || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => {
        if (canvas.clientWidth === untracked(this.room)) return;
        const unmoved = this.unmoved();
        this.room.set(canvas.clientWidth);
        if (unmoved) this.frame();
      });
      observer.observe(canvas);
      onCleanup(() => observer.disconnect());
    });
  }

  /** Brings what took the focus outside the view into it. */
  protected reveal(event: Event): void {
    const canvas = this.canvas()?.nativeElement.getBoundingClientRect();
    const flow = this.flow();
    if (!canvas || !flow) return;
    const at = (event.target as HTMLElement).getBoundingClientRect();
    const shift = (from: number, to: number, start: number, end: number) =>
      from < start ? start - from + MARGIN : to > end ? end - to - MARGIN : 0;
    const x = shift(at.left, at.right, canvas.left, canvas.right);
    const y = shift(at.top, at.bottom, canvas.top, canvas.bottom);
    if (!x && !y) return;
    const now = flow.viewport();
    void flow.setViewport({ x: now.x + x, y: now.y + y, zoom: now.zoom });
  }
}
