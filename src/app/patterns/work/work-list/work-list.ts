import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
} from '@angular/core';
import { hasEpicBoard } from '$core/work/epic-board';
import { withLeaving, type RowState } from '$core/work/leaving';
import { workAnchor, WorkReorders, type WorkMove } from '$core/work/work-reorder';
import type { WorkNode } from '$core/work/work-tree';
import { SelectionHighlight } from '$ui/components/highlight/highlight';
import { ReorderList } from '$ui/components/reorder/reorder';
import { EpicBoard } from '$patterns/work/epic-board/epic-board';
import { EpicListItem } from '$patterns/work/epic-list-item/epic-list-item';
import { TicketListItem } from '$patterns/work/ticket-list-item/ticket-list-item';
import type { WorkListView } from './work-list-view';
import { WORK_MARKS } from '$core/work/work-marks';
import { EmptyText } from '$ui/components/spinner/empty-text';

/**
 * A list of work, drawn like the board: the Backlog (`WorkGraph.tree('backlog')`), the Acceptance
 * list (`tree('acceptance')`, VERIFIED work; an epic there carries its finish button, a ticket
 * closes on its own and shows a quiet hint instead, qits-150), the Archive
 * (`tree('archive')`), or the board's own tree stacked (`tree('board')`, view `board`: In Progress
 * below `md`, where the board's columns do not fit, qits-1861; each item with its own status). Each top-level epic is an `app-epic-list-item` (a lane, with its features
 * and tasks), anything else an `app-ticket-list-item`, stacked. An empty tree says "Nothing here".
 * Both are always rendered and switched by class, so a server render hydrates as is. The card, row
 * or lane the text selection is in is highlighted (`SelectionHighlight`). With `epicBoards`, an epic
 * on the board (READY_FOR_DEV to VERIFYING) is drawn with its own board instead (`app-epic-board`).
 *
 * A node that leaves the tree (finished, here or in another tab) stays in its place while it
 * shrinks away, and goes when it has (`withLeaving`). No clipping box around the items: the finish
 * button and the drag handle sit on an item's corner, partly outside it, and must stay clickable.
 *
 * The items are a reorder list (`uiReorderList`, qits-753), enabled in the Backlog and on the board
 * only: there an open epic or ticket is dragged by its handle, and a drop is sent as its place
 * among the drawn items (`WorkReorders`). An epic's features and a feature's tasks are lists of
 * their own, enabled in the Backlog only: on the board, as on `app-kanban-board`, they keep the
 * trees' order. A refused drop says why above the list, in the service's words, until the next
 * drop.
 */
@Component({
  selector: 'app-work-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EmptyText, EpicBoard, EpicListItem, ReorderList, TicketListItem],
  hostDirectives: [SelectionHighlight],
  host: { class: 'block' },
  template: `
    <p
      role="alert"
      class="m-0 mb-4 text-sm text-danger"
      [class.hidden]="!reorderable() || !reorders.refusal()"
    >
      {{ reorders.refusal() }}
    </p>
    <div
      class="flex-col gap-12 [&_ui-board-card]:self-stretch"
      [class]="rows().length ? 'flex' : 'hidden'"
      [attr.data-qits-source]="marks.source"
      uiReorderList
      reorderLabel="Work"
      [reorderDisabled]="!reorderable()"
      [reorderAllows]="allows"
      (reordered)="move($event)"
    >
      @for (row of rows(); track row.node.entry.qualifiedId) {
        @if (epicBoards() && row.node.entry.archetype === 'EPIC' && boarded(row.node)) {
          <app-epic-board
            [node]="row.node"
            [leaving]="row.leaving"
            (left)="drop(row.node.entry.qualifiedId)"
          />
        } @else if (row.node.entry.archetype === 'EPIC') {
          <app-epic-list-item
            [node]="row.node"
            [view]="view()"
            [leaving]="row.leaving"
            (left)="drop(row.node.entry.qualifiedId)"
          />
        } @else {
          <app-ticket-list-item
            [node]="row.node"
            [view]="view()"
            [leaving]="row.leaving"
            (left)="drop(row.node.entry.qualifiedId)"
          />
        }
      }
    </div>
    <p uiEmptyText class="m-0 text-sm text-fg-muted" [class.hidden]="rows().length">Nothing here</p>
  `,
})
export class WorkList {
  /** The data marks of the work it draws (`work-marks.ts`). */
  protected readonly marks = WORK_MARKS;

  /** The list's work tree: its top-level nodes, in order. */
  readonly tree = input.required<readonly WorkNode[]>();
  readonly view = input.required<WorkListView>();
  /** Draws an epic on the board (READY_FOR_DEV to VERIFYING) with its own board. */
  readonly epicBoards = input(false, { transform: booleanAttribute });

  /**
   * The top-level nodes as drawn: the tree's, plus any that just left it, kept in place while they
   * shrink away (`leaving`) and dropped on `left`.
   */
  protected readonly rows = linkedSignal<readonly WorkNode[], readonly RowState[]>({
    source: this.tree,
    computation: (next, previous) => withLeaving(previous?.value ?? [], next),
  });

  protected readonly reorders = inject(WorkReorders);

  /** Whether the items are a reorder list: in the Backlog and on the board (qits-753, qits-1861). */
  protected readonly reorderable = computed(
    () => this.view() === 'backlog' || this.view() === 'board',
  );

  /** Whether a drop is offered: only next to an item of the same project (`workAnchor`, qits-5892). */
  protected readonly allows = (from: number, to: number): boolean =>
    !!workAnchor(
      this.rows().map((row) => row.node),
      { from, to },
    );

  /** A drop among the drawn items, the leaving ones included: they are still in the list. */
  protected move(move: WorkMove): void {
    this.reorders.move(
      this.rows().map((row) => row.node),
      move,
    );
  }

  protected boarded(node: WorkNode): boolean {
    return !node.context && hasEpicBoard(node.entry);
  }

  protected drop(id: string | null | undefined): void {
    this.rows.update((rows) => rows.filter((row) => row.node.entry.qualifiedId !== id));
  }
}
