import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import { BOARD_COLUMNS } from '$core/work/work-statuses';
import { withLeaving, type RowState } from '$core/work/leaving';
import { workAnchor, WorkReorders, type WorkMove } from '$core/work/work-reorder';
import type { WorkNode } from '$core/work/work-tree';
import { Board, type BoardColumnSpec } from '$ui/components/board/board';
import { SelectionHighlight } from '$ui/components/highlight/highlight';
import { ReorderList } from '$ui/components/reorder/reorder';
import { EpicCard } from '$patterns/work/epic-card/epic-card';
import { TicketCard } from '$patterns/work/ticket-card/ticket-card';
import { WORK_MARKS } from '$core/work/work-marks';

/** How many items of `tree` (not context) sit in each of the board's columns. */
export function columnCounts(tree: readonly WorkNode[]): readonly number[] {
  const counts = BOARD_COLUMNS.map(() => 0);
  const walk = (node: WorkNode) => {
    if (!node.context && node.column !== undefined) counts[node.column]++;
    node.children.forEach(walk);
  };
  tree.forEach(walk);
  return counts;
}

/**
 * The Work board: the board's work tree (`WorkGraph.tree('board')`) over the status columns, each
 * column headed with how many items sit in it. Each top-level epic is an `app-epic-card` (a lane,
 * with its features and tasks), anything else an `app-ticket-card`. At least 40rem wide: In
 * Progress draws it from `md` up, and below that the same tree stacked (`app-work-list`, view
 * `board`; qits-1861).
 *
 * A node that leaves the tree (verified, here or in another tab) stays in its place while it
 * shrinks away, and goes when it has (`withLeaving`). No scrolling or clipping box around the
 * board: an expand button sits on a lane's edge, partly outside it, and must stay clickable.
 *
 * The card, row or lane the text selection is in is highlighted (`SelectionHighlight`), so a
 * find-in-page step shows which card it landed in.
 *
 * The top-level epics and tickets are one reorder list (`uiReorderList`, qits-753): an open one is
 * dragged by its handle, and a drop is sent as its place among the drawn items (`WorkReorders`). An
 * epic's features and tasks are not dragged here; they keep the trees' order. A refused drop says
 * why above the board, in the service's words, until the next drop.
 */
@Component({
  selector: 'app-kanban-board',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Board, EpicCard, ReorderList, TicketCard],
  hostDirectives: [SelectionHighlight],
  host: { class: 'block' },
  template: `
    <p role="alert" class="m-0 mb-4 text-sm text-danger" [class.hidden]="!reorders.refusal()">
      {{ reorders.refusal() }}
    </p>
    <ui-board
      class="min-w-[40rem]"
      [attr.data-qits-source]="marks.source"
      data-qits-derived="status"
      [columns]="columns()"
      gutter
      uiReorderList
      reorderLabel="Board"
      [reorderAllows]="allows"
      (reordered)="move($event)"
    >
      @for (row of rows(); track row.node.entry.qualifiedId) {
        @if (row.node.entry.archetype === 'EPIC') {
          <app-epic-card
            [node]="row.node"
            [leaving]="row.leaving"
            (left)="drop(row.node.entry.qualifiedId)"
          />
        } @else {
          <app-ticket-card
            [node]="row.node"
            [leaving]="row.leaving"
            (left)="drop(row.node.entry.qualifiedId)"
          />
        }
      }
    </ui-board>
  `,
})
export class KanbanBoard {
  /** The data marks of the work it draws (`work-marks.ts`). */
  protected readonly marks = WORK_MARKS;

  /** The board's work tree: its top-level nodes, in order. */
  readonly tree = input.required<readonly WorkNode[]>();

  /**
   * The top-level nodes as drawn: the tree's, plus any that just left it, kept in place while they
   * shrink away (`leaving`) and dropped on `left`.
   */
  protected readonly rows = linkedSignal<readonly WorkNode[], readonly RowState[]>({
    source: this.tree,
    computation: (next, previous) => withLeaving(previous?.value ?? [], next),
  });

  protected readonly reorders = inject(WorkReorders);

  /** Whether a drop is offered: only next to an item of the same project (`workAnchor`, qits-5892). */
  protected readonly allows = (from: number, to: number): boolean =>
    !!workAnchor(
      this.rows().map((row) => row.node),
      { from, to },
    );

  /** A drop among the drawn items, the leaving ones included: they are still on the board. */
  protected move(move: WorkMove): void {
    this.reorders.move(
      this.rows().map((row) => row.node),
      move,
    );
  }

  protected drop(id: string | null | undefined): void {
    this.rows.update((rows) => rows.filter((row) => row.node.entry.qualifiedId !== id));
  }

  /** The columns, each with how many items sit in it. */
  protected readonly columns = computed((): readonly BoardColumnSpec[] => {
    const counts = columnCounts(this.tree());
    return BOARD_COLUMNS.map((column, index) => ({
      label: column.label,
      body: column.body,
      header: column.header,
      count: counts[index],
    }));
  });
}
