import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
  type QitsDomainEvent,
} from '@qits/angular';
import { readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import { mayNameProject } from '$core/events/project-ref';
import { payloadIds } from '$core/events/refresh-on';
import {
  isRoomChange,
  ROOM_EVENTS,
  roomChangeKind,
  roomRefresh,
  type RoomChangeKind,
} from '$core/refinement/room-events';
import {
  followProjectRooms,
  followRoom,
  followRoomChanges,
  ROOM_LIVE,
} from '$core/refinement/room-live';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { projectOf, projectOfItem } from '$core/work/work-ids';
import type { PeerRoom } from '$core/refinement/refinement.consumes';
import {
  ENSURE_REFINEMENT,
  PROJECT_REFINEMENTS,
  REFINEMENT_ATTACHMENTS,
  START_WORK_REFINEMENT,
  WORK_REFINEMENT,
} from '$core/refinement/refinement.operations';
import {
  activityLabel,
  dossierEditable,
  ROOM_TABS,
  roomTab,
  wantsSession,
} from '$core/refinement/refinement-room';
import { loadState } from '$core/resources/load-state';
import { Archetypes } from '$core/work/archetypes';
import type { WorkStatus } from '$core/work/moves';
import { SelectedWork, WORK_EVENTS } from '$core/work/selected-work';
import { lookOf, workActions } from '$core/work/work-actions';
import type { WorkEntry } from '$core/work/work.consumes';
import { figuresOf } from '$core/work/work-detail';
import { WORK_DETAIL, WORK_DOSSIER, WORK_DOSSIER_ASSETS } from '$core/work/work-detail.operations';
import { WorkMoves } from '$core/work/work-moves';
import { formatWorkStatus } from '$core/work/work-statuses';
import { workWriteRunRefusal } from '$core/work/work-writes';
import type { Action, ActionGroup } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Markdown } from '$ui/components/markdown/markdown';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { RoomChat } from '$patterns/refinement/room-chat/room-chat';
import { RoomDesigns } from '$patterns/refinement/room-designs/room-designs';
import { RoomSession } from '$patterns/refinement/room-session/room-session';
import { RoomSessionTree } from '$patterns/refinement/room-session-tree/room-session-tree';
import { RoomSketch } from '$patterns/refinement/room-sketch/room-sketch';
import { WorkDossier } from '$patterns/work/detail/work-dossier/work-dossier';
import { WorkDrop } from '$patterns/work/detail/work-drop/work-drop';

/** What the page shows of its room: whether there is one, its session and its conversation. */
const SHOWN_CHANGES: readonly RoomChangeKind[] = ['ROOM', 'SESSION', 'CHAT'];
/** What a list of rooms shows of each. */
const PEER_CHANGES: readonly RoomChangeKind[] = ['ROOM', 'SESSION'];

/**
 * A work item's refinement room (qits-3086, ported from qits-projects-frontend's room at
 * `:project/work/:number/refinement`), at `/work/detail/<qualified id>/refinement`.
 * The address names the item, never the room: the room is looked up by it (`WORK_REFINEMENT`), so
 * an address outlives a room discarded and opened again. A room is a session of the
 * front desk (epic qits-770; its agent is one of the project `qits`, qits-5404), addressed by its
 * row id.
 *
 * - With no room, the page offers **Start refining** (`START_WORK_REFINEMENT`, find-or-create), and
 *   says the service's reason when it refuses (an item past REPORTED, the cap on rooms, which
 *   counts those of all projects).
 * - With a room, entering asks for its session once (`ENSURE_REFINEMENT`) when it is neither running
 *   nor on its way, as the old room did; a refusal is said above the tabs.
 * - The tabs ride in `?tab=` (`ROOM_TABS`; an unknown or missing tab is the first), each an exit to
 *   this page (`switch-refinement-tab`):
 *   - **Item**: the item's facts, a ticket's impetus and the description (`WORK_DETAIL`), its Status
 *     moves (`WorkMoves`, as on its page; Drop opens `app-work-drop`), after which the page opens
 *     the item (`leave-refinement-room` `item`), and the project's rooms with their agents'
 *     activity (`PROJECT_REFINEMENTS`, this one marked), each opening that room's Chat
 *     (`open-refinement-peer`; by the item's qualified id).
 *   - **Session**: `app-room-session` (state, Start, Stop, Discard, the live terminal), then
 *     `app-room-session-tree` (qits-3089: the sessions of the room's agent).
 *   - **Chat**: `app-room-chat` (the conversation, the prompt draft, the images).
 *   - **Dossier**: `app-work-dossier` over the item's pages (`WORK_DOSSIER`, an epic's figures
 *     `WORK_DOSSIER_ASSETS`), editable for a ticket, and for an epic while REPORTED.
 *   - **Sketch**: `app-room-sketch`. **Designs**: `app-room-designs`.
 * - The room's images (`REFINEMENT_ATTACHMENTS`) are read here for Chat and Sketch.
 * - A discard leaves the item's page offering Start refining again.
 *
 * Staleness (qits-1270): `EntityTransitioned` naming this item (`entities[].qualifiedId`) → the item's
 * read and the room (a move can end it); the project's work follows its own events
 * (`SelectedWork.followTransitions`). The room follows its live stream of qits-projects (qits-5603,
 * `followRoom` by the item, `ROOM_LIVE` for the tabs), each read again for its kind and all of them
 * once when the stream is ready again. `ROOM`, `SESSION` and `CHAT` read the room (a room of this item
 * opened or discarded elsewhere is matched by the item's qualified id), so the session's state shows
 * and the chat attaches to the new command; `IMAGES` the images; `DRAFT` the Chat tab's draft,
 * `DESIGNS` the Designs tab's list, `SESSION` the session history (each in its pattern); `ROOM` and
 * `SESSION`, of whichever room of the project, the peers. While there is no stream (`isAway`) the event
 * `RefinementRoomChanged` says the same (qits-3088), if the service still sends it; of the other rooms
 * always, for a service whose stream does not tell of them yet. The
 * page still reads again right after its own writes, which do not wait for their event. Not ported: the old room's Starting tab (a legacy container room's
 * process log; a session room has none), its Files and Web view (a legacy container room's), the
 * Agents tab's Resume, Fork and plugins, and the prompt rewrite (for a session room the old page
 * launched none of them: the desk launches and resumes the room's session; qits-3089), and the old
 * `:project/epics/:epicSlug/refining` address (this app routes work by qualified id only).
 */
@Component({
  selector: 'app-refinement-room-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    EmptyText,
    Markdown,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    RoomChat,
    RoomDesigns,
    RoomSession,
    RoomSessionTree,
    RoomSketch,
    Spinner,
    WorkDossier,
    WorkDrop,
  ],
  // The tabs follow the page's one stream.
  providers: [{ provide: ROOM_LIVE, useFactory: () => inject(RefinementRoomPage).live }],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout [title]="title()" [titleProject]="titleProject()" [actions]="actions()">
        <p class="m-0 mb-4 flex flex-wrap items-center gap-2 text-sm text-fg-soft">
          <a
            class="font-mono text-xs font-semibold text-accent no-underline hover:underline"
            [qitsExit]="leaving.item"
            [exitParams]="{ id: id() }"
            >{{ id() }}</a
          >
          <span>· Refinement room</span>
          @if (entry(); as entry) {
            @if (detail(); as detail) {
              <span
                [qitsEntity]="detail"
                entityKey="qualifiedId"
                [entitySource]="item"
                [fieldOf]="detail"
                [qitsField]="{ derived: ['archetype', 'blocked'] }"
                >{{ facts() }}</span
              >
            } @else {
              <span data-qits-derived="archetype status blocked">{{ entryFacts() }}</span>
            }
          }
        </p>
        @if (dropping(); as entry) {
          <app-work-drop
            class="mb-6"
            [entry]="entry"
            (dropped)="moved()"
            (cancelled)="dropping.set(null)"
          />
        }
        @if (moveRefusal(); as refusal) {
          <p class="m-0 mb-4 text-sm text-danger" role="alert">{{ refusal }}</p>
        }
        <ui-spinner [state]="roomState()" class="min-h-48">
          @if (room(); as room) {
            @if (ensureRefusal(); as refusal) {
              <p class="m-0 mb-4 text-sm text-danger" role="alert">
                The session could not be started on entry — {{ refusal }}
              </p>
            }
            <nav aria-label="Refinement room">
              <ul class="m-0 flex list-none gap-1 overflow-x-auto border-b border-line p-0">
                @for (each of tabs; track each.slug) {
                  <li class="shrink-0">
                    <a
                      class="-mb-px flex items-center border-b-2 border-transparent px-3 py-2 text-sm text-fg-soft no-underline hover:text-fg aria-[current=page]:border-fg aria-[current=page]:font-semibold aria-[current=page]:text-fg"
                      [qitsExit]="switching.open"
                      [exitParams]="{ id: id() }"
                      [exitQueryParams]="{ tab: each.slug === 'item' ? null : each.slug }"
                      [exitCurrent]="tab() === each.slug ? 'page' : null"
                      >{{ each.label }}</a
                    >
                  </li>
                }
              </ul>
            </nav>
            <div class="pt-4">
              @switch (tab()) {
                @case ('item') {
                  <div class="flex flex-col gap-6">
                    @if (detail(); as detail) {
                      @if (detail.impetus) {
                        <p
                          class="m-0 text-sm text-fg"
                          [qitsEntity]="detail"
                          entityKey="qualifiedId"
                          [entitySource]="item"
                        >
                          <span class="font-semibold">Impetus: </span>
                          <span [fieldOf]="detail" qitsField="impetus">{{ detail.impetus }}</span>
                        </p>
                      }
                      <ui-markdown
                        class="max-w-[48rem]"
                        [qitsEntity]="detail"
                        entityKey="qualifiedId"
                        [entitySource]="item"
                        [fieldOf]="detail"
                        qitsField="description"
                        [text]="detail.description ?? ''"
                        [workProject]="slug()"
                      />
                    } @else {
                      <ui-spinner [state]="itemState()" class="min-h-16" />
                    }
                    <section class="flex flex-col gap-2" aria-label="Rooms">
                      <h2 class="m-0 text-base font-semibold text-fg">Rooms in this project</h2>
                      <ul class="m-0 flex list-none flex-col gap-1 p-0" [qitsEntityList]="peers">
                        @for (peer of rooms(); track peer.id) {
                          <li class="text-sm" [qitsEntity]="peer" entityKey="id">
                            <a
                              class="font-mono text-xs font-semibold text-accent no-underline hover:underline"
                              [qitsExit]="peering.room"
                              [exitParams]="{ id: peer.qualifiedId ?? '' }"
                              [exitQueryParams]="{ tab: 'chat' }"
                              [exitCurrent]="peer.id === room.id ? 'page' : null"
                              [fieldOf]="peer"
                              qitsField="qualifiedId"
                              >{{ peer.qualifiedId ?? '' }}</a
                            >
                            @if (peer.id === room.id) {
                              <span class="ml-1 text-fg-muted">(this room)</span>
                            }
                            <span
                              class="ml-2 text-fg-soft"
                              [fieldOf]="peer"
                              [qitsField]="{ derived: ['agentActivity'] }"
                              >{{ peerActivity(peer) }}</span
                            >
                          </li>
                        }
                      </ul>
                    </section>
                  </div>
                }
                @case ('session') {
                  <app-room-session
                    [room]="room"
                    (changed)="roomRead.reload()"
                    (discarded)="discarded()"
                  />
                  <app-room-session-tree class="mt-6" [room]="room" />
                }
                @case ('chat') {
                  <app-room-chat [room]="room" [images]="images" />
                }
                @case ('dossier') {
                  <app-work-dossier
                    [pages]="pages"
                    [figures]="figures()"
                    [editFor]="dossierEditFor()"
                  />
                }
                @case ('sketch') {
                  <app-room-sketch [roomId]="room.id ?? 0" [images]="images" />
                }
                @case ('designs') {
                  <app-room-designs [roomId]="room.id ?? 0" />
                }
              }
            </div>
          } @else {
            <section
              uiEmptyText
              class="flex flex-col items-start gap-3"
              aria-label="Start refining"
            >
              <h2 class="m-0 text-base font-semibold text-fg">No refinement room is open</h2>
              <p class="m-0 max-w-[48rem] text-sm text-fg-soft">
                Refining happens in a room, a session of the front desk. There is none right now:
                nobody opened one, or the last one was discarded. The service opens a room only
                while the item is in the first status of its walk.
              </p>
              <ui-action-button [action]="startAction()" />
              @if (startRefusal(); as refusal) {
                <p class="m-0 text-sm text-danger" role="alert">
                  That did not work — {{ refusal }}
                </p>
              }
            </section>
          }
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class RefinementRoomPage {
  protected readonly work = inject(SelectedWork);
  private readonly archetypes = inject(Archetypes);
  private readonly workMoves = inject(WorkMoves);
  private readonly origins = inject(PlatformOrigins);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly route = inject(ActivatedRoute);
  private readonly starting = qitsMutation(START_WORK_REFINEMENT);
  private readonly ensuring = qitsMutation(ENSURE_REFINEMENT);

  protected readonly tabs = ROOM_TABS;

  protected readonly switching = outcomes('switch-refinement-tab', {
    open: exit('work/detail/:id/refinement'),
  });
  protected readonly leaving = outcomes('leave-refinement-room', {
    item: exit('work/detail/:id'),
  });
  protected readonly peering = outcomes('open-refinement-peer', {
    room: exit('work/detail/:id/refinement'),
  });

  /** The qualified id in the URL. */
  protected readonly id = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('id') ?? '')),
    { initialValue: '' },
  );
  /** The tab `?tab=` names. */
  protected readonly tab = toSignal(
    this.route.queryParamMap.pipe(map((params) => roomTab(params.get('tab')))),
    { initialValue: roomTab(null) },
  );

  /** The slug of the item's own project (qits-5892). */
  protected readonly slug = computed(
    () => projectOf(this.entry()) ?? projectOfItem(this.id()) ?? '',
  );

  /**
   * The item, once the project's work is loaded. The URL names it by qualified id; an old address
   * names it by its UUID, which the room and item doors still take: its own read then says which
   * item it is.
   */
  protected readonly entry = computed(
    () => this.work.entryOf(this.id()) ?? this.work.entryOf(this.readId()),
  );
  private readonly entryRef = computed(() => this.entry()?.qualifiedId);

  protected readonly title = computed(() => this.entry()?.title ?? this.id());
  /** Whose text the title is, for the ids in it; none while it is only the item's own id. */
  protected readonly titleProject = computed(() =>
    this.entry()?.title != null ? this.slug() : undefined,
  );
  protected readonly facts = computed(() => {
    const entry = this.entry();
    if (!entry) return '';
    const formatted = formatWorkStatus(entry.status, this.detail()?.blocked ?? entry.blocked);
    const status = formatted ? ` · ${formatted}` : '';
    return `· ${(entry.archetype ?? '').toLowerCase()}${status}`;
  });

  /** Header facts before `WORK_DETAIL` arrives, derived strictly from `SelectedWork`. */
  protected readonly entryFacts = computed(() => {
    const entry = this.entry();
    if (!entry) return '';
    const formatted = formatWorkStatus(entry.status, entry.blocked);
    const status = formatted ? ` · ${formatted}` : '';
    return `· ${(entry.archetype ?? '').toLowerCase()}${status}`;
  });

  /** `EntityTransitioned` naming this item. */
  private readonly itemEvents = {
    names: WORK_EVENTS,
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

  /** The live stream of the item's room, for the tabs too (`ROOM_LIVE`). */
  readonly live = followRoom(() => (this.browser ? this.id() || undefined : undefined));

  /**
   * The item's room, or none: read again on `EntityTransitioned` naming the item, and on
   * a change of the room's session or conversation (`SESSION`, `CHAT`: the chat
   * attaches to the room's new command), or of a room of this item opened or discarded (`ROOM`).
   */
  protected readonly roomRead = qitsResource(
    readSettled(WORK_REFINEMENT, () => this.live()),
    () => this.ref(),
    {
      refreshOn: {
        names: [...WORK_EVENTS, ...ROOM_EVENTS],
        when: (event: QitsDomainEvent): boolean =>
          event.name === ROOM_EVENTS[0]
            ? isAway(this.live()) &&
              isRoomChange(event, SHOWN_CHANGES, this.roomId(), this.itemRef())
            : this.itemEvents.when(event),
      },
    },
  );
  protected readonly roomState = computed(() => loadState(this.roomRead));
  protected readonly room = computed(() =>
    this.roomRead.hasValue() ? (this.roomRead.value()?.refinement ?? null) : null,
  );
  /** What the item's room is matched by before its id is known. */
  private readonly itemRef = computed(() => this.entryRef() ?? this.id());
  private readonly roomId = computed((): number | undefined => this.room()?.id ?? undefined);

  /** The item itself: its description and impetus. */
  protected readonly item = qitsResource(WORK_DETAIL, () => this.ref(), {
    refreshOn: this.itemEvents,
  });
  protected readonly itemState = computed(() => loadState(this.item));
  protected readonly detail = computed(() =>
    this.item.hasValue() ? this.item.value() : undefined,
  );

  /** The project's rooms, while this one is open: read again when any of them opens, ends or moves. */
  protected readonly peers = qitsResource(
    readSettled(PROJECT_REFINEMENTS, () => this.live()),
    () => {
      const projectId = this.slug();
      return this.browser && projectId && this.roomId() != null
        ? { path: { projectId } }
        : undefined;
    },
    {
      refreshOn: {
        names: ROOM_EVENTS,
        when: (event: QitsDomainEvent) =>
          ['ROOM', 'SESSION'].includes(roomChangeKind(event) ?? '') &&
          (isAway(this.live()) ||
            !isRoomChange(event, PEER_CHANGES, this.roomId(), this.itemRef())) &&
          mayNameProject(event, this.slug()),
      },
    },
  );
  protected readonly rooms = computed(
    () => (this.peers.hasValue() ? this.peers.value()?.refinements : undefined) ?? [],
  );

  /** The room's images, for Chat and Sketch: read again when they change (`IMAGES`). */
  protected readonly images = qitsResource(
    readSettled(REFINEMENT_ATTACHMENTS, () => this.live()),
    () => {
      const id = this.roomId();
      return this.browser && id != null ? { path: { id: `${id}` } } : undefined;
    },
    { refreshOn: roomRefresh(['IMAGES'], () => this.roomId(), this.live) },
  );

  /** The item's dossier pages (an epic's or a ticket's). */
  protected readonly pages = qitsResource(
    WORK_DOSSIER,
    () => {
      const archetype = this.entry()?.archetype;
      return archetype === 'EPIC' || archetype === 'TICKET' ? this.ref() : undefined;
    },
    { refreshOn: this.itemEvents },
  );
  /** An epic's dossier figures. */
  private readonly assets = qitsResource(WORK_DOSSIER_ASSETS, () =>
    this.entry()?.archetype === 'EPIC' ? this.ref() : undefined,
  );
  protected readonly figures = computed(() =>
    figuresOf(
      this.origins.api('projects'),
      this.id(),
      (this.assets.hasValue() ? this.assets.value()?.assets : undefined) ?? [],
    ),
  );
  protected readonly dossierEditFor = computed(() => {
    const entry = this.entry();
    return entry && dossierEditable(entry.archetype, entry.status) ? this.id() : undefined;
  });

  protected readonly startRefusal = signal<string | null>(null);
  protected readonly ensureRefusal = signal<string | null>(null);
  private readonly opening = signal(false);
  /** The room the page asked a session for on entry. */
  private ensuredFor: number | null = null;

  protected readonly startAction = computed((): Action => ({
    label: this.opening() ? 'Starting…' : 'Start refining',
    variant: 'success',
    disabled: this.opening() || !this.browser,
    details: { items: ['Opens a room for this item: a session of the front desk.'] },
    callback: () => void this.start(),
  }));

  /** The item the Drop form is open for. */
  protected readonly dropping = signal<WorkEntry | null>(null);

  /** The item's qualified id, as its own read says it. */
  private readId(): string | null | undefined {
    return this.detail()?.qualifiedId;
  }

  /** Why the last Status move failed. */
  protected readonly moveRefusal = computed(() => {
    const ref = this.entryRef();
    return ref ? (this.workMoves.refusals()[ref] ?? null) : null;
  });

  /** The item's Status moves, from the archetype registry, as on its page. */
  protected readonly actions = computed((): readonly ActionGroup[] => {
    const entry = this.entry();
    if (!entry || !this.room()) return [];
    const registry = this.archetypes.of(entry.archetype);
    const status = this.work.graph().statusOf(entry);
    const children = this.work
      .graph()
      .nodeOf(entry)
      .children.map((child) => child.entry.status);
    const moves = workActions(registry, entry.archetype, status, children)
      .find((group) => group.id === 'status')
      ?.actions.flatMap((action) => (action.kind === 'move' ? [action] : []));
    if (!moves?.length) return [];
    return [
      {
        title: 'Status',
        actions: moves.map((action) => ({
          ...lookOf(action),
          ...(action.move.kind === 'DROP' ? {} : { outcomes: [this.leaving.item] }),
          callback: () => void this.move(entry, action.move.to, action.move.kind === 'DROP'),
        })),
      },
    ];
  });

  constructor() {
    const destroy = inject(DestroyRef);
    this.work.followTransitions(destroy);
    // A closed item is in the whole list only (qits-5108).
    this.work.wantClosedWhenMissing(() => !!this.entry(), destroy);
    if (!this.browser) return;
    const [room, item] = [() => this.roomId(), () => this.itemRef()];
    followRoomChanges(this.live, this.roomRead, SHOWN_CHANGES, room, item);
    followProjectRooms(this.live, this.peers, PEER_CHANGES);
    followRoomChanges(this.live, this.images, ['IMAGES'], room);
    this.archetypes.want();
    // Entering the room asks for its session once, unless it runs or is on its way.
    effect(() => {
      const room = this.room();
      if (!room || room.id == null || this.ensuredFor === room.id) return;
      this.ensuredFor = room.id;
      if (!wantsSession(room)) return;
      const id = room.id;
      untracked(() => void this.ensure(id));
    });
  }

  protected peerActivity(peer: PeerRoom): string {
    return activityLabel(peer.agentActivity) ?? 'No agent activity reported';
  }

  /** The room was torn down: the page reads it again, and offers Start refining. */
  protected discarded(): void {
    this.ensuredFor = null;
    this.roomRead.reload();
  }

  /** A Drop went through: the item has left the room's walk, so its page opens. */
  protected moved(): void {
    this.dropping.set(null);
    void this.leaving.item.go({ id: this.id() });
  }

  private async move(entry: WorkEntry, to: string | undefined, drop: boolean): Promise<void> {
    if (!to) return;
    if (drop) {
      this.dropping.set(entry);
      return;
    }
    await this.workMoves.transition(entry, to as WorkStatus);
    if (!this.moveRefusal()) this.moved();
  }

  private async start(): Promise<void> {
    const qualifiedId = this.id();
    if (!qualifiedId || this.opening()) return;
    this.opening.set(true);
    this.startRefusal.set(null);
    try {
      await this.starting.run({ path: { qualifiedId } });
      this.roomRead.reload();
    } catch (error) {
      this.startRefusal.set(workWriteRunRefusal(error));
    } finally {
      this.opening.set(false);
    }
  }

  private async ensure(id: number): Promise<void> {
    this.ensureRefusal.set(null);
    try {
      await this.ensuring.run({ path: { id: `${id}` } });
      this.roomRead.reload();
    } catch (error) {
      this.ensureRefusal.set(workWriteRunRefusal(error));
    }
  }
}
