/**
 * The refinement room's session history (qits-3089): the sessions of the room's agent at
 * qits-workspaces (`ROOM_AGENT_SESSIONS`), flattened into rows a template draws.
 */

import type { RoomAgentSessions } from './room-sessions.consumes';

/** One row of the history: a session, or one of its sub-agents. */
export interface SessionRow {
  readonly kind: 'session' | 'subagent';
  /** The session id, or the sub-agent's id. */
  readonly id: string;
  readonly depth: number;
  /** Which session the row belongs to, newest 0: its colour. */
  readonly lineage: number;
  readonly at?: string | null;
  readonly messageCount: number;
  /** Whether the room runs this session now. */
  readonly live: boolean;
  /** What the agent wrote about a sub-agent, shown as written. */
  readonly label?: string | null;
}

/**
 * The rows of `body`, which has the oldest session first: newest session first, each followed by
 * its sub-agents, one level deeper. qits-workspaces names no session as the running one: while the
 * room's session runs (`running`), it is the newest.
 */
export function sessionRows(
  body: RoomAgentSessions | undefined,
  running: boolean,
): readonly SessionRow[] {
  const sessions = [...(body?.sessions ?? [])].reverse();
  return sessions.flatMap((session, lineage): SessionRow[] => [
    {
      kind: 'session',
      id: session.sessionId,
      depth: 0,
      lineage,
      at: session.startedAt,
      messageCount: session.messageCount,
      live: running && lineage === 0,
    },
    ...session.subagents.map((sub): SessionRow => ({
      kind: 'subagent',
      id: sub.agentId,
      depth: 1,
      lineage,
      messageCount: sub.messageCount,
      live: false,
      label: sub.description ?? sub.agentType,
    })),
  ]);
}

/** A session's message count in words: "12 messages". */
export function messagesLabel(messageCount: number): string {
  return `${messageCount} message${messageCount === 1 ? '' : 's'}`;
}

/** A long id cut to its first eight characters. */
export function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}
