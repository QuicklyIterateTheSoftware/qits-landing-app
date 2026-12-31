import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
} from '@qits/angular';
import { aboutIdeasIn, IDEA_EVENTS, IDEA_STATUSES, type IdeaStatus } from '$core/ideas/idea-events';
import type { IdeaEntry } from '$core/ideas/ideas.consumes';
import { IdeasViewStore, type IdeasView } from '$core/ideas/ideas-view';
import { ideaStatusTone } from '$core/ideas/idea-path';
import { ideaAnchor, inIdeaRank, rankableIdea } from '$core/ideas/idea-rank';
import { ideaTree } from '$core/ideas/idea-tree';
import {
  ideaRefusal,
  ideaRunRefusal,
  reprioritizeIdeaParams,
  withPriorities,
} from '$core/ideas/idea-writes';
import { IDEA_LIST, REPRIORITIZE } from '$core/ideas/ideas.operations';
import { projectQuery, ProjectScope, sameProjects } from '$core/projects/project-scope';
import { SelectedProject } from '$core/projects/selected-project';
import { loadState } from '$core/resources/load-state';
import { type ReorderAnchor, type ReorderIndexMove } from '$core/reorder/reorder-anchor';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { ProjectTag } from '$patterns/projects/project-tag/project-tag';
import { Chip } from '$ui/components/chip/chip';
import { DragHandle } from '$ui/components/drag-handle/drag-handle';
import { Dropdown } from '$ui/components/dropdown/dropdown';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { ReorderItem, ReorderList } from '$ui/components/reorder/reorder';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** A gear's outline on a 24×24 grid, as `ui-automation-cog` draws its cog. */
const COG =
  'M10.3 2.5h3.4l.5 2.4 1.7.7 2-1.4 2.4 2.4-1.4 2 .7 1.7 2.4.5v3.4l-2.4.5-.7 1.7 1.4 2-2.4 2.4-2-1.4-1.7.7-.5 2.4h-3.4l-.5-2.4-1.7-.7-2 1.4-2.4-2.4 1.4-2-.7-1.7-2.4-.5v-3.4l2.4-.5.7-1.7-1.4-2 2.4-2.4 2 1.4 1.7-.7z';

/** The page's views, as its settings panel offers them. */
const VIEW_CHOICES: readonly { readonly view: IdeasView; readonly label: string }[] = [
  { view: 'list', label: 'List' },
  { view: 'tree', label: 'Tree' },
];

/**
 * The open project's slugeas (epic qits-888), at `/projects/<slug>/ideas`: short, titled notes any
 * work item can name as its inspiration. Each row shows the idea's logical id (`<slug>-i-<n>`,
 * qits-3611), links the idea's page (`ideas/detail/<logical id>`) and shows its derived status (PLANNED, QUEUED, DONE) and, with "Show
 * archived" on, whether it is archived. The status filter narrows the answer in the page; "Show
 * archived" reads the list with the archived ones (`IDEA_LIST` with `archived=true`). New
 * idea opens the form (`ideas/create`). A read that fails says so, with Retry.
 *
 * The list is in rank order (`byIdeaRank`, qits-1791) and is a reorder list (`uiReorderList`): a
 * rankable idea (neither archived nor DONE) has a drag handle ("Move <title>") on its row's
 * bottom-right corner, and a drop is sent as its place among the rankable ideas shown
 * (`reorderAnchor`, `REPRIORITIZE`), so a drop in a status-filtered view lands right. The renumbered
 * ideas it answers are written into the list at once (`withPriorities`), so the idea stays where it
 * was dropped.
 * An archived or DONE idea has no handle and cannot be dragged. A cancelled drag, and a drop where
 * the idea already was, send nothing. A refused drop says why above the list, in the service's
 * words, until the next drop; the list is read again, so the idea goes back.
 *
 * Where it leads is declared (epic qits-2000): an idea's title opens its page (`open-listed-idea`
 * `open`), and New idea opens the form (`open-idea-create` `open`).
 *
 * It reads the open project's slugeas through its own `qitsResource` over `IDEA_LIST` (qits-2146), in
 * the browser only (the server render has no session), drops through `qitsMutation(REPRIORITIZE)`,
 * and marks what it shows (qits-2141): the list is that read, each row an idea by its logical id.
 *
 * Two views (qits-2820, `IdeasViewStore`, switched by the gear beside the filters and kept per
 * browser as the In Progress tab's is): List, the flat reorder list above, and Tree, each idea
 * under the idea its `enabledByQualifiedId` names (`ideaTree`; two levels at most), roots in rank order and
 * each root's children after it in rank order. The status filter and "Show archived" decide which
 * ideas are shown in both; in Tree a shown child whose parent is not shown keeps its place under
 * the parent, which is drawn dimmed. So that an archived parent is
 * at hand, Tree always reads the list with the archived ones and applies "Show archived" in the
 * page. A root with children has a toggle that collapses them, per visit. Tree has no drag handles:
 * ranking is List's.
 *
 * Staleness (qits-1270): `IDEA_EVENTS` whose `projectId` is the open project → the list on show
 * (the resource's `refreshOn`, narrowed by `aboutProjectIdeas`, as `IdeasStore.follow` was);
 * another project’s events read nothing. Toggling "Show archived" in List reads the other list afresh.
 */
@Component({
  selector: 'app-work-ideas-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    DragHandle,
    Dropdown,
    NgTemplateOutlet,
    LoadFailure,
    PageLayoutComponent,
    ProjectTag,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    ReorderItem,
    ReorderList,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-6 pb-12">
      <app-page-layout title="Ideas">
        <div class="mb-4 flex flex-wrap items-center gap-4 text-sm text-fg">
          <div class="flex gap-1" role="group" aria-label="Status">
            @for (option of filters; track option.label) {
              <button
                type="button"
                class="h-7 cursor-pointer rounded-md border px-2 text-xs font-semibold"
                [class]="
                  status() === option.value
                    ? 'border-accent-line bg-accent-soft text-accent'
                    : 'border-line bg-surface text-fg-soft'
                "
                [attr.aria-pressed]="status() === option.value"
                [attr.data-qits-state]="'ideas-' + option.label"
                (click)="status.set(option.value)"
              >
                {{ option.label }}
              </button>
            }
          </div>
          <label class="flex items-center gap-2">
            <input
              type="checkbox"
              aria-label="Show archived"
              [checked]="archived()"
              (change)="archived.set(checked($event))"
            />
            Show archived
          </label>
          <ui-dropdown
            class="ml-auto"
            align="start"
            label="Ideas view settings"
            panelLabel="Ideas view"
          >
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
                <legend class="mb-1 p-0 text-xs font-semibold text-fg-soft">Ideas view</legend>
                @for (choice of choices; track choice.view) {
                  <label
                    class="flex cursor-pointer items-center gap-2 py-1 whitespace-nowrap text-fg"
                  >
                    <input
                      type="radio"
                      class="m-0"
                      name="ideas-view"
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
        </div>
        <ui-load-failure
          message="Ideas could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="retry()"
        />
        <p role="alert" class="m-0 mb-4 text-sm text-danger" [class.hidden]="!refusal()">
          {{ refusal() }}
        </p>
        <ui-spinner [state]="state()" class="min-h-48" [class.hidden]="state() === 'error'">
          @if (tree()) {
            <ul
              class="m-0 flex list-none flex-col gap-2 p-0"
              aria-label="Ideas"
              [qitsEntityList]="ideas"
            >
              <!-- A tree row's content: its status, whether it is archived, and its title. -->
              <ng-template #row let-idea>
                <ui-chip
                  [label]="(idea.status ?? '').toLowerCase()"
                  [tone]="tone(idea.status)"
                  [fieldOf]="idea"
                  [qitsField]="{ derived: ['status'] }"
                />
                @if (idea.archived) {
                  <ui-chip
                    label="archived"
                    [fieldOf]="idea"
                    [qitsField]="{ derived: ['archived'] }"
                  />
                }
                @if (idea.qualifiedId) {
                  <span
                    class="font-mono whitespace-nowrap text-fg-muted"
                    data-idea-id
                    [fieldOf]="idea"
                    qitsField="qualifiedId"
                    >{{ idea.qualifiedId }}</span
                  >
                }
                <a
                  class="font-semibold break-words text-accent no-underline hover:underline"
                  [qitsExit]="listed.open"
                  [exitParams]="{ ideaId: idea.qualifiedId ?? '' }"
                  [fieldOf]="idea"
                  qitsField="title"
                  >{{ idea.title }}</a
                >
                <app-project-tag
                  [slug]="idea.projectSlug"
                  [fieldOf]="idea"
                  qitsField="projectSlug"
                />
              </ng-template>
              @for (root of roots(); track root.idea.qualifiedId) {
                <li class="flex flex-col gap-2">
                  <div
                    class="flex flex-wrap items-baseline gap-2 rounded-md border border-line bg-surface px-3 py-2"
                    [class.opacity-50]="root.dimmed"
                    [attr.data-dimmed]="root.dimmed || null"
                    [qitsEntity]="root.idea"
                    entityKey="qualifiedId"
                  >
                    @if (root.children.length) {
                      <button
                        type="button"
                        class="flex size-4 shrink-0 cursor-pointer items-center justify-center self-center rounded border-0 bg-transparent p-0 text-fg-muted hover:text-fg"
                        [attr.aria-expanded]="!collapsed().has(root.idea.qualifiedId ?? '')"
                        [attr.aria-label]="
                          (collapsed().has(root.idea.qualifiedId ?? '') ? 'Expand ' : 'Collapse ') +
                          (root.idea.title ?? '')
                        "
                        (click)="toggle(root.idea.qualifiedId ?? '')"
                      >
                        <svg
                          viewBox="0 0 16 16"
                          aria-hidden="true"
                          class="size-3.5"
                          [class.-rotate-90]="collapsed().has(root.idea.qualifiedId ?? '')"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        >
                          <path d="M4 6l4 4 4-4" />
                        </svg>
                      </button>
                    } @else {
                      <span class="size-4 shrink-0" aria-hidden="true"></span>
                    }
                    <ng-container *ngTemplateOutlet="row; context: { $implicit: root.idea }" />
                  </div>
                  @if (root.children.length && !collapsed().has(root.idea.qualifiedId ?? '')) {
                    <ul
                      class="m-0 ml-6 flex list-none flex-col gap-2 border-0 border-l-2 border-solid border-line p-0 pl-3"
                      [attr.aria-label]="'Enabled by ' + (root.idea.title ?? '')"
                    >
                      @for (child of root.children; track child.qualifiedId) {
                        <li
                          class="flex flex-wrap items-baseline gap-2 rounded-md border border-line bg-surface px-3 py-2"
                          [qitsEntity]="child"
                          entityKey="qualifiedId"
                          [fieldOf]="child"
                          [qitsField]="{ derived: ['enabledByQualifiedId'] }"
                        >
                          <ng-container *ngTemplateOutlet="row; context: { $implicit: child }" />
                        </li>
                      }
                    </ul>
                  }
                </li>
              }
            </ul>
          } @else {
            <ul
              class="m-0 flex list-none flex-col gap-2 p-0"
              aria-label="Ideas"
              uiReorderList
              reorderLabel="Ideas"
              [reorderAllows]="allows"
              [qitsEntityList]="ideas"
              (reordered)="move($event)"
            >
              @for (idea of shown(); track idea.qualifiedId) {
                <li
                  class="relative flex flex-wrap items-baseline gap-2 rounded-md border border-line bg-surface px-3 py-2"
                  uiReorderItem
                  [reorderItemLabel]="idea.title ?? ''"
                  [qitsEntity]="idea"
                  entityKey="qualifiedId"
                >
                  <ui-chip
                    [label]="(idea.status ?? '').toLowerCase()"
                    [tone]="tone(idea.status)"
                    [fieldOf]="idea"
                    [qitsField]="{ derived: ['status'] }"
                  />
                  @if (idea.archived) {
                    <ui-chip
                      label="archived"
                      [fieldOf]="idea"
                      [qitsField]="{ derived: ['archived'] }"
                    />
                  }
                  @if (idea.qualifiedId) {
                    <span
                      class="font-mono whitespace-nowrap text-fg-muted"
                      data-idea-id
                      [fieldOf]="idea"
                      qitsField="qualifiedId"
                      >{{ idea.qualifiedId }}</span
                    >
                  }
                  <a
                    class="font-semibold break-words text-accent no-underline hover:underline"
                    [qitsExit]="listed.open"
                    [exitParams]="{ ideaId: idea.qualifiedId ?? '' }"
                    [fieldOf]="idea"
                    qitsField="title"
                    >{{ idea.title }}</a
                  >
                  <app-project-tag
                    [slug]="idea.projectSlug"
                    [fieldOf]="idea"
                    qitsField="projectSlug"
                  />
                  <ui-drag-handle
                    [shown]="rankable(idea)"
                    [label]="'Move ' + (idea.title ?? '')"
                    [fieldOf]="idea"
                    [qitsField]="{ derived: ['archived', 'status', 'title'] }"
                  />
                </li>
              }
            </ul>
          }
          <p
            class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
            [class]="state() === 'loaded' && empty() ? 'block' : 'hidden'"
          >
            {{ emptyText() }}
          </p>
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class WorkIdeasPage {
  private readonly selected = inject(SelectedProject);
  private readonly scope = inject(ProjectScope);
  protected readonly views = inject(IdeasViewStore);
  protected readonly cog = COG;
  protected readonly choices = VIEW_CHOICES;

  /** Whether the tree view is in use; else the list. */
  protected readonly tree = computed(() => this.views.view() === 'tree');

  /** An idea's title: the idea's page. */
  protected readonly listed = outcomes('open-listed-idea', {
    open: exit('work/ideas/detail/:ideaId'),
  });

  protected readonly filters: readonly { label: string; value: IdeaStatus | null }[] = [
    { label: 'All', value: null },
    ...IDEA_STATUSES.map((value) => ({ label: value.toLowerCase(), value })),
  ];

  /** The status the list is narrowed to; null for every status. */
  protected readonly status = signal<IdeaStatus | null>(null);
  /** Whether the archived ideas are listed beside the others. */
  protected readonly archived = signal(false);

  protected readonly tone = ideaStatusTone;
  protected readonly rankable = rankableIdea;

  /**
   * The list read's query: the chosen projects (empty for all), with the archived ones when asked,
   * and always in the tree (qits-2820), so an archived parent is at hand. Equal queries are one
   * value, so switching "Show archived" in the tree reads nothing again.
   */
  private readonly listQuery = computed(
    (): { project?: string[]; archived?: boolean } | undefined => {
      const projects = this.scope.asked();
      if (!projects) return undefined;
      const query = projectQuery(projects);
      return this.archived() || this.tree() ? { ...query, archived: true } : query;
    },
    {
      equal: (a, b) =>
        a === b || (!!a && !!b && sameProjects(a.project, b.project) && a.archived === b.archived),
    },
  );

  /** The ideas of the chosen projects (or all), with the archived ones when asked; read again on idea events. */
  protected readonly ideas = qitsResource(
    IDEA_LIST,
    () => {
      const query = this.listQuery();
      return query && { query };
    },
    {
      refreshOn: {
        names: IDEA_EVENTS,
        when: (event) => aboutIdeasIn(event, this.scope.asked()),
      },
    },
  );

  /** Ranks a dropped idea. */
  private readonly reprioritizing = qitsMutation(REPRIORITIZE);

  protected readonly state = computed((): LoadState => {
    const scope = this.scope.state();
    return scope === 'loaded' ? loadState(this.ideas) : scope;
  });

  /** The read's ideas, in rank order (`byIdeaRank`, qits-1791); none until it answered. */
  private readonly ranked = computed(() =>
    inIdeaRank(this.ideas.hasValue() ? (this.ideas.value()?.ideas ?? []) : []),
  );

  /** Whether an idea is shown: it has the status filtered to, and is not archived unless asked. */
  private readonly visible = computed(() => {
    const status = this.status();
    const archived = this.archived();
    return (idea: IdeaEntry) => (!status || idea.status === status) && (archived || !idea.archived);
  });

  /** The list view's ideas, in rank order. */
  protected readonly shown = computed(() => this.ranked().filter(this.visible()));

  /** The tree view's roots, in rank order, each with its shown children (qits-2820). */
  protected readonly roots = computed(() => ideaTree(this.ranked(), this.visible()));

  /** The roots whose children are folded away, by logical id; for this visit only. */
  protected readonly collapsed = signal<ReadonlySet<string>>(new Set());

  /** Whether the view in use shows nothing. */
  protected readonly empty = computed(() =>
    this.tree() ? this.roots().length === 0 : this.shown().length === 0,
  );

  /** Why the last drop was refused, in the service's words; gone when the next one starts. */
  protected readonly refusal = signal<string | undefined>(undefined);

  protected readonly emptyText = computed(() =>
    this.status() ? `No ${this.status()?.toLowerCase()} ideas.` : 'No ideas yet.',
  );

  /** Whether a drop is offered: only next to a rankable idea of the same project (`ideaAnchor`, qits-6072). */
  protected readonly allows = (from: number, to: number): boolean =>
    !!ideaAnchor(this.shown(), { from, to });

  /**
   * A drop among the shown ideas, sent as its place among the same project's rankable ones;
   * nothing for an unrankable idea, a cross-project gap, or a drop that leaves the project's
   * rankable ideas in their order.
   */
  protected move(move: ReorderIndexMove): void {
    const shown = this.shown();
    const moved = shown[move.from]?.qualifiedId;
    const anchor = ideaAnchor(shown, move);
    if (!moved || !anchor) return;
    void this.reprioritize(moved, anchor);
  }

  /**
   * Sends a drop; the answer's priorities order the list at once. A refusal reads the list again,
   * so the idea goes back, and is kept until the next drop.
   */
  private async reprioritize(id: string, anchor: ReorderAnchor): Promise<void> {
    this.refusal.set(undefined);
    const refusal = await this.reprioritizing
      .run(reprioritizeIdeaParams(id, anchor))
      .then((priorities) => {
        if (!priorities) return ideaRefusal(undefined, 200);
        this.ideas.update(
          (list) => list && { ...list, ideas: withPriorities(list.ideas ?? [], priorities) },
        );
        return undefined;
      }, ideaRunRefusal);
    if (refusal === undefined) return;
    this.refusal.set(refusal);
    this.ideas.reload();
  }

  /** Folds a root's children away, or back out. */
  protected toggle(id: string): void {
    this.collapsed.update((ids) => {
      const next = new Set(ids);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected retry(): void {
    if (this.selected.listState() === 'error') this.selected.projects.reload();
    else this.ideas.reload();
  }
}
