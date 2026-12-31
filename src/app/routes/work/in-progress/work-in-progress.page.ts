import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import { AssigneeFilter } from '$core/work/assignee-filter';
import { InProgressViewStore } from '$core/work/in-progress-view';
import { SelectedWork } from '$core/work/selected-work';
import { WorkspaceActivity } from '$core/workspaces/workspace-activity';
import { Spinner } from '$ui/components/spinner/spinner';
import { EpicBoard } from '$patterns/work/epic-board/epic-board';
import { KanbanBoard } from '$patterns/work/kanban-board/kanban-board';
import { WorkList } from '$patterns/work/work-list/work-list';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';

/**
 * The work being worked on, at `/work/in-progress`, in one of two views (qits-2051,
 * `InProgressViewStore`, switched by the gear on the In Progress tab):
 *
 * - **Epic boards** (the default): first each root epic on the board (READY_FOR_DEV to VERIFYING)
 *   with its own epic board (`app-epic-board`, with its bar: this page does not name it), its whole
 *   subtree over five columns, Verified included (`WorkGraph.epicBoards`); then one board for the
 *   rest (`tree('board', { withoutEpicBoards: true })`): tickets, and an epic off the board whose
 *   pieces are on it, as context. That board is drawn only when it holds something, or when there
 *   is no epic board either: then its empty columns say that nothing is in progress, as the inline
 *   board's do.
 * - **Inline**: one board, nested epic › feature › task, each epic a lane over the columns it and
 *   its descendants are in.
 *
 * Below `md` the columns do not fit a phone's width, so the same work is drawn stacked instead, each
 * item with its own status (`app-work-list`, view `board`; qits-1861): with epic boards, those
 * epics' subtrees first, then the rest. Both are always rendered and switched by class, so a server
 * render hydrates as is.
 *
 * Assigned pre-dev work (`REPORTED`, `REFINED`, or unknown status) and unassigned earlier work an
 * active agent is on (`WorkspaceActivity.agents`, a root `qitsResource` this page wants) appear
 * above the board ("Before dev", `WorkGraph.preDev`). Work an active agent is on past the board
 * ("Agents on later work"): VERIFIED, or DONE or DROPPED as far as the work holds it (the open
 * reads hold the DONE features and tasks only; a closed epic or ticket is read on the Archive
 * alone, qits-5108). Each is drawn like the lists, with its own status, and shown only when it
 * holds something.
 */
@Component({
  selector: 'app-work-in-progress-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageLayoutComponent, Spinner, EpicBoard, KanbanBoard, WorkList],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-6 pb-12">
      <app-page-layout title="In Progress">
        <ui-spinner [state]="work.state()" class="min-h-48">
          <section
            class="mb-10 flex flex-col gap-4"
            aria-label="Before dev"
            [class.hidden]="!before().length"
          >
            <h2 class="m-0 text-base font-semibold text-fg">Before dev</h2>
            <app-work-list [tree]="before()" view="mixed" />
          </section>
          @if (epics()) {
            <div class="hidden flex-col gap-12 md:flex">
              @for (epic of epicBoards(); track epic.entry.qualifiedId) {
                <app-epic-board [node]="epic" [header]="true" />
              }
              @if (rest().length || !epicBoards().length) {
                <app-kanban-board [tree]="rest()" />
              }
            </div>
            <div [class]="before().length && !stacked().length ? 'hidden' : 'md:hidden'">
              <app-work-list [tree]="stacked()" view="board" />
            </div>
          } @else {
            <div class="hidden md:block">
              <app-kanban-board [tree]="board()" />
            </div>
            <div [class]="before().length && !board().length ? 'hidden' : 'md:hidden'">
              <app-work-list [tree]="board()" view="board" />
            </div>
          }
          <section
            class="mt-10 flex flex-col gap-4"
            aria-label="Agents on later work"
            [class.hidden]="!after().length"
          >
            <h2 class="m-0 text-base font-semibold text-fg">Agents on later work</h2>
            <app-work-list [tree]="after()" view="mixed" />
          </section>
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class WorkInProgressPage {
  protected readonly work = inject(SelectedWork);
  private readonly filter = inject(AssigneeFilter);
  private readonly workspaces = inject(WorkspaceActivity);
  private readonly views = inject(InProgressViewStore);

  /** Whether the epic boards view is in use; else the inline one. */
  protected readonly epics = computed(() => this.views.view() === 'epics');

  /** The inline view's board: everything on the board. */
  protected readonly board = computed(() => this.filter.graph().tree('board'));

  /** Each root epic on the board, whole, for its own epic board. */
  protected readonly epicBoards = computed(() => this.filter.graph().epicBoards());

  /** The board without the epics that have their own. */
  protected readonly rest = computed(() =>
    this.filter.graph().tree('board', { withoutEpicBoards: true }),
  );

  /** Below `md`, with epic boards: those epics first, then the rest, as the boards are drawn. */
  protected readonly stacked = computed(() => [...this.epicBoards(), ...this.rest()]);

  /** Assigned pre-dev work and unassigned earlier work an active agent is on (qits-6079). */
  protected readonly before = computed(() =>
    this.filter.graph().preDev(this.workspaces.agentSet()),
  );

  /** Work an agent is on that is past the board. */
  protected readonly after = computed(() =>
    this.filter.graph().treeOf(this.workspaces.agentSet(), ['acceptance', 'archive']),
  );

  constructor() {
    // The open project's work is read once a page wants it (`SelectedWork`, qits-2146).
    this.work.want();
    // In the browser only, as the work: the server render holds no token to send. The
    // layout's `follow` reads the agents again after work moves.
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      this.workspaces.wantAgents();
    }
  }
}
