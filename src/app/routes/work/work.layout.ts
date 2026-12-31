import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { exit, outcomes, QitsExit, type ExitOutcome } from '@qits/angular';
import { ProjectScope } from '$core/projects/project-scope';
import { AssigneeFilter } from '$core/work/assignee-filter';
import { InProgressViewStore, type InProgressView } from '$core/work/in-progress-view';
import { SelectedWork } from '$core/work/selected-work';
import { WrapperClosings } from '$core/work/wrapper-closings';
import { WORK_SOURCE } from '$core/work/work-marks';
import { drawnOn, WORK_TABS } from '$core/work/work-tabs';
import { WorkspaceActivity } from '$core/workspaces/workspace-activity';
import { NewIdea } from '$patterns/ideas/new-idea/new-idea';
import { AssigneeToggles } from '$patterns/work/assignee-toggles/assignee-toggles';
import { NewWorkItem } from '$patterns/work/new-work-item/new-work-item';
import { ProjectFilter } from '$patterns/projects/project-filter/project-filter';
import { Dropdown } from '$ui/components/dropdown/dropdown';

/** A gear's outline on a 24×24 grid, as `ui-automation-cog` draws its cog. */
const COG =
  'M10.3 2.5h3.4l.5 2.4 1.7.7 2-1.4 2.4 2.4-1.4 2 .7 1.7 2.4.5v3.4l-2.4.5-.7 1.7 1.4 2-2.4 2.4-2-1.4-1.7.7-.5 2.4h-3.4l-.5-2.4-1.7-.7-2 1.4-2.4-2.4 1.4-2-.7-1.7-2.4-.5v-3.4l2.4-.5.7-1.7-1.4-2 2.4-2.4 2 1.4 1.7-.7z';

/** The In Progress tab's views, as its settings panel offers them. */
const VIEW_CHOICES: readonly { readonly view: InProgressView; readonly label: string }[] = [
  { view: 'epics', label: 'Epic boards' },
  { view: 'inline', label: 'Inline' },
];

/**
 * The work of all projects, at `/work/…`: its pages (Refinement, Schedule,
 * In Progress, Acceptance, Archive, in the order work moves through them), each with its count once
 * the work is loaded (epics and tickets; on Schedule both its lists, REFINED and READY_FOR_DEV), then
 * Orphaned (qits-5036), without a count, and the page below. `/work` opens In Progress. Each page's link is a declared exit (`switch-work-tab`,
 * one per tab, epic qits-2000), marked current while its page is open (`[qitsExit]` sets
 * `aria-current`).
 *
 * From `md` up the links are a row of tabs (`<nav aria-label="Work">`), wrapping rather than
 * scrolling: a scrolling row would clip the gear's panel hanging below it. Below `md` they are a
 * bar instead (qits-2077): a burger ("Work views", a `ui-dropdown` whose panel is the list of the
 * same links, each closing it as it navigates) and the open page's name with its count. That name
 * comes from the route (the open child's path), not from a link marked active, so the server and
 * the browser draw the same bar.
 *
 * Either stays at the top of the box that scrolls the page, at `--app-pin-top` (the shell's: its top
 * bar's height where the document scrolls, 0 on `<main>` from 768px up), above the page's pinned
 * actions (`z-40`) and below the shell's top bar (`z-50`) and, on a phone, its open sidebar (`z-48`,
 * qits-2224). What pins inside the page (its actions, the board's headings, a drag's scroll margin)
 * reads `--app-pin-top` too, so the outlet's box moves it below the tabs: the host keeps the shell's
 * value as `--work-pin-base`, and the box around the outlet (and the page the outlet renders beside
 * it) sets `--app-pin-top` to that plus the tabs' height, measured in the browser (0 on the server).
 *
 * Above every page, "Project" (`app-project-filter`, qits-5892) chooses whose work they
 * show, all projects' by default: the address's repeated `project` parameter, which the tabs' links
 * keep. Beside it, "New work item" (`app-new-work-item`).
 *
 * The pages share the work read (`SelectedWork`, root `qitsResource`s, one request per list however
 * many projects are chosen), so moving between them fetches nothing. The layout keeps that work current while
 * any of them is open. It also wants the platform's open workspaces (`WorkspaceActivity`, a root
 * `qitsResource` read once), for the cards' Workspace links, and keeps them current the same way.
 * The VERIFIED tickets' lines read the wrapper closings (`app-wrapper-closing`,
 * qits-1873); the layout keeps those current too, once read (`WrapperClosings.follow`).
 *
 * While In Progress is the open page, a gear opens that page's view setting (qits-2051,
 * `InProgressViewStore`): a radio group, Epic boards or Inline, applied at once and kept in the
 * browser. It is a `ui-dropdown`, so it is named, and closes on Escape or a click outside. In the
 * row it sits after the tab's count, inside its list item, never inside the link (no control inside
 * a link); in the phone bar, after the page's name. Both are drawn from one template, each with a
 * radio group of its own; below `md` the panel is a sheet of its own.
 *
 * Above the page, "Assigned to" filters the work by who holds it (qits-5498, `AssigneeFilter`;
 * `app-assignee-toggles`): a toggle button each, and a searchable list on the Archive (qits-5519).
 * It counts for every tab but Orphaned, the tabs' counts included; Orphaned shows them unfiltered.
 */
@Component({
  selector: 'app-work-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AssigneeToggles,
    Dropdown,
    NewIdea,
    NewWorkItem,
    NgTemplateOutlet,
    ProjectFilter,
    QitsExit,
    RouterOutlet,
  ],
  host: { class: 'block md:pt-4 [--work-pin-base:var(--app-pin-top,0px)]' },
  template: `
    <div #pinned class="sticky top-[var(--app-pin-top,0px)] z-45 bg-surface" data-work-tabs>
      <!-- Below md: the burger and the open page's name. Not a nav named Work: that is the row's. -->
      <div class="flex items-center gap-1 border-b border-line px-4 py-1 md:hidden">
        <ui-dropdown #menu align="start" label="Work views" panelLabel="Work views">
          <svg
            dropdown-trigger
            viewBox="0 0 24 24"
            aria-hidden="true"
            class="size-5"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
          >
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          <ul dropdown-panel class="m-0 list-none py-1 pl-0">
            @for (tab of tabs(); track tab.segment) {
              <li>
                <a
                  class="flex items-center justify-between gap-4 px-4 py-2 text-sm text-fg-soft no-underline hover:bg-surface-muted hover:text-fg aria-[current=page]:bg-surface-active aria-[current=page]:font-semibold aria-[current=page]:text-fg"
                  [qitsExit]="tab.exit"
                  [exitQueryParams]="scope.query()"
                  (click)="menu.close()"
                  >{{ tab.label }}
                  <span
                    class="rounded-full bg-surface-muted px-1.5 text-xs font-normal text-fg-soft tabular-nums"
                    [attr.data-qits-source]="workSource"
                    data-qits-derived="status archetype"
                    [class.hidden]="work.state() !== 'loaded' || tab.count === undefined"
                    >{{ tab.count }}</span
                  ></a
                >
              </li>
            }
          </ul>
        </ui-dropdown>
        @if (currentTab(); as tab) {
          <p class="m-0 flex items-center gap-2 text-sm font-semibold text-fg">
            {{ tab.label }}
            <span
              class="rounded-full bg-surface-muted px-1.5 text-xs font-normal text-fg-soft tabular-nums"
              [attr.data-qits-source]="workSource"
              data-qits-derived="status archetype"
              [class.hidden]="work.state() !== 'loaded' || tab.count === undefined"
              >{{ tab.count }}</span
            >
          </p>
        }
        <!-- Hidden by class, as the row's: one markup on the server and in the browser. -->
        <div [class]="currentTab()?.viewSettings ? 'flex' : 'hidden'">
          <ng-container *ngTemplateOutlet="gear; context: { group: 'in-progress-view-bar' }" />
        </div>
      </div>
      <nav class="mx-auto max-w-[72rem] px-6 max-md:hidden md:pt-2" aria-label="Work">
        <ul class="m-0 flex list-none flex-wrap gap-1 border-b border-line p-0">
          @for (tab of tabs(); track tab.segment) {
            <li
              class="-mb-px flex shrink-0 items-center border-b-2 border-transparent has-[[aria-current=page]]:border-fg"
            >
              <a
                #active="qitsExit"
                class="flex items-center gap-2 px-3 py-2 text-sm text-fg-soft no-underline hover:text-fg aria-[current=page]:font-semibold aria-[current=page]:text-fg"
                [qitsExit]="tab.exit"
                [exitQueryParams]="scope.query()"
                >{{ tab.label }}
                <span
                  class="box-border rounded-full bg-surface-muted px-1.5 text-center text-xs font-normal text-fg-soft tabular-nums"
                  [style.min-width]="'calc(' + tab.digits + 'ch + 0.75rem)'"
                  [attr.data-qits-source]="workSource"
                  data-qits-derived="status archetype"
                  [class.hidden]="work.state() !== 'loaded' || tab.count === undefined"
                  >{{ tab.count }}</span
                ></a
              >
              @if (tab.viewSettings) {
                <!-- Hidden by class, never by @if: the link is marked active only after the first
                     render, and a block the server drew that the browser drops at hydration stays
                     until hydration's clean-up. -->
                <div [class]="active.isActive() ? '-ml-1 flex pr-2' : 'hidden'">
                  <ng-container *ngTemplateOutlet="gear; context: { group: 'in-progress-view' }" />
                </div>
              }
            </li>
          }
        </ul>
      </nav>
    </div>
    <!-- The page renders beside the outlet, so this box holds both: what pins in it pins below the
         tabs. -->
    <div [style.--app-pin-top]="'calc(var(--work-pin-base) + ' + pinnedHeight() + 'px)'">
      <div
        class="mx-auto flex max-w-[72rem] flex-wrap items-start justify-between gap-x-6 gap-y-3 px-6 pt-4"
        data-work-head
      >
        <app-project-filter />
        @if (current() === 'ideas') {
          <app-new-idea class="ml-auto" />
        } @else {
          <app-new-work-item class="ml-auto" />
        }
      </div>
      <div
        class="mx-auto max-w-[72rem] px-6 pt-3"
        [class.hidden]="!showAssigneeFilter()"
        data-assigned-to
      >
        <app-assignee-toggles [tab]="current()" [options]="assigneeOptions()" />
      </div>
      <!-- A project that does not exist has no list: the filter says so. -->
      <div [class.hidden]="scope.unknown().length">
        <router-outlet />
      </div>
    </div>

    <!-- The In Progress view's gear; \`group\` names its radio group, one per gear. -->
    <ng-template #gear let-group="group">
      <ui-dropdown align="start" label="In Progress view settings" panelLabel="In Progress view">
        <svg
          dropdown-trigger
          viewBox="0 0 24 24"
          aria-hidden="true"
          class="size-4"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linejoin="round"
        >
          <path [attr.d]="cog" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        <div dropdown-panel class="px-3 py-2">
          <fieldset class="m-0 flex flex-col gap-1 border-0 p-0 text-sm">
            <legend class="mb-1 p-0 text-xs font-semibold text-fg-soft">In Progress view</legend>
            @for (choice of choices; track choice.view) {
              <label class="flex cursor-pointer items-center gap-2 py-1 whitespace-nowrap text-fg">
                <input
                  type="radio"
                  class="m-0"
                  [name]="group"
                  [value]="choice.view"
                  [checked]="views.view() === choice.view"
                  (change)="views.set(choice.view)"
                />
                {{ choice.label }}
              </label>
            }
          </fieldset>
        </div>
      </ui-dropdown>
    </ng-template>
  `,
})
export class WorkLayout {
  protected readonly work = inject(SelectedWork);
  protected readonly views = inject(InProgressViewStore);

  private readonly assignees = inject(AssigneeFilter);
  private readonly workspaces = inject(WorkspaceActivity);

  protected readonly scope = inject(ProjectScope);
  private readonly route = inject(ActivatedRoute);

  protected readonly choices = VIEW_CHOICES;
  /** The tabs' counts are counted from the project's work (qits-2141; `work-marks.ts`). */
  protected readonly workSource = WORK_SOURCE;
  protected readonly cog = COG;

  private readonly switching = outcomes('switch-work-tab', {
    ideas: exit('work/ideas'),
    refinement: exit('work/refinement'),
    schedule: exit('work/schedule'),
    inProgress: exit('work/in-progress'),
    acceptance: exit('work/acceptance'),
    archive: exit('work/archive'),
    orphaned: exit('work/orphaned'),
  });

  /** Each tab's exit, by its segment (`WORK_TABS`). */
  private readonly exits: Readonly<Record<string, ExitOutcome>> = {
    ideas: this.switching.ideas,
    refinement: this.switching.refinement,
    schedule: this.switching.schedule,
    'in-progress': this.switching.inProgress,
    acceptance: this.switching.acceptance,
    archive: this.switching.archive,
    orphaned: this.switching.orphaned,
  };

  /**
   * The tabs, each with its exit and its count (0 until the work is loaded, and hidden until then);
   * the Archive's only while the work holds the closed items (on the Archive, qits-5108); In
   * Progress with its view settings (`viewSettings`).
   */
  protected readonly tabs = computed(() => {
    const all = this.work.graph();
    const graph = this.showAssigneeFilter() ? this.assignees.graph() : all;
    const holdsClosed = this.work.holdsClosed();
    return WORK_TABS.flatMap((tab) => {
      const exit = this.exits[tab.segment];
      return exit
        ? [
            {
              segment: tab.segment,
              label: tab.label,
              exit,
              count: tab.countsClosed && !holdsClosed ? undefined : tab.count?.(graph),
              // The row keeps each count as wide as unfiltered: narrower ones could unwrap the row,
              // and move the page below it (qits-5519).
              digits: String(tab.count?.(all) ?? 0).length,
              viewSettings: tab.segment === 'in-progress',
            },
          ]
        : [];
    });
  });

  /**
   * The open page's segment: the path of the layout's open child route, from the route and not
   * from a link marked active (which happens only after the first render), so the server and the
   * browser draw the same phone bar.
   */
  protected readonly current = toSignal(
    inject(Router).events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.openSegment()),
    ),
    { initialValue: this.openSegment() },
  );

  /** The open page's tab, for the phone bar; none while no tab's page is open. */
  protected readonly currentTab = computed(() =>
    this.tabs().find((tab) => tab.segment === this.current()),
  );

  /** Whether the open page follows the filter by holder: Ideas and Orphaned have lists of their own. */
  protected readonly filterable = computed(() => {
    const segment = this.current();
    return (
      segment !== 'ideas' &&
      segment !== 'orphaned' &&
      WORK_TABS.some((tab) => tab.segment === segment)
    );
  });

  /** The distinct assignee options on the open tab (from unfiltered work, so selection never hides options). */
  protected readonly assigneeOptions = computed(() =>
    this.filterable()
      ? this.assignees.optionsAmong(
          drawnOn(this.current(), this.work.graph(), {
            epicBoards: this.views.view() === 'epics',
            agentItems: this.workspaces.agentSet(),
          }),
        )
      : [],
  );

  /** Whether the Assigned to bar is shown and applied: only when the open tab has >= 2 options (qits-6079). */
  protected readonly showAssigneeFilter = computed(
    () => this.filterable() && this.assigneeOptions().length > 1,
  );

  private readonly pinned = viewChild.required<ElementRef<HTMLElement>>('pinned');

  /** The pinned tabs' height in px, kept current while it changes (0 on the server). */
  protected readonly pinnedHeight = signal(0);

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      // Absent in jsdom (the plain specs); there the height stays 0.
      if (typeof ResizeObserver === 'undefined') return;
      const tabs = this.pinned().nativeElement;
      const observer = new ResizeObserver(() => this.pinnedHeight.set(tabs.offsetHeight));
      observer.observe(tabs);
      destroy.onDestroy(() => observer.disconnect());
    });
    this.work.followTransitions(destroy);
    this.assignees.follow(destroy, this.filterable, this.showAssigneeFilter);
    inject(WrapperClosings).follow(destroy);
    // In the browser only, as the work: the server render holds no token to send.
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      this.workspaces.wantOpen();
      this.workspaces.follow(destroy);
    }
  }

  private openSegment(): string | undefined {
    return this.route.firstChild?.routeConfig?.path;
  }
}
