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
import { readSettled } from '$core/events/live-changes';
import { roomRefresh } from '$core/refinement/room-events';
import { followRoomChanges, ROOM_LIVE } from '$core/refinement/room-live';
import { ROOM_AGENT_SESSIONS } from '$core/refinement/room-sessions.operations';
import { messagesLabel, sessionRows, shortId } from '$core/refinement/session-tree';
import { loadState } from '$core/resources/load-state';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/**
 * The data marks of the tree's rows (`qitsField`s). Each row is a `SessionRow` that `sessionRows`
 * computes from the answer, so each mark names the row's fields it is computed from: the id is a
 * session's `sessionId` or a sub-agent's `agentId`, `at` a session's `startedAt`, `label` a
 * sub-agent's `description` or `agentType`, and `live` comes from the room.
 */
const marks = {
  id: { derived: ['id'] },
  live: { derived: ['live'] },
  label: { derived: ['label'] },
  at: { derived: ['at'] },
  count: { derived: ['messageCount'] },
} as const;

/**
 * A refinement room's session history (qits-3089, ported from qits-projects-frontend's Agents tab
 * session tree): every session of the room's agent, which qits-workspaces runs (`agentId`,
 * `ROOM_AGENT_SESSIONS`, qits-4855). Newest session first, a sub-agent under its session; the
 * newest is marked live while the room's session runs. A room without an agent has no
 * sessions, and says so.
 *
 * No Resume or Fork: a room's session is qits-projects' to launch, and it resumes the room's last
 * session itself.
 *
 * The history is read again on a change of the room's `SESSION` (`ROOM_LIVE`), which a
 * session starting or ending (when its messages are counted) sends.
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
      @if (agentId()) {
        <ui-spinner
          [state]="state()"
          label="Reading the room’s sessions"
          errorLabel="Could not read the room’s sessions"
          class="min-h-12"
        >
          <ul class="m-0 flex list-none flex-col p-0" [qitsEntityList]="sessions">
            @for (row of rows(); track row.kind + row.id) {
              <li
                class="session-row flex flex-wrap items-center gap-x-3 gap-y-1 border-l-4 px-3 py-1.5 text-sm"
                [class.border-accent]="row.lineage % 2 === 0"
                [class.border-line]="row.lineage % 2 === 1"
                [class.bg-accent-soft]="row.live"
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
                @if (row.kind === 'subagent') {
                  <span class="rounded bg-surface-subtle px-1.5 text-xs text-fg-soft uppercase"
                    >sub-agent</span
                  >
                }
                @if (row.live) {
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
                This room has no recorded session yet.
              </li>
            }
          </ul>
        </ui-spinner>
      } @else {
        <p class="m-0 text-sm text-fg-soft">This room has no agent, so it has no sessions.</p>
      }
      <p class="m-0 text-xs text-fg-soft">
        Start above resumes this room’s last session. A sub-agent shows once its run has ended.
      </p>
    </section>
  `,
})
export class RoomSessionTree {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  protected readonly marks = marks;

  /** The room, as the page read it. */
  readonly room = input.required<RefinementRoom>();

  /** The room's agent at qits-workspaces; null for a room without one. */
  protected readonly agentId = computed(() => this.room().agentId ?? null);

  /** The room's live stream, from the page. */
  private readonly live = inject(ROOM_LIVE);

  /** That agent's sessions, in the browser only. */
  protected readonly sessions = qitsResource(
    readSettled(ROOM_AGENT_SESSIONS, () => this.live()),
    () => {
      const id = this.agentId();
      return this.browser && id ? { path: { id } } : undefined;
    },
    { refreshOn: roomRefresh(['SESSION'], () => this.room().id, this.live) },
  );
  constructor() {
    followRoomChanges(this.live, this.sessions, ['SESSION'], () => this.room().id);
  }

  protected readonly state = computed((): LoadState => loadState(this.sessions));

  /** The sessions, flattened. */
  protected readonly rows = computed(() =>
    sessionRows(
      this.sessions.hasValue() ? this.sessions.value() : undefined,
      liveCommand(this.room()) !== null,
    ),
  );

  protected short(id: string): string {
    return shortId(id);
  }

  protected messages(count: number): string {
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
