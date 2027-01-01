import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { exit, outcomes, QitsExit } from '@qits/angular';
import { projectOf } from '$core/work/work-ids';
import { BOARD_COLUMNS, formatWorkStatus } from '$core/work/work-statuses';
import { movable } from '$core/work/work-reorder';
import { taskDistribution, type WorkNode } from '$core/work/work-tree';
import { ProjectTag } from '$patterns/projects/project-tag/project-tag';
import { BoardCard } from '$ui/components/board/board-card';
import { BoardCount } from '$ui/components/board/board-count';
import { BoardLane } from '$ui/components/board/board-lane';
import { BoardRow } from '$ui/components/board/board-row';
import { DragHandle } from '$ui/components/drag-handle/drag-handle';
import { Leave } from '$ui/components/leave/leave';
import { ReorderItem } from '$ui/components/reorder/reorder';
import { Tag } from '$ui/components/tag/tag';
import { hasUnmetNeeds } from '$core/work/work-needs';
import { WorkNeedsBadge } from '$patterns/work/work-needs/work-needs-badge';
import { WorkspaceLink } from '$patterns/work/workspace-link/workspace-link';
import { WORK_MARKS } from '$core/work/work-marks';

/**
 * An epic on the board, with its features and their tasks:
 *
 * - the epic is a lane (`ui-board-lane`): its title in the bar at the top and its id up the gutter,
 *   both linking to it, below the bar its "needs" badge while it needs an item not at its status
 *   yet (`app-work-needs`, epic qits-1899), and a Workspace tag while it has an ACTIVE workspace (`app-workspace-link`). It collapses to where its tasks are:
 *   a count tile (`ui-board-count`) in each column that holds any, and one in the right gutter for
 *   its tasks whose own status is VERIFIED or DONE (they are off the board, in Acceptance or the
 *   Archive); none for a column without tasks; "No tasks" when it has none. Expanded at first;
 * - each feature is a row of that lane (`ui-board-row`), its title along the bottom and its id up
 *   the right gutter, below the id a count tile for its tasks past the board (VERIFIED or DONE),
 *   when it has any: so a feature whose tasks are all verified does not look empty; a Workspace
 *   tag at the right end of its title's line while it has an ACTIVE workspace;
 * - each task is a card (`ui-board-card`) in its column of the feature's row, with its "needs"
 *   badge, and a Workspace bubble in its bottom-right corner while it has an ACTIVE workspace.
 *
 * The lane is an item (`uiReorderItem`) of the board's reorder list (`app-kanban-board`,
 * qits-753), and an open epic (not context) carries the drag handle ("Move <id>",
 * `ui-drag-handle`) on the lane's bottom-right corner. Its features and tasks are not dragged on
 * the board.
 *
 * A VERIFIED epic is not on the board: it waits in the Acceptance list (`epic-list-item`), with
 * its finish button. When `leaving` is set (the epic left the board), the lane shrinks away
 * (`uiLeave`), then emits `left`. Every item links to its page, `/work/detail/<qualified id>`, through a declared
 * exit (`open-epic-card`, epic qits-2000): `epic` (its title and its id), `feature` (a row's title)
 * and `task` (a card). `display: contents`, so the lane
 * is itself the grid item of the board.
 */
@Component({
  selector: 'app-epic-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ProjectTag,
    QitsExit,
    BoardLane,
    BoardRow,
    BoardCard,
    BoardCount,
    DragHandle,
    Leave,
    ReorderItem,
    Tag,
    WorkNeedsBadge,
    WorkspaceLink,
  ],
  host: { class: 'contents' },
  template: `
    @let n = node();
    <ui-board-lane
      [attr.data-qits-source]="marks.source"
      [attr.data-qits-item]="marks.item(n.entry)"
      collapsible
      uiReorderItem
      [reorderItemLabel]="n.entry.qualifiedId ?? ''"
      [uiLeave]="leaving()"
      (left)="left.emit()"
    >
      <ui-drag-handle
        lane-action
        data-qits-derived="qualifiedId"
        [shown]="movable(n)"
        [label]="'Move ' + n.entry.qualifiedId"
      />
      @for (tile of tiles(); track tile.column) {
        <ui-board-count
          lane-summary
          data-qits-derived="status"
          [column]="tile.column"
          [count]="tile.count"
          [label]="tile.label"
        />
      } @empty {
        <span lane-summary>No tasks</span>
      }
      <a
        lane-header
        class="font-semibold"
        data-qits-field="title"
        [qitsExit]="opening.epic"
        [exitParams]="{ id: n.entry.qualifiedId ?? '' }"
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
        [exitParams]="{ id: n.entry.qualifiedId ?? '' }"
        >{{ n.entry.qualifiedId }}</a
      >
      @for (feature of n.children; track feature.entry.qualifiedId) {
        <ui-board-row
          [attr.data-qits-source]="marks.source"
          [attr.data-qits-item]="marks.item(feature.entry)"
          [idLength]="feature.entry.qualifiedId?.length ?? 0"
        >
          @for (task of feature.children; track task.entry.qualifiedId) {
            <ui-board-card
              [attr.data-qits-source]="marks.source"
              [attr.data-qits-item]="marks.item(task.entry)"
              data-qits-derived="qualifiedId title archetype status"
              [column]="task.column ?? 0"
              [code]="task.entry.qualifiedId ?? ''"
              [title]="task.entry.title ?? ''"
              [kind]="task.entry.archetype?.toLowerCase() ?? ''"
              [border]="border(task)"
              [exit]="opening.task"
              [exitParams]="{ id: task.entry.qualifiedId ?? '' }"
            >
              @if (hasUnmetNeeds(task.entry)) {
                <div class="mt-1 flex flex-wrap gap-1">
                  <app-work-needs
                    data-qits-derived="needs unmetNeeds"
                    [needs]="task.entry.needs"
                    [unmet]="task.entry.unmetNeeds"
                  />
                </div>
              }
              <app-workspace-link
                card-corner
                variant="corner"
                [qualifiedId]="task.entry.qualifiedId"
              />
            </ui-board-card>
          }
          @if (verified(feature); as count) {
            <ui-board-count
              row-gutter
              data-qits-derived="status"
              column="gutter"
              [count]="count"
              label="verified"
            />
          }
          <span row-id class="font-mono" data-qits-field="qualifiedId">{{
            feature.entry.qualifiedId
          }}</span>
          <a
            row-footer
            data-qits-field="title"
            [qitsExit]="opening.feature"
            [exitParams]="{ id: feature.entry.qualifiedId ?? '' }"
            >{{ feature.entry.title }}</a
          >
          <app-workspace-link row-footer-end [qualifiedId]="feature.entry.qualifiedId" />
        </ui-board-row>
      }
    </ui-board-lane>
  `,
})
export class EpicCard {
  /** The data marks of the work it draws (`work-marks.ts`). */
  protected readonly marks = WORK_MARKS;

  /** Whether a task needs an item not at its status yet: its badge then shows (epic qits-1899). */
  protected readonly hasUnmetNeeds = hasUnmetNeeds;

  /** The epic's node: its children are its features, theirs its tasks. */
  readonly node = input.required<WorkNode>();

  protected readonly projectOf = projectOf;

  /** The epic is leaving the board: it shrinks away, then emits `left`. */
  readonly leaving = input(false);
  readonly left = output<void>();

  protected readonly movable = movable;

  protected readonly opening = outcomes('open-epic-card', {
    epic: exit('work/detail/:id'),
    feature: exit('work/detail/:id'),
    task: exit('work/detail/:id'),
  });

  /** `<status> (blocked)` tag shown on the board whenever the backend reports `blocked === true`. */
  protected readonly status = computed(() => {
    const node = this.node();
    return !node.context && node.entry.blocked === true
      ? formatWorkStatus(node.entry.status, true) || undefined
      : undefined;
  });

  /** The collapsed lane's tiles: one per column with tasks, then the verified ones' in the gutter. */
  protected readonly tiles = computed(() => {
    const { columns, verified } = taskDistribution(this.node());
    const tiles: { column: number | 'gutter'; count: number; label: string }[] = columns.map(
      (count, column) => ({ column, count, label: BOARD_COLUMNS[column].label.toLowerCase() }),
    );
    tiles.push({ column: 'gutter', count: verified, label: 'verified' });
    return tiles.filter((tile) => tile.count > 0);
  });

  /** A feature's tasks past the board (own status VERIFIED or DONE): its row's gutter tile. */
  protected verified(feature: WorkNode): number {
    return taskDistribution(feature).verified;
  }

  protected border(task: WorkNode): string {
    return BOARD_COLUMNS[task.column ?? 0]?.cardBorder ?? 'border-line';
  }
}
