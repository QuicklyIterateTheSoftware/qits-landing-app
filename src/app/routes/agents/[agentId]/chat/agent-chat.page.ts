import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  linkedSignal,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsField,
  qitsResource,
  sourceMark,
} from '@qits/angular';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { loadState } from '$core/resources/load-state';
import { adhocAsleep, adhocStanding, restoreCommand } from '$core/workspaces/adhoc';
import type { AgentSession } from '$core/workspaces/agent-chat.consumes';
import {
  AGENT_SESSIONS,
  AGENT_TRANSCRIPT,
  ARCHIVED_AGENT_TRANSCRIPT,
} from '$core/workspaces/agent-chat.operations';
import type { AgentDelivery } from '$core/workspaces/agent-prompt.consumes';
import { agentRoute } from '$core/workspaces/agent-proxy';
import { relativeSince } from '$core/workspaces/agent-labels';
import { HeldTranscript } from '$core/workspaces/held-transcript';
import { OPEN_AGENT } from '$core/workspaces/open-agent';
import {
  concerns,
  HARNESS_EVENTS,
  WORKSPACE_REFRESH_DEBOUNCE_MS,
} from '$core/workspaces/workspace-events';
import { buildConversation, EMPTY_CONVERSATION } from '$core/workspaces/chat-model';
import { formatRange } from '$core/workspaces/file-range';
import type { CodeReference } from '$core/workspaces/picked-context';
import { WorkspaceHints } from '$core/workspaces/workspace-hints';
import { Conversation } from '$patterns/workspaces/conversation/conversation';
import { deliveryNote, PromptComposer } from '$patterns/workspaces/prompt-composer/prompt-composer';

/** How often a running agent's transcript is read again. */
export const TRANSCRIPT_POLL_MS = 3000;

/** Maximum number of JSONL lines fetched per archived transcript chunk. */
export const ARCHIVED_TRANSCRIPT_LIMIT = 500;

/**
 * An agent's Chat tab, at `/agents/<agent id>/chat` (epic qits-1230; by the agent's
 * id since epic qits-1681): for an ACTIVE agent, the live conversation with the agent as it grows
 * and a prompt box; for an ended (`REMOVED` or `OBSOLETE`) agent (qits-6025), its archived harness
 * session transcripts read directly from qits-workspaces (`listAgentSessions` and
 * `getAgentTranscript`), with a session selector when multiple sessions exist and "Load older
 * messages" chunking via `before: older`, with no composer, no polling and no hint stream.
 *
 * Staleness (qits-1270): `HARNESS_EVENTS` naming the agent (`agentId`) or its slot (`workspaceId`)
 * → the live transcript once more (its resource's `refreshOn`), and the agent, whose run state
 * starts and stops the poll (the layout's `refreshOn`, `WORKSPACE_EVENTS`). Two exceptions to the
 * one-stream rule stay (qits-1270, lint-allowed by name): the slot's hint channel
 * (`WorkspaceHints`, `/workspaces/api/…`: `prompt-draft` for the composer has no event) and the
 * {@link TRANSCRIPT_POLL_MS} poll while an ACTIVE agent runs.
 *
 * In the browser only: the server renders the tab without reading.
 */
@Component({
  selector: 'app-agent-chat-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Conversation, PromptComposer, QitsEntity, QitsEntityList, QitsField],
  providers: [WorkspaceHints],
  host: { class: 'block' },
  template: `
    <section class="flex flex-col gap-4 text-sm" aria-label="Chat">
      @if (agent(); as agent) {
        @if (ended()) {
          <p class="m-0 text-fg-soft">
            This agent has ended. Below is its archived transcript, read-only.
          </p>
          @switch (sessionsState()) {
            @case ('loading') {
              <p class="m-0 text-fg-soft">Reading archived sessions…</p>
            }
            @case ('error') {
              <p class="m-0 flex items-center gap-3 text-danger">
                Could not read archived sessions.
                <button
                  type="button"
                  class="cursor-pointer border-0 bg-transparent p-0 text-sm text-accent underline"
                  (click)="sessions.reload()"
                >
                  Try again
                </button>
              </p>
            }
            @default {
              @if (archivedSessions().length === 0) {
                <p class="m-0 text-fg-soft">No archived transcript for this agent.</p>
              } @else {
                @if (archivedSessions().length > 1) {
                  <div class="flex flex-wrap items-center gap-2">
                    <label for="archived-session-select" class="text-fg-soft">Session</label>
                    <select
                      id="archived-session-select"
                      aria-label="Session"
                      class="rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-fg"
                      [qitsEntityList]="sessions"
                      [value]="selectedSessionId() ?? ''"
                      (change)="onSessionChange($event)"
                    >
                      @for (session of archivedSessions(); track session.sessionId ?? $index) {
                        <option
                          [value]="session.sessionId ?? ''"
                          [selected]="session.sessionId === selectedSessionId()"
                          [qitsEntity]="session"
                          entityKey="sessionId"
                          [fieldOf]="session"
                          [qitsField]="{ derived: ['startedAt', 'endedAt', 'messageCount'] }"
                        >
                          {{ sessionLabel(session, $index) }}
                        </option>
                      }
                    </select>
                  </div>
                }
                @switch (archivedTranscriptState()) {
                  @case ('loading') {
                    <p class="m-0 text-fg-soft">Reading the archived transcript…</p>
                  }
                  @case ('error') {
                    <p class="m-0 flex items-center gap-3 text-danger">
                      Could not read the archived transcript.
                      <button
                        type="button"
                        class="cursor-pointer border-0 bg-transparent p-0 text-sm text-accent underline"
                        (click)="archivedTranscript.reload()"
                      >
                        Try again
                      </button>
                    </p>
                  }
                  @default {
                    <section
                      class="flex flex-col gap-3 rounded-md border border-line bg-surface p-3"
                      aria-label="The transcript"
                      [qitsEntityList]="archivedTranscript"
                    >
                      <div [class.hidden]="!olderCursor()">
                        <button
                          type="button"
                          class="rounded-md border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-fg hover:bg-surface-muted disabled:opacity-50"
                          [disabled]="loadingOlder()"
                          (click)="loadOlder()"
                        >
                          Load older messages
                        </button>
                      </div>
                      @if (archivedConversation().items.length === 0) {
                        <p class="m-0 text-fg-soft">No archived transcript for this agent.</p>
                      } @else {
                        <app-conversation
                          [items]="archivedConversation().items"
                          [marks]="archivedTranscriptMarks"
                        />
                      }
                    </section>
                  }
                }
              }
            }
          }
        } @else {
          <p class="m-0 text-fg-soft">{{ explanation() }}</p>
          @if (rowId()) {
            @switch (transcriptState()) {
              @case ('loading') {
                <p class="m-0 text-fg-soft">Reading the agent’s transcript…</p>
              }
              @case ('error') {
                @if (asleep()) {
                  <p class="m-0 text-fg-soft">
                    Its transcript is on your machine and shows here while its workspace runs.
                  </p>
                } @else {
                  <p class="m-0 flex items-center gap-3 text-danger">
                    Could not read the agent’s transcript.
                    <button
                      type="button"
                      class="cursor-pointer border-0 bg-transparent p-0 text-sm text-accent underline"
                      (click)="reload()"
                    >
                      Try again
                    </button>
                  </p>
                }
              }
              @default {
                <section
                  class="rounded-md border border-line bg-surface p-3"
                  aria-label="The transcript"
                  aria-live="polite"
                  [qitsEntityList]="log"
                >
                  @if (transcript().items.length === 0) {
                    <p class="m-0 text-fg-soft">The transcript has nothing in it yet.</p>
                  } @else {
                    <app-conversation [items]="transcript().items" [marks]="transcriptMarks" />
                  }
                </section>
              }
            }
          }
          @if (lastSent(); as note) {
            <p class="m-0 text-success" role="status">{{ note }}</p>
          }
          <app-prompt-composer
            [agentId]="agent.agentId ?? ''"
            [workspaceRowId]="asleep() ? 0 : rowId()"
            [preamble]="preamble()"
            (sent)="onSent($event)"
            [referenceOutcomes]="[opening.files]"
            (openReference)="openReference($event)"
          />
        }
      }
    </section>
  `,
})
export class AgentChatPage {
  private readonly open = inject(OPEN_AGENT);
  private readonly origins = inject(PlatformOrigins);
  private readonly hints = inject(WorkspaceHints);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** A picked reference's ↗ opens its lines in the Files tab (epic qits-2000). */
  protected readonly opening = outcomes('open-picked-reference', {
    files: exit('agents/:agentId/files'),
  });

  /** The agent's id, the agent layout's `:agentId`. */
  private readonly agentId = this.open.agentId;

  /** The agent, as the layout read it (`OPEN_AGENT`). */
  protected readonly agent = this.open.agent;

  /** Whether the agent has ended (`REMOVED` or `OBSOLETE`) and should show archived transcripts. */
  protected readonly ended = computed(() => {
    const state = this.agent()?.state;
    return state !== undefined && state !== 'ACTIVE';
  });

  protected readonly rowId = computed(() => this.agent()?.workspaceRowId ?? 0);

  /** An ad-hoc agent whose terminal is not open: nothing reaches it until its leader opens it. */
  protected readonly asleep = computed(() => adhocAsleep(this.agent()));

  private readonly running = computed(
    () => !this.ended() && this.agent()?.runState === 'RUNNING' && !this.asleep(),
  );

  /** What the work is about, for the prompt rewrite: the item's id and title. */
  protected readonly preamble = computed(() => {
    const agent = this.agent();
    return [agent?.entityId, agent?.entityTitle].filter(Boolean).join(': ') || null;
  });

  protected readonly explanation = computed(() => {
    if (!this.rowId()) {
      return 'This agent has no workspace yet. A message sent here is its first turn, once it starts.';
    }
    const restore = restoreCommand(this.agent());
    switch (adhocStanding(this.agent())) {
      case 'waiting':
        return `This agent waits for its terminal. A message sent here waits until you run ${restore}.`;
      case 'stopped':
        return `This agent is stopped. A message sent here waits until you start it again with ${restore}.`;
    }
    switch (this.agent()?.runState) {
      case 'RUNNING':
        return 'This agent is running; its live screen is on the Terminal tab. Below is its transcript, read-only. A message sent here is typed into it.';
      case 'STOPPED':
        return 'This agent was stopped. Below is its transcript. A message sent here starts it again to hear it.';
      default:
        return 'This agent is not running right now. Below is its transcript. A message sent here resumes it to hear it.';
    }
  });

  /**
   * The ACTIVE agent's live transcript, once it has a slot, in the browser only; skipped for ended
   * agents (qits-6025).
   */
  protected readonly log = qitsResource(
    AGENT_TRANSCRIPT,
    () => {
      const agentId = this.agentId();
      if (!this.browser || !agentId || !this.rowId() || this.ended()) return undefined;
      return {
        ...agentRoute(this.origins.api('workspaces'), agentId, 'log'),
        query: { channel: 'TRANSCRIPT' as const },
        held: new HeldTranscript(),
      };
    },
    {
      refreshOn: {
        names: HARNESS_EVENTS,
        when: (event) =>
          !this.ended() &&
          concerns(event, {
            agentId: this.agentId() || undefined,
            workspaceId: this.rowId() ? String(this.rowId()) : undefined,
          }),
        debounceMs: WORKSPACE_REFRESH_DEBOUNCE_MS,
      },
    },
  );

  /** Archived harness sessions of an ended agent, oldest first (qits-6025). */
  protected readonly sessions = qitsResource(AGENT_SESSIONS, () => {
    const id = this.agentId();
    return this.browser && id && this.ended() ? { path: { id } } : undefined;
  });

  protected readonly archivedSessions = computed((): readonly AgentSession[] =>
    this.sessions.hasValue() ? (this.sessions.value()?.sessions ?? []) : [],
  );

  protected readonly sessionsState = computed(() => loadState(this.sessions));

  /** Selected archived session id, defaulting to the newest (last) session. */
  protected readonly selectedSessionId = linkedSignal<readonly AgentSession[], string | null>({
    source: () => this.archivedSessions(),
    computation: (list, previous) => {
      if (list.length === 0) return null;
      const prev = previous?.value;
      if (prev && list.some((s) => s.sessionId === prev)) return prev;
      return list[list.length - 1]?.sessionId ?? null;
    },
  });

  /** Cursor for loading older archived messages (`before` query parameter); reset on session change. */
  private readonly beforeCursor = linkedSignal<string | null, string | undefined>({
    source: () => this.selectedSessionId(),
    computation: () => undefined,
  });

  /** Current chunk of the selected archived session's transcript (qits-6025). */
  protected readonly archivedTranscript = qitsResource(ARCHIVED_AGENT_TRANSCRIPT, () => {
    const id = this.agentId();
    const sessionId = this.selectedSessionId();
    if (!this.browser || !id || !this.ended() || !sessionId) return undefined;
    const before = this.beforeCursor();
    return {
      path: { id, sessionId },
      query: {
        limit: ARCHIVED_TRANSCRIPT_LIMIT,
        ...(before ? { before } : {}),
      },
    };
  });

  /** Accumulated JSONL lines for the selected archived session (older chunks prepended). */
  private readonly archivedLines = signal<readonly string[]>([]);

  /** Cursor returned by the oldest loaded chunk; non-null when more older lines exist. */
  protected readonly olderCursor = signal<string | null>(null);

  protected readonly loadingOlder = computed(
    () => this.beforeCursor() !== undefined && this.archivedTranscript.isLoading(),
  );

  protected readonly archivedTranscriptState = computed(() => {
    if (this.archivedLines().length > 0 && this.archivedTranscript.isLoading()) return 'loaded';
    return loadState(this.archivedTranscript);
  });

  protected readonly archivedConversation = computed(() => {
    const lines = this.archivedLines();
    return lines.length === 0 ? EMPTY_CONVERSATION : buildConversation(lines);
  });

  /**
   * What the conversation shows is made of the transcript's lines (`buildConversation`), marked
   * derived from them (qits-2146); the section names the read.
   */
  protected readonly transcriptMarks = {
    source: sourceMark(AGENT_TRANSCRIPT),
    item: null,
    derived: 'lines',
  } as const;

  protected readonly archivedTranscriptMarks = {
    source: sourceMark(ARCHIVED_AGENT_TRANSCRIPT),
    item: null,
    derived: 'lines',
  } as const;

  /** The transcript's read: a read again that fails keeps the lines on screen. */
  protected readonly transcriptState = computed(() => loadState(this.log));

  /** The conversation of the lines, in order. A read that brings nothing new gives the same value. */
  protected readonly transcript = computed(() => {
    const lines = this.log.hasValue()
      ? (this.log.value()?.lines ?? []).map((line) => line.content)
      : [];
    return lines.length === 0 ? EMPTY_CONVERSATION : buildConversation(lines);
  });

  /** What the last prompt the composer sent became, in words. */
  protected readonly lastSent = signal<string | null>(null);

  private poll: ReturnType<typeof setInterval> | null = null;

  constructor() {
    if (!this.browser) return;
    effect(() => {
      const rowId = this.ended() ? 0 : this.rowId();
      untracked(() => this.hints.watch(rowId));
    });
    // Keyed by agent, slot and whether it runs: a stop reads the last lines once more. A new agent
    // or slot is read by the resource itself, its params having changed.
    let followed = '';
    effect(() => {
      const agentId = this.agentId();
      const rowId = this.rowId();
      const running = this.running();
      const ended = this.ended();
      untracked(() => {
        if (ended) {
          this.stopPoll();
          followed = '';
          return;
        }
        const key = `${agentId}/${rowId}`;
        this.followTranscript(agentId, rowId, running, key === followed);
        followed = key;
      });
    });

    // Clear accumulated archived lines when switching agent or session.
    effect(() => {
      this.agentId();
      this.selectedSessionId();
      untracked(() => {
        this.archivedLines.set([]);
        this.olderCursor.set(null);
      });
    });

    // Merge each archived transcript chunk (initial or prepended older chunk).
    effect(() => {
      if (!this.archivedTranscript.hasValue()) return;
      const chunk = this.archivedTranscript.value();
      const lines = chunk?.lines ?? [];
      const older = chunk?.older ?? null;
      const isOlder = untracked(() => this.beforeCursor() !== undefined);
      untracked(() => {
        if (isOlder) {
          this.archivedLines.update((prev) => [...lines, ...prev]);
        } else {
          this.archivedLines.set(lines);
        }
        this.olderCursor.set(older);
      });
    });

    inject(DestroyRef).onDestroy(() => this.stopPoll());
  }

  /** Reads the live transcript again. */
  protected reload(): void {
    if (!this.ended() && this.agentId() && this.rowId()) this.log.reload();
  }

  protected onSessionChange(event: Event): void {
    const id = (event.target as HTMLSelectElement).value;
    this.selectedSessionId.set(id || null);
  }

  protected loadOlder(): void {
    const cursor = this.olderCursor();
    if (cursor) this.beforeCursor.set(cursor);
  }

  protected sessionLabel(session: AgentSession, index: number): string {
    const parts = [`Session ${index + 1}`];
    if (session.startedAt) parts.push(relativeSince(session.startedAt));
    if (session.endedAt && session.endedAt !== session.startedAt) {
      parts.push(`ended ${relativeSince(session.endedAt)}`);
    }
    if (session.messageCount != null) {
      parts.push(session.messageCount === 1 ? '1 message' : `${session.messageCount} messages`);
    }
    return parts.join(' · ');
  }

  protected onSent(delivery: AgentDelivery): void {
    this.lastSent.set(
      this.asleep() ? 'Sent. The agent hears it once you start it.' : deliveryNote(delivery),
    );
    // The agent (its run state) and its transcript.
    this.open.reload();
    this.reload();
  }

  /** A picked reference's ↗: its lines, open in the Files tab. */
  protected openReference(reference: CodeReference): void {
    void this.opening.files.go(
      { agentId: this.agentId() },
      { queryParams: { path: reference.path, lines: formatRange(reference) } },
    );
  }

  private followTranscript(agentId: string, rowId: number, running: boolean, same: boolean): void {
    this.stopPoll();
    if (!agentId || !rowId) return;
    if (same) this.log.reload();
    if (running) this.poll = setInterval(() => this.log.reload(), TRANSCRIPT_POLL_MS);
  }

  private stopPoll(): void {
    if (this.poll !== null) {
      clearInterval(this.poll);
      this.poll = null;
    }
  }
}
