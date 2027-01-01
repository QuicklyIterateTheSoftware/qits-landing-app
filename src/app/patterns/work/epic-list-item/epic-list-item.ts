import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { exit, outcomes, QitsExit } from '@qits/angular';
import { projectOf } from '$core/work/work-ids';
import { finishControl } from '$core/work/finish-control';
import { movable, WorkReorders } from '$core/work/work-reorder';
import { taskDistribution, type WorkNode } from '$core/work/work-tree';
import { ProjectTag } from '$patterns/projects/project-tag/project-tag';
import { DragHandle } from '$ui/components/drag-handle/drag-handle';
import { FinishButton } from '$ui/components/finish-button/finish-button';
import { Leave } from '$ui/components/leave/leave';
import { ListLane } from '$ui/components/list/list-lane';
import { REORDER } from '$ui/components/reorder/reorder';
import { Tag } from '$ui/components/tag/tag';
import { WorkNeedsBadge } from '$patterns/work/work-needs/work-needs-badge';
import { WorkspaceLink } from '$patterns/work/workspace-link/workspace-link';
import { FeatureListRow } from '$patterns/work/feature-list-row/feature-list-row';
import type { WorkListView } from '$patterns/work/work-list/work-list-view';
import { WORK_MARKS } from '$core/work/work-marks';
import { formatWorkStatus } from '$core/work/work-statuses';

/**
 * An epic in a list (Backlog, the board stacked, Acceptance, Archive), with
 * its features and their tasks, drawn like the board:
 *
 * - the epic is a lane (`ui-list-lane`): its title in the bar at the top and its id up the left
 *   gutter, both linking to it, below the bar its "needs" badge while it needs an item not at its
 *   status yet (`app-work-needs`, epic qits-1899), and a Workspace tag while it has an ACTIVE
 *   workspace (`app-workspace-link`). It collapses to one line: in
 *   the Backlog "<n> tasks" and in Acceptance "<verified> / <n> ✅", expanded at first; in the
 *   Archive "<verified> / <n> ✅" for a done epic, or "<n> tasks" for a dropped one, collapsed at
 *   first; in a mixed list (`mixed`) "<verified> / <n> ✅" for a verified or done epic, else
 *   "<n> tasks", collapsed at first; on the board "<n> tasks", expanded at first. Every task below the epic counts, and a task is verified by its own status
 *   (VERIFIED or DONE): it may sit in another list than its epic;
 * - each feature is a row (`app-feature-list-row`): its title along the bottom, its id up the right
 *   gutter, each of its tasks the board's small card, with its "needs" badge.
 *
 * In the Archive the epic (unless it is only context) also shows its final state, in a mixed list
 * its own status; on the board the epic, each feature and each task (unless only context) its own
 * status, which the board's columns would have shown (`statuses`, qits-1861). A VERIFIED epic in Acceptance (not in a mixed list) carries the finish button ("Mark <id> done") on the lane's bottom-right corner:
 * it hides the epic at once and moves it to DONE a few seconds later, unless the toast's Undo takes
 * it back (`finishControl`).
 *
 * In the Backlog an open epic, feature or task (not context, not DONE or DROPPED) carries the drag
 * handle ("Move <id>", `ui-drag-handle`; qits-753): the epic on the lane's bottom-right corner, a
 * feature on its row's, a task on its card's; on the board the epic only, as `app-kanban-board`
 * drags it (qits-1861). The lane is an item (`uiReorderItem`) of the list it is drawn in, which
 * must be a `[uiReorderList]`; its features are a list of their own, and each feature's tasks
 * another (`app-feature-list-row`), enabled in the Backlog only. A drop there is sent as the item's
 * place among its drawn siblings (`WorkReorders`). Elsewhere the lists are disabled. When `leaving` is set, the
 * lane shrinks away (`uiLeave`), then emits `left`. Every item links to its page,
 * `/work/detail/<qualified id>`: the epic through its declared exit
 * (`open-epic-list-item` `epic`, its title and its id; epic qits-2000), its features and tasks
 * through `app-feature-list-row`'s. `display: contents`, so the lane
 * is itself the list's item.
 */
@Component({
  selector: 'app-epic-list-item',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ProjectTag,
    QitsExit,
    ListLane,
    FeatureListRow,
    DragHandle,
    FinishButton,
    Leave,
    REORDER,
    Tag,
    WorkNeedsBadge,
    WorkspaceLink,
  ],
  host: { class: 'contents' },
  template: `
    @let n = node();
    @let params = { id: n.entry.qualifiedId ?? '' };
    <ui-list-lane
      [attr.data-qits-source]="marks.source"
      [attr.data-qits-item]="marks.item(n.entry)"
      collapsible
      [collapsed]="collapsed()"
      uiReorderItem
      [reorderItemLabel]="n.entry.qualifiedId ?? ''"
      [uiLeave]="leaving()"
      (left)="left.emit()"
    >
      <span lane-summary data-qits-derived="status">{{ summary() }}</span>
      <a
        lane-header
        class="font-semibold"
        data-qits-field="title"
        [qitsExit]="opening.epic"
        [exitParams]="params"
        >{{ n.entry.title }}</a
      >
      @if (status(); as status) {
        <ui-tag lane-tags data-qits-derived="status blocked" [label]="status" />
      }
      <app-project-tag
        lane-tags
        data-qits-derived="projectSlug qualifiedId"
        [slug]="projectOf(n.entry)"
      />
      <app-work-needs
        lane-tags
        data-qits-derived="needs unmetNeeds"
        [needs]="n.entry.needs"
        [unmet]="n.entry.unmetNeeds"
      />
      <app-workspace-link lane-tags [qualifiedId]="n.entry.qualifiedId" />
      <a
        lane-gutter
        class="font-mono"
        data-qits-field="qualifiedId"
        [qitsExit]="opening.epic"
        [exitParams]="params"
        >{{ n.entry.qualifiedId }}</a
      >
      <ui-finish-button
        lane-action
        data-qits-derived="qualifiedId status archetype"
        [shown]="finishing.shown() && view() !== 'mixed'"
        [state]="finishing.state()"
        [label]="'Mark ' + n.entry.qualifiedId + ' done'"
        (finish)="finishing.finish()"
      />
      <ui-drag-handle
        lane-action
        data-qits-derived="qualifiedId"
        [shown]="draggable() && movable(n)"
        [label]="'Move ' + n.entry.qualifiedId"
      />
      @if (n.children.length) {
        <!-- The features, a list of their own: the same gap as the lane's own. -->
        <div
          class="flex flex-col gap-4"
          [attr.data-qits-source]="marks.source"
          uiReorderList
          reorderLabel="Features"
          [reorderDisabled]="!reorderable()"
          (reordered)="reorders.move(n.children, $event)"
        >
          @for (feature of n.children; track feature.entry.qualifiedId) {
            <app-feature-list-row
              [node]="feature"
              [reorderable]="reorderable()"
              [statuses]="view() === 'board'"
            />
          }
        </div>
      }
    </ui-list-lane>
  `,
})
export class EpicListItem {
  /** The data marks of the work it draws (`work-marks.ts`). */
  protected readonly marks = WORK_MARKS;

  /** The epic's node: its children are its features, theirs its tasks. */
  readonly node = input.required<WorkNode>();

  protected readonly projectOf = projectOf;

  readonly view = input.required<WorkListView>();
  /** The epic is leaving the list: it shrinks away, then emits `left`. */
  readonly leaving = input(false);
  readonly left = output<void>();

  protected readonly finishing = finishControl(this.node);
  protected readonly reorders = inject(WorkReorders);
  protected readonly movable = movable;

  protected readonly opening = outcomes('open-epic-list-item', {
    epic: exit('work/detail/:id'),
  });

  /** Whether the epic itself can be dragged: in the Backlog and on the board (qits-753, qits-1861). */
  protected readonly draggable = computed(
    () => this.view() === 'backlog' || this.view() === 'board',
  );

  /** Whether its features and their tasks can be dragged: in the Backlog only (qits-753). */
  protected readonly reorderable = computed(() => this.view() === 'backlog');

  /** Whether the lane starts collapsed: in the Archive and in a mixed list. */
  protected readonly collapsed = computed(
    () => this.view() === 'archive' || this.view() === 'mixed',
  );

  protected readonly summary = computed(() => {
    const { total, verified } = taskDistribution(this.node());
    const tasks = `${total} ${total === 1 ? 'task' : 'tasks'}`;
    const status = this.node().entry.status;
    const done =
      (this.view() === 'acceptance' && status === 'VERIFIED') ||
      (this.view() === 'archive' && status === 'DONE') ||
      (this.view() === 'mixed' && (status === 'VERIFIED' || status === 'DONE'));
    return done ? `${verified} / ${total} ✅` : tasks;
  });

  /**
   * In the Archive, which final state the epic is in; in a mixed list and on the board, its own
   * status (statuses mix there, and the board's columns are not drawn); in backlog and acceptance,
   * `<status> (blocked)` whenever the backend reports `blocked === true` (qits-6175).
   */
  protected readonly status = computed(() => {
    const node = this.node();
    if (node.context) return undefined;
    const show =
      this.view() === 'archive' ||
      this.view() === 'mixed' ||
      this.view() === 'board' ||
      node.entry.blocked === true;
    return show ? formatWorkStatus(node.entry.status, node.entry.blocked) || undefined : undefined;
  });
}
