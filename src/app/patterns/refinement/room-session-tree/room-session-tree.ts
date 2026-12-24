import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  PLATFORM_ID,
} from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import type { RefinementRoom } from '$core/refinement/refinement.consumes';
import { liveCommand } from '$core/refinement/refinement-room';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { roomRefresh } from '$core/refinement/room-events';
import { ROOM_AGENT_SESSIONS, ROOM_SESSION_TREE } from '$core/refinement/room-sessions.operations';
import {
  asSessionNodes,
  asSessionTree,
  deskProjectId,
  messagesLabel,
  sessionRows,
  sessionsOfKey,
  shortId,
  type SessionRow,
} from '$core/refinement/session-tree';
import { loadState } from '$core/resources/load-state';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/**
 * The data marks of the tree's rows (`qitsField`s). Each row is a `SessionRow` that `sessionRows`
 * computes from the daemon's untyped body (`asSessionTree`), so each mark names the row's fields
 * it is computed from: the id is a session's `sessionId` or a sub-agent's `agentId`, `at` its
 * `firstRecordedAt` or `firstTimestamp`, `forked` its `forkedFromSessionId`, `command` its
 * `newestCommandId`, `label` a sub-agent's `description` or `agentType`.
 */
const marks = {
  id: { derived: ['id'] },
  forked: { derived: ['forked'] },
  live: { derived: ['command'] },
  label: { derived: ['label'] },
  at: { derived: ['at'] },
  count: { derived: ['messageCount'] },
} as const;

/**
 * A refinement room's session history (qits-3089, ported from qits-projects-frontend's Agents tab
 * session tree): every session the project's desk ran for this room, read from the desk's daemon
 * (`ROOM_SESSION_TREE`, qits-workspace-daemon's `listAgentSessions`, at the project of the room's
 * `deskBase`) and cut to the room's own lineages (`sessionsOfKey`, the room's entity id). Newest
 * lineage first; a fork nested under the session it forked from, a sub-agent under its session;
 * the live session (the one whose newest command is the room's running `commandId`) marked. A count not taken yet says so: the
 * daemon counts a session's messages when its run ends.
 *
 * A room whose agent qits-workspaces runs (its `agentId`, qits-4855) reads that agent's sessions
 * there instead (`ROOM_AGENT_SESSIONS`): all are the room's own, and none is a fork.
 *
 * No Resume or Fork: a room's session is the desk's to launch, and the desk resumes the room's last
 * session itself. The old room drew the two buttons for a session room only to answer that the desk
 * starts it, and neither qits-projects nor the desk has a door that resumes or forks a chosen
 * session of a room.
 *
 * The daemon announces nothing itself: the history is read again on the room's
 * `RefinementRoomChanged` `SESSION` (qits-3088), which a session starting, forking into a new one or
 * ending (when its messages are counted) sends.
 *
 * In the browser only, it reads.
 */
@Component({
  selector: 'app-room-session-tree',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EmptyText, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <section class="flex flex-col gap-2" aria-label="Sessions">
      <h3 class="m-0 text-sm font-semibold text-fg">Sessions</h3>
      @if (agentId() || projectId()) {
        <ui-spinner
          [state]="state()"
          label="Reading the room’s sessions"
          errorLabel="Could not read the desk’s sessions"
          class="min-h-12"
        >
          <ul class="m-0 flex list-none flex-col p-0" [qitsEntityList]="source()">
            @for (row of rows(); track row.kind + row.id) {
              <li
                class="session-row flex flex-wrap items-center gap-x-3 gap-y-1 border-l-4 px-3 py-1.5 text-sm"
                [class.border-accent]="row.lineage % 2 === 0"
                [class.border-line]="row.lineage % 2 === 1"
                [class.bg-accent-soft]="isLive(row)"
                [class.text-fg-muted]="row.kind === 'subagent'"
                [style.margin-left.rem]="row.depth * 1.25"
                [qitsEntity]="row"
                entityKey="id"
              >
                <code
                  class="font-mono text-xs"
                  [title]="row.id"
                  [fieldOf]="row"
                  [qitsField]="marks.id"
                  >{{ short(row.id) }}</code
                >
                @if (row.forked) {
                  <span
                    class="rounded bg-surface-subtle px-1.5 text-xs text-fg-soft uppercase"
                    [fieldOf]="row"
                    [qitsField]="marks.forked"
                    >fork</span
                  >
                }
                @if (row.kind === 'subagent') {
                  <span class="rounded bg-surface-subtle px-1.5 text-xs text-fg-soft uppercase"
                    >sub-agent</span
                  >
                }
                @if (isLive(row)) {
                  <span
                    class="rounded bg-surface-subtle px-1.5 text-xs text-accent uppercase"
                    [fieldOf]="row"
                    [qitsField]="marks.live"
                    >live</span
                  >
                }
                @if (row.label) {
                  <span class="text-xs text-fg-soft" [fieldOf]="row" [qitsField]="marks.label">{{
                    row.label
                  }}</span>
                }
                <span class="text-xs text-fg-muted" [fieldOf]="row" [qitsField]="marks.at">{{
                  when(row.at)
                }}</span>
                <span class="text-xs text-fg-muted" [fieldOf]="row" [qitsField]="marks.count">{{
                  messages(row.messageCount)
                }}</span>
              </li>
            } @empty {
              <li uiEmptyText class="text-sm text-fg-soft">
                The desk has recorded no session for this room.
              </li>
            }
          </ul>
        </ui-spinner>
      } @else {
        <p class="m-0 text-sm text-fg-soft">This room names no desk, so it has no sessions.</p>
      }
      <p class="m-0 text-xs text-fg-soft">
        The project’s desk starts and resumes this room’s session: Start above resumes the last one.
        A sub-agent shows once its run has ended.
      </p>
    </section>
  `,
})
export class RoomSessionTree {
  private readonly origins = inject(PlatformOrigins);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  protected readonly marks = marks;

  /** The room, as the page read it. */
  readonly room = input.required<RefinementRoom>();

  /** The desk's project, from the room's `deskBase`; null for a room that names no desk. */
  protected readonly projectId = computed(() => deskProjectId(this.room().deskBase));

  /** The room's agent at qits-workspaces while that service runs it. */
  protected readonly agentId = computed(() => this.room().agentId ?? null);

  /** That agent's sessions, in the browser only. */
  protected readonly agentSessions = qitsResource(
    ROOM_AGENT_SESSIONS,
    () => {
      const id = this.agentId();
      return this.browser && id ? { path: { id } } : undefined;
    },
    { refreshOn: roomRefresh(['SESSION'], () => this.room().id) },
  );

  /** The desk's lineage of every session, in the browser only; not read for a room run elsewhere. */
  protected readonly sessions = qitsResource(
    ROOM_SESSION_TREE,
    () => {
      const projectId = this.projectId();
      return this.browser && projectId && !this.agentId()
        ? { baseUrl: this.origins.api('projects'), path: { projectId } }
        : undefined;
    },
    { refreshOn: roomRefresh(['SESSION'], () => this.room().id) },
  );
  /** The read the rows come from. */
  protected readonly source = computed(() => (this.agentId() ? this.agentSessions : this.sessions));
  protected readonly state = computed((): LoadState => {
    // Idle: not asked for, since the room names no agent.
    if (this.agentSessions.status() === 'idle') return loadState(this.sessions);
    return loadState(this.agentSessions);
  });

  /** The room's own sessions, flattened. */
  protected readonly rows = computed(() => {
    if (this.agentId()) {
      const answer = this.agentSessions.hasValue() ? this.agentSessions.value() : undefined;
      return sessionRows(asSessionNodes(answer, this.live()));
    }
    const body = this.sessions.hasValue() ? this.sessions.value() : undefined;
    // The desk runs a room's session under its item's UUID: no other field finds it (qits-5081).
    const key = this.room().entityId;
    return key ? sessionRows(sessionsOfKey(asSessionTree(body), key)) : [];
  });

  /** The command the room's session runs as, while it runs. */
  private readonly live = computed(() => liveCommand(this.room()));

  /** Whether `row` is the session the room runs now: its newest command is the room's. */
  protected isLive(row: SessionRow): boolean {
    return row.kind === 'session' && !!row.command && row.command === this.live();
  }

  protected short(id: string): string {
    return shortId(id);
  }

  protected messages(count: number | undefined): string {
    return messagesLabel(count);
  }

  protected when(at: string | null | undefined): string {
    if (!at) return 'no recorded date';
    const parsed = new Date(at);
    return Number.isNaN(parsed.getTime())
      ? at
      : parsed.toISOString().slice(0, 16).replace('T', ' ');
  }
}
