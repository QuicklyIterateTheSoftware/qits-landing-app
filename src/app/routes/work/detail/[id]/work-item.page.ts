import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsField,
  qitsMutation,
  qitsResource,
  sourceMark,
  type QitsDomainEvent,
} from '@qits/angular';
import { projectOf, projectOfItem } from '$core/work/work-ids';
import { payloadField, payloadIds } from '$core/events/refresh-on';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { loadState } from '$core/resources/load-state';
import { Archetypes } from '$core/work/archetypes';
import { assigneeOf } from '$core/work/assignees';
import type { WorkStatus } from '$core/work/moves';
import { COMMENT_EVENTS, NEED_EVENTS, SelectedWork, WORK_EVENTS } from '$core/work/selected-work';
import {
  itemActions,
  lookOf,
  workActions,
  type WorkAction,
  type WorkActionGroupId,
} from '$core/work/work-actions';
import type { WorkEntry } from '$core/work/work.consumes';
import { detailState, figuresOf } from '$core/work/work-detail';
import {
  WORK_COMMENTS,
  WORK_DETAIL,
  WORK_DOSSIER,
  WORK_DOSSIER_ASSETS,
} from '$core/work/work-detail.operations';
import { WORK_ATTACHMENTS } from '$core/work/work-attachments.operations';
import { WORK_MARKS, WORK_SOURCE } from '$core/work/work-marks';
import { formatWorkStatus } from '$core/work/work-statuses';
import {
  deleteParams,
  isReserved,
  RESERVE_TITLE,
  reserveParams,
  supersedeParams,
  type EditFields,
} from '$core/work/work-edits';
import { DELETE_WORK, RESERVE_WORK, SUPERSEDE_WORK } from '$core/work/work-edits.operations';
import { workWriteRunRefusal } from '$core/work/work-writes';
import { valueMarks } from '$core/marks/value-marks';
import { WorkMoves } from '$core/work/work-moves';
import { WrapperClosings } from '$core/work/wrapper-closings';
import type { Action, ActionGroup } from '$ui/components/action-button/action';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { EpicDetail } from '$patterns/work/detail/epic-detail/epic-detail';
import { FeatureDetail } from '$patterns/work/detail/feature-detail/feature-detail';
import { TaskDetail } from '$patterns/work/detail/task-detail/task-detail';
import { TicketDetail } from '$patterns/work/detail/ticket-detail/ticket-detail';
import { WorkAttachments } from '$patterns/work/detail/work-attachments/work-attachments';
import { WorkBlock } from '$patterns/work/detail/work-block/work-block';
import { WorkDrop } from '$patterns/work/detail/work-drop/work-drop';
import { WorkEdit } from '$patterns/work/detail/work-edit/work-edit';
import { WorkGivenUp } from '$patterns/work/detail/work-given-up/work-given-up';
import { WorkReshape } from '$patterns/work/detail/work-reshape/work-reshape';
import {
  ACTIVE_AGENT_EVENTS,
  concerns,
  WORKSPACE_REFRESH_DEBOUNCE_MS,
} from '$core/workspaces/workspace-events';
import { WorkspaceActivity } from '$core/workspaces/workspace-activity';
import { WORK_ITEM_WORKSPACES } from '$core/workspaces/workspaces.operations';
import { WorkWorkspaces } from '$patterns/work/detail/work-workspaces/work-workspaces';
import { WorkInspiration } from '$patterns/ideas/work-inspiration/work-inspiration';
import { WorkNeedsBadge } from '$patterns/work/work-needs/work-needs-badge';
import { WorkNeedsPanel } from '$patterns/work/work-needs/work-needs-panel';
import { WrapperClosingLine } from '$patterns/work/wrapper-closing/wrapper-closing';

/** Each group's caption, shown below its buttons. */
const GROUP_TITLES: Readonly<Record<WorkActionGroupId, string>> = {
  status: 'Status',
  plan: 'Plan',
  item: 'Item',
};

/** The form open under the title: one at a time. */
type WorkForm = 'block' | 'edit' | 'reshape';

/**
 * A press that does nothing yet. Each use names what the old UI (qits-projects-frontend's entity
 * page) does there.
 */
const notBuiltYet = (): void => undefined;

/**
 * One work item's page, at `/work/detail/<qualified id>`, reached from any card on
 * the board or in a list. Its title (the ids in it references, qits-5272), and its actions by archetype and status, from qits-projects'
 * archetype registry (`Archetypes`, `workActions` in `$core/work/work-actions.ts`). Below, a
 * body of its own per archetype (`$patterns/work/detail/`): the description (Markdown), the
 * archetype's facts, its children as the lists draw them, its dossier and its comments. The item
 * comes from what `SelectedWork` reads (the whole list too when its open reads lack the item, a
 * closed one: `wantClosedWhenMissing`, qits-5108); the rest from the page's own `qitsResource`s (qits-2146),
 * by the URL's qualified id: the item (`WORK_DETAIL`), its thread (`WORK_COMMENTS`) and, as its
 * archetype calls for, its dossier (`WORK_DOSSIER`; an epic's figures too, `WORK_DOSSIER_ASSETS`),
 * handed to the body, which marks what it shows. Any of them failing fails the body.
 * Beside its id, archetype and status, its "needs" badge while it needs an item not at its status
 * yet (`app-work-needs`, epic qits-1899), apart from the Blocked fact and an agent's wait; a
 * VERIFIED ticket's line on how it will close, after them (`app-wrapper-closing`, qits-1873: the
 * line its card shows in the lists, from the project's wrapper closings); below the body, for every
 * archetype but an issue, what it needs, added and removed there (`app-work-needs-panel`, a
 * `patchWork` of the whole `needs` list), after which its own read and the project's work are read
 * again. The panel takes the needs of the item's own read once in, else the project's work's, so
 * it shows even when one of the item's own reads fails (the body then shows "Failed to load").
 * Below the body, the item's inspiration (`app-work-inspiration`, epic qits-888, every archetype as
 * of qits-1792): "Inspired by <idea title>" linking the idea, set or cleared there (`patchWork`),
 * after which the item's own read is read again.
 * Then the item's given-up branches, only when it has any (`app-work-given-up`, qits-5025), from its
 * own read.
 * Last, the item's workspaces in every state, newest first (`WORK_ITEM_WORKSPACES`, by the item's
 * id); the page also wants the open workspaces (`WorkWorkspaces`), for its cards' Workspace links.
 *
 * Wired, through `WorkMoves` (`qitsMutation`): every Status move (`transition`, the item's entry
 * takes the answered status; "Close as done", a CLOSE move, shows only while every direct child is
 * DONE or DROPPED: an epic's features or a feature's tasks as `SelectedWork`'s graph holds them).
 * Drop opens its own form instead of moving at once (`app-work-drop`, qits-248): it asks for the
 * outcome and, where the outcome needs one, a reference, then sends `WorkMoves.drop`.
 *
 * Ported from qits-projects-frontend's entity page (qits-3087), each through its own
 * `qitsMutation` (`work-edits.operations.ts`): Block or Unblock (`app-work-block`, a reason
 * required to block), Edit (`app-work-edit`, a merge patch of the changed fields) and Reshape
 * (`app-work-reshape`, the item restated as another archetype or under another parent) open a
 * form under the title, one at a time; once its write went through, the item and the project's
 * work are read again. The Item group: Reserve for a person or Unreserve (a patch of the tags; a
 * "Reserved for a person" badge beside the facts), Supersede an epic and Delete a ticket, both
 * asking twice. A superseded epic says so and its successor shows in the project's work; a deleted
 * ticket leaves "There is no work item …". A refusal shows under the title. The Refinement
 * room action opens the item's room page (`open-refinement-room`, qits-3086), which finds the room
 * or offers to open one.
 *
 * Staleness (qits-1270): `EntityTransitioned` naming one of the projects read (`ProjectScope`) → the work
 * (`SelectedWork.followTransitions`: the item's status, its children, its actions); naming this
 * item among its `entities[].qualifiedId` → the item's own reads (each resource's `refreshOn`: its
 * started/implemented times move with its status). `EntityCommented` naming this item as its
 * `qualifiedId` → the same reads, which bring the new comment (qits-1660). A needed item's move is an
 * `EntityTransitioned` naming that item, not this one, and `WorkNeedMet` naming this one: the project's work follows it (the badge),
 * and the item's own read (the panel's met marks) is read again on the next visit or edit. A
 * child's or the parent's move changes only their rows in the work, which the first read again
 * reads. qits-projects sends no event for a comment's edit, a dossier page or figure, an edit of the
 * item's fields (description, criteria, assignee, needs…), or a block or unblock: those show on the
 * next visit.
 * The wrapper closings a VERIFIED ticket's line reads follow their events through
 * `WrapperClosings.follow` (qits-1873; see there).
 * `AgentPlaced`, `AgentRequeued`, `AgentObsolete`, `AgentRemoved` naming this item's `workQualifiedId` →
 * the item's workspaces (the resource's `refreshOn`); any of them → the open workspaces
 * (`WorkspaceActivity.follow`). An agent's creation is not announced: a queued agent's row shows once
 * it is placed.
 *
 * The body is picked with `@switch`: which archetype it is is known only in the browser (the server
 * loads no work), so the server render and the browser's first render both draw none.
 */
@Component({
  selector: 'app-work-item-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PageLayoutComponent,
    QitsEntity,
    QitsField,
    Spinner,
    EpicDetail,
    FeatureDetail,
    TaskDetail,
    TicketDetail,
    WorkAttachments,
    WorkBlock,
    WorkDrop,
    WorkEdit,
    WorkGivenUp,
    WorkReshape,
    WorkInspiration,
    WorkNeedsBadge,
    WorkNeedsPanel,
    WorkWorkspaces,
    WrapperClosingLine,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout
        [title]="title()"
        [titleMarks]="titleMarks()"
        [titleProject]="titleProject()"
        [actions]="actions()"
      >
        @if (dropping(); as entry) {
          <app-work-drop
            class="mb-6"
            [entry]="entry"
            (dropped)="dropping.set(null)"
            (cancelled)="dropping.set(null)"
          />
        }
        @if (entry(); as entry) {
          @switch (form()) {
            @case ('block') {
              <app-work-block
                class="mb-6"
                [qualifiedId]="id()"
                [blocked]="canUnblock()"
                (changed)="formDone()"
                (cancelled)="form.set(null)"
              />
            }
            @case ('edit') {
              @if (editBefore(); as before) {
                <app-work-edit
                  class="mb-6"
                  [qualifiedId]="id()"
                  [project]="slug()"
                  [archetype]="entry.archetype"
                  [before]="before"
                  (saved)="formDone()"
                  (outdated)="item.reload()"
                  (cancelled)="form.set(null)"
                />
              }
            }
            @case ('reshape') {
              <app-work-reshape
                class="mb-6"
                [qualifiedId]="id()"
                [archetype]="entry.archetype ?? ''"
                [currentParent]="entry.parentQualifiedId ?? null"
                [registry]="registry()"
                [rows]="work.entries()"
                (reshaped)="formDone()"
                (cancelled)="form.set(null)"
              />
            }
          }
        }
        @if (itemRefusal(); as refusal) {
          <p class="m-0 mb-4 text-sm text-danger" role="alert">{{ refusal }}</p>
        }
        @if (superseded()) {
          <p class="m-0 mb-4 text-sm text-fg" data-superseded>
            Superseded: it is dropped, and its successor draft is in the project's work.
          </p>
        }
        <ui-spinner [state]="work.state()" class="min-h-48">
          <p
            class="m-0 flex-wrap items-center gap-2 text-sm text-fg-soft"
            [class]="entry() ? 'flex' : 'hidden'"
            [attr.data-qits-source]="marks.source"
            [attr.data-qits-item]="itemMark()"
          >
            @if (entity(); as entity) {
              <span
                [qitsEntity]="entity"
                entityKey="qualifiedId"
                [entitySource]="item"
                [fieldOf]="entity"
                [qitsField]="{ derived: ['qualifiedId', 'archetype', 'blocked'] }"
                >{{ facts() }}</span
              >
            } @else {
              <span data-qits-derived="qualifiedId archetype status blocked">{{
                entryFacts()
              }}</span>
            }
            <app-work-needs
              [attr.data-qits-source]="needsSource()"
              data-qits-derived="needs unmetNeeds"
              [needs]="needs()"
              [unmet]="unmetNeeds()"
            />
            @if (reserved()) {
              <span
                class="rounded-full bg-warning-soft px-2 py-0.5 text-xs text-fg"
                [attr.data-qits-source]="detailSource"
                [attr.data-qits-item]="itemMark()"
                data-qits-derived="tags"
                [title]="reserveTitle"
                >Reserved for a person</span
              >
            }
            @if (closesAutomatically()) {
              <app-wrapper-closing [qualifiedId]="id()" />
            }
          </p>
          <p
            class="m-0 text-sm text-fg-soft"
            [class.hidden]="work.state() !== 'loaded' || !!entry()"
          >
            There is no work item {{ id() }}.
          </p>
          <ui-spinner [state]="detailState()" class="mt-6 min-h-24" [class.hidden]="!entry()">
            @if (entry(); as entry) {
              @switch (entry.archetype) {
                @case ('EPIC') {
                  <app-epic-detail
                    [slug]="slug()"
                    [entry]="entry"
                    [item]="item"
                    [comments]="comments"
                    [pages]="pages"
                    [figures]="figures()"
                  />
                }
                @case ('FEATURE') {
                  <app-feature-detail
                    [slug]="slug()"
                    [entry]="entry"
                    [item]="item"
                    [comments]="comments"
                  />
                }
                @case ('TASK') {
                  <app-task-detail
                    [slug]="slug()"
                    [entry]="entry"
                    [item]="item"
                    [comments]="comments"
                  />
                }
                @case ('TICKET') {
                  <app-ticket-detail
                    [slug]="slug()"
                    [entry]="entry"
                    [item]="item"
                    [comments]="comments"
                    [pages]="pages"
                    [figures]="figures()"
                  />
                }
                @case ('ISSUE') {
                  <app-ticket-detail
                    [slug]="slug()"
                    [entry]="entry"
                    [item]="item"
                    [comments]="comments"
                    [pages]="pages"
                    [figures]="figures()"
                  />
                }
              }
            }
          </ui-spinner>
          @if (entry(); as entry) {
            <!-- From the project's work until the item's own data is in, and if that fails (a
                 dossier read refused, say): the needs do not depend on it. -->
            @if (entry.archetype !== 'ISSUE') {
              <app-work-needs-panel
                class="mt-6"
                [attr.data-qits-source]="needsSource()"
                [attr.data-qits-item]="itemMark()"
                data-qits-derived="needs"
                [qualifiedId]="id()"
                [needs]="needs()"
                (changed)="needsChanged()"
              />
            }
            @if (entity(); as entity) {
              <app-work-inspiration
                class="mt-6"
                [slug]="slug()"
                [qualifiedId]="id()"
                [archetype]="entry.archetype"
                [inspiredByQualifiedId]="entity.inspiredByQualifiedId"
                (changed)="inspirationChanged()"
              />
              <app-work-given-up class="mt-8" [item]="item" [slug]="slug()" />
            }
            <app-work-attachments class="mt-8" [qualifiedId]="id()" [attachments]="attachments" />
          }
          <app-work-workspaces
            class="mt-8"
            [class.hidden]="!entry()"
            [workspaces]="history"
            [state]="historyState()"
            [slug]="slug()"
            [qualifiedId]="id()"
          />
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class WorkItemPage {
  protected readonly work = inject(SelectedWork);
  private readonly moves = inject(WorkMoves);
  private readonly archetypes = inject(Archetypes);
  private readonly origins = inject(PlatformOrigins);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly reserving = qitsMutation(RESERVE_WORK);
  private readonly superseding = qitsMutation(SUPERSEDE_WORK);
  private readonly deleting = qitsMutation(DELETE_WORK);

  /** The qualified id in the URL. */
  protected readonly id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('id') ?? '')),
    { initialValue: '' },
  );

  /** The work item the URL names, once the project's work is loaded. */
  protected readonly entry = computed(() =>
    this.work.entries().find((e) => e.qualifiedId === this.id()),
  );

  /**
   * Its qualified id, once the project's work has it: a signal of its own, so a new entry for the
   * same item reads nothing again.
   */
  private readonly entryRef = computed(() => this.entry()?.qualifiedId ?? undefined);

  /**
   * The item's own reads' staleness: `EntityTransitioned` naming it among its
   * `entities[].qualifiedId`, or `EntityCommented` naming it as its `qualifiedId` (qits-1660), or
   * `WorkNeedMet` naming it as the item that needs (its `qualifiedId`, qits-5194).
   */
  private readonly itemEvents = {
    names: [...WORK_EVENTS, ...COMMENT_EVENTS, ...NEED_EVENTS],
    when: (event: QitsDomainEvent) => {
      const ref = this.entryRef();
      return !!ref && payloadIds(event).qualifiedIds.includes(ref);
    },
  };

  /** The URL's qualified id as the item's reads take it; in the browser only. */
  private readonly ref = computed(() => {
    const qualifiedId = this.browser ? this.id() : '';
    return qualifiedId ? { path: { qualifiedId } } : undefined;
  });

  /** The item itself (description, facts, needs, inspiration). */
  protected readonly item = qitsResource(WORK_DETAIL, () => this.ref(), {
    refreshOn: this.itemEvents,
  });

  /** Its thread. */
  protected readonly comments = qitsResource(WORK_COMMENTS, () => this.ref(), {
    refreshOn: this.itemEvents,
  });

  /** Its file attachments (qits-5882), metadata only, for every archetype. */
  protected readonly attachments = qitsResource(WORK_ATTACHMENTS, () => this.ref(), {
    refreshOn: this.itemEvents,
  });

  /** The item's archetype as its own read says it: the dossier's reads wait for it. */
  private readonly archetype = computed(() => this.entity()?.archetype);

  /** The item as read; none until it is in, and after a failed read. */
  protected readonly entity = computed(() =>
    this.item.hasValue() ? this.item.value() : undefined,
  );

  /** An epic's or a ticket's dossier pages. */
  protected readonly pages = qitsResource(
    WORK_DOSSIER,
    () => {
      const archetype = this.archetype();
      return archetype === 'EPIC' || archetype === 'TICKET' ? this.ref() : undefined;
    },
    { refreshOn: this.itemEvents },
  );

  /** An epic's or a ticket's dossier figures. */
  private readonly assets = qitsResource(
    WORK_DOSSIER_ASSETS,
    () => {
      const archetype = this.archetype();
      return archetype === 'EPIC' || archetype === 'TICKET' ? this.ref() : undefined;
    },
    { refreshOn: this.itemEvents },
  );

  /** Where each figure or attachment the item's dossier pages name loads from. */
  protected readonly figures = computed(() =>
    figuresOf(this.origins.api('projects'), this.id(), [
      ...((this.assets.hasValue() ? this.assets.value()?.assets : undefined) ?? []),
      ...((this.attachments.hasValue() ? this.attachments.value()?.attachments : undefined) ?? []),
    ]),
  );

  /**
   * The body's state: loading until the item, its thread and the dossier its archetype calls for
   * are read; any failed read fails the whole body, as one read did.
   */
  protected readonly detailState = computed(() =>
    detailState(this.item, this.comments, this.pages, this.assets),
  );

  /** The item's workspaces in every state, by its qualified id, once the project's work has it. */
  protected readonly history = qitsResource(
    WORK_ITEM_WORKSPACES,
    () => {
      const workRef = this.entryRef();
      return workRef ? { path: { workRef } } : undefined;
    },
    {
      refreshOn: {
        names: ACTIVE_AGENT_EVENTS,
        when: (event) => concerns(event, { workQualifiedId: this.entryRef() }),
        debounceMs: WORKSPACE_REFRESH_DEBOUNCE_MS,
      },
    },
  );

  protected readonly historyState = computed(() => loadState(this.history));

  protected readonly title = computed(() => this.entry()?.title ?? this.id());
  /** The title's data marks (qits-2146): the item's title, once the project's work has it. */
  protected readonly titleMarks = computed(() => {
    const entry = this.entry();
    return entry?.title != null
      ? valueMarks(WORK_SOURCE, entry, 'qualifiedId', 'title')
      : undefined;
  });
  /** Whose text the title is, for the ids in it; none while it is only the item's own id. */
  protected readonly titleProject = computed(() =>
    this.entry()?.title != null ? this.slug() : undefined,
  );

  protected readonly facts = computed(() => {
    const entry = this.entry();
    if (!entry) return '';
    const formatted = formatWorkStatus(entry.status, this.blocked());
    const status = formatted ? ` · ${formatted}` : '';
    return `${entry.qualifiedId} · ${(entry.archetype ?? '').toLowerCase()}${status}`;
  });

  /** Header facts before `WORK_DETAIL` arrives, derived strictly from `SelectedWork`. */
  protected readonly entryFacts = computed(() => {
    const entry = this.entry();
    if (!entry) return '';
    const formatted = formatWorkStatus(entry.status, entry.blocked);
    const status = formatted ? ` · ${formatted}` : '';
    return `${entry.qualifiedId} · ${(entry.archetype ?? '').toLowerCase()}${status}`;
  });

  /**
   * Whether the item is a VERIFIED ticket, which closes on its own (qits-150): its facts then say
   * how its wrapper closing stands (qits-1873).
   */
  protected readonly closesAutomatically = computed(() => {
    const entry = this.entry();
    return entry?.archetype === 'TICKET' && entry.status === 'VERIFIED';
  });

  /** The slug of the item's own project (qits-5892), for its links and the ids its text names. */
  protected readonly slug = computed(
    () => projectOf(this.entry()) ?? projectOfItem(this.id()) ?? '',
  );

  /**
   * What the item needs: its own read's once read (it follows the panel's edits at once), else the
   * project's work's.
   */
  protected readonly needs = computed(() => this.entity()?.needs ?? this.entry()?.needs ?? []);

  /**
   * The data marks of the item the header shows (qits-2141), as plain attributes: the project's
   * work is `SelectedWork`'s read, which the rule cannot trace (`work-marks.ts`). The needs name
   * the read they come from: the item's own once in, else the project's work.
   */
  protected readonly marks = WORK_MARKS;
  protected readonly itemMark = computed(() => {
    const entry = this.entry();
    return entry ? WORK_MARKS.item(entry) : null;
  });
  protected readonly needsSource = computed(() =>
    this.entity() ? sourceMark(WORK_DETAIL) : WORK_MARKS.source,
  );

  /** How many of them are not met, from the same read as {@link needs}. */
  protected readonly unmetNeeds = computed(() => {
    const entity = this.entity();
    return entity ? entity.unmetNeeds : this.entry()?.unmetNeeds;
  });

  /**
   * The Needs panel's write went through: the item's own read and the project's work hold its
   * needs, so both are read again (no event follows the edit, and the answer omits the needs).
   */
  protected needsChanged(): void {
    this.item.reload();
    this.work.reload();
  }

  /** The item's inspiration changed: its own read holds it, so it is read again. */
  protected inspirationChanged(): void {
    this.item.reload();
  }

  /** The item the Drop form is open for; null while it is closed. */
  protected readonly dropping = signal<WorkEntry | null>(null);

  /** The form open under the title (Block or Unblock, Edit, Reshape); null for none. */
  protected readonly form = signal<WorkForm | null>(null);

  /** Supersede or Delete, pressed once: the next press sends it. */
  private readonly confirming = signal<'supersede' | 'delete' | null>(null);

  /** An item action in flight (Reserve, Supersede, Delete). */
  private readonly writing = signal(false);

  /** Why the last item action failed; null after one went through. */
  protected readonly itemRefusal = signal<string | null>(null);

  /** The successor draft's qualified id, once Supersede went through. */
  protected readonly superseded = signal<string | null>(null);

  /** Whether the item is blocked, as its own read or the project's work says. */
  protected readonly blocked = computed(
    () => (this.entity()?.blocked ?? this.entry()?.blocked) === true,
  );

  /**
   * Whether the item has a clearable block (explicit or agent-waiting): items blocked solely by
   * unmet needs (`blockSource === 'UNMET_NEEDS'`) offer **Block** rather than a no-op **Unblock**.
   */
  protected readonly canUnblock = computed(
    () => this.entity()?.blocked === true && this.entity()?.blockSource !== 'UNMET_NEEDS',
  );

  /** Whether the item is reserved for a person; undefined until its own read is in. */
  protected readonly reserved = computed(() => {
    const entity = this.entity();
    return entity ? isReserved(entity.tags) : undefined;
  });

  protected readonly reserveTitle = RESERVE_TITLE;
  protected readonly detailSource = sourceMark(WORK_DETAIL);

  /** Every archetype of the registry, for Reshape. */
  protected readonly registry = this.archetypes.all;

  /** The fields Edit starts from: the title from the project's work, the rest from its own read. */
  protected readonly editBefore = computed((): EditFields | undefined => {
    const entry = this.entry();
    const entity = this.entity();
    if (!entry || !entity) return undefined;
    return {
      title: entry.title ?? '',
      description: entity.description ?? '',
      impetus: entity.impetus ?? '',
      ticketType: entity.ticketType ?? '',
      assignee: assigneeOf(entity),
    };
  });

  /** A form's write went through: it closes, and the item and the project's work are read again. */
  protected formDone(): void {
    this.form.set(null);
    this.item.reload();
    this.work.reload();
  }

  /** The actions for the item's archetype and status, from the archetype registry. */
  protected readonly actions = computed((): readonly ActionGroup[] => {
    const entry = this.entry();
    if (!entry) return [];
    const registry = this.archetypes.of(entry.archetype);
    const graph = this.work.graph();
    const status = graph.statusOf(entry);
    // A CLOSE move's gate reads the direct children (qits-1757): the item's children in the work
    // tree (an epic's features, a feature's tasks), by their own status.
    const children = graph.nodeOf(entry).children.map((child) => child.entry.status);
    const item = itemActions(registry, entry.archetype, status, {
      reserved: this.reserved(),
      confirming: this.confirming(),
    });
    const groups = [
      ...workActions(registry, entry.archetype, status, children, this.canUnblock()),
      ...(item ? [item] : []),
    ];
    return groups.map((group) => ({
      title: GROUP_TITLES[group.id],
      actions: group.actions.map((action) => this.action(action, entry)),
    }));
  });

  constructor() {
    const destroy = inject(DestroyRef);
    this.work.followTransitions(destroy);
    // A closed item (a DONE ticket, a DROPPED epic) is in the whole list only (qits-5108).
    this.work.wantClosedWhenMissing(() => !!this.entry(), destroy);
    inject(WrapperClosings).follow(destroy);
    // In the browser only, as the work: the server render holds no token to send.
    if (this.browser) {
      this.archetypes.want();
      const workspaces = inject(WorkspaceActivity);
      workspaces.wantOpen();
      workspaces.follow(destroy);
    }
  }

  /** The Refinement room action: the item's room page (qits-3086), which opens or finds it. */
  protected readonly refining = outcomes('open-refinement-room', {
    room: exit('work/detail/:id/refinement'),
  });

  private action(action: WorkAction, entry: WorkEntry): Action {
    const own =
      action.kind === 'reserve' || action.kind === 'supersede' || action.kind === 'delete';
    return {
      ...lookOf(action),
      ...(action.kind === 'refine' ? { outcomes: [this.refining.room] } : {}),
      callback: this.callbackOf(action, entry),
      ...(own ? { disabled: this.writing() } : {}),
    };
  }

  /** Opens `form` (closing any other, and disarming Supersede and Delete). */
  private open(form: WorkForm): void {
    this.confirming.set(null);
    this.itemRefusal.set(null);
    this.form.set(form);
  }

  /**
   * Runs an item action; a refusal says what could not be done. `done` follows a write that went
   * through.
   */
  private async itemWrite(doing: string, write: () => Promise<unknown>, done: () => void) {
    if (this.writing()) return;
    this.writing.set(true);
    this.itemRefusal.set(null);
    try {
      await write();
      done();
    } catch (error) {
      this.itemRefusal.set(`Could not ${doing} — ${workWriteRunRefusal(error)}`);
    } finally {
      this.confirming.set(null);
      this.writing.set(false);
    }
  }

  /** Reserve for a person, or not: the item's own read holds its tags, so it is read again. */
  private reserve(reserve: boolean): void {
    const tags = this.entity()?.tags;
    void this.itemWrite(
      reserve ? 'reserve it' : 'unreserve it',
      () => this.reserving.run(reserveParams(this.id(), tags, reserve)),
      () => this.item.reload(),
    );
  }

  /** Supersede, on its second press: the epic is dropped and its successor drafted. */
  private supersede(): void {
    if (this.confirming() !== 'supersede') {
      this.confirming.set('supersede');
      return;
    }
    void this.itemWrite(
      'supersede it',
      async () =>
        this.superseded.set(
          (await this.superseding.run(supersedeParams(this.id())))?.supersededByQualifiedId ?? '',
        ),
      () => {
        this.item.reload();
        this.work.reload();
      },
    );
  }

  /** Delete, on its second press: the ticket is gone, so the project's work is read again. */
  private remove(): void {
    if (this.confirming() !== 'delete') {
      this.confirming.set('delete');
      return;
    }
    void this.itemWrite(
      'delete it',
      () => this.deleting.run(deleteParams(this.id())),
      () => this.work.reload(),
    );
  }

  private callbackOf(action: WorkAction, entry: WorkEntry): () => void {
    switch (action.kind) {
      case 'move': {
        const target = action.move.to as WorkStatus | undefined;
        if (!target) return notBuiltYet;
        // DROP opens its own form (the outcome, and its reference) instead of moving at once;
        // `app-work-drop` sends it (qits-248).
        if (action.move.kind === 'DROP') return () => this.dropping.set(entry);
        return () => void this.moves.transition(entry, target);
      }
      case 'block':
      case 'unblock':
        return () => this.open('block');
      case 'edit':
        return () => this.open('edit');
      case 'reshape':
        return () => this.open('reshape');
      case 'reserve':
        return () => this.reserve(!action.reserved);
      case 'supersede':
        return () => this.supersede();
      case 'delete':
        return () => this.remove();
      case 'refine':
        return () => void this.refining.room.go({ id: this.id() });
    }
  }
}
