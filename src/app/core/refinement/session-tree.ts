/**
 * The refinement room's session history (qits-3089, ported from qits-projects-frontend's Agents tab
 * session tree): the desk daemon's session lineage (`ROOM_SESSION_TREE`), cut to the room's own
 * sessions and flattened into rows a template draws without recursing.
 */

import type { RoomAgentSessions } from './room-sessions.consumes';

/** One side-chain a session's sub-agent calls spawned, as the daemon reports it. */
export interface SessionSubagent {
  readonly agentId: string;
  readonly messageCount?: number;
  readonly agentType?: string | null;
  readonly description?: string | null;
  readonly firstTimestamp?: string;
}

/**
 * One session of the lineage. A tree: `children` are the sessions forked from it. An absent
 * `messageCount` is "not counted yet" (the count is filled in when the run ends), never zero.
 * `sessionKey` is the key the desk ran it under: a room's entity id, or `front-desk`.
 */
export interface SessionNode {
  readonly sessionId: string;
  readonly firstRecordedAt?: string | null;
  readonly forkedFromSessionId?: string;
  readonly messageCount?: number;
  /** The newest command that drove it: the room's `commandId` while it runs this session. */
  readonly newestCommandId?: string;
  readonly sessionKey?: string;
  readonly subagents: readonly SessionSubagent[];
  readonly children: readonly SessionNode[];
}

/**
 * The project id in a room's `deskBase` (`/projects/container/<project id>/`), which addresses the
 * desk daemon's own doors on qits-projects' container proxy; null for any other shape.
 */
export function deskProjectId(deskBase: string | null | undefined): string | null {
  const match = /^\/?projects\/container\/([^/]+)\/?$/.exec(deskBase ?? '');
  return match ? decodeURIComponent(match[1]) : null;
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;
const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/**
 * The daemon's `{sessions: […]}` answer as typed nodes. The daemon's document leaves the body
 * untyped, so it is read here field by field: a node without a `sessionId` is dropped, a missing
 * list is empty, and an optional field that is not what it should be is absent.
 */
export function asSessionTree(body: unknown): readonly SessionNode[] {
  return list(record(body)?.['sessions']).flatMap((node) => asNode(node));
}

/**
 * The sessions of a room's agent at qits-workspaces, oldest first there, as the same nodes. That
 * service names no command: `command`, the one the room runs now, is its newest session's.
 */
export function asSessionNodes(
  body: RoomAgentSessions | undefined,
  command: string | null,
): readonly SessionNode[] {
  const sessions = (body?.sessions ?? []).filter((session) => !!session.sessionId);
  return sessions.map((session, index) => ({
    sessionId: session.sessionId!,
    firstRecordedAt: session.startedAt,
    messageCount: session.messageCount,
    newestCommandId: command && index === sessions.length - 1 ? command : undefined,
    subagents: (session.subagents ?? []).flatMap((sub) =>
      sub.agentId ? [{ ...sub, agentId: sub.agentId }] : [],
    ),
    children: [],
  }));
}

function asNode(value: unknown): SessionNode[] {
  const node = record(value);
  const sessionId = text(node?.['sessionId']);
  if (!node || !sessionId) return [];
  return [
    {
      sessionId,
      firstRecordedAt: text(node['firstRecordedAt']),
      forkedFromSessionId: text(node['forkedFromSessionId']),
      messageCount: count(node['messageCount']),
      newestCommandId: text(node['newestCommandId']),
      sessionKey: text(node['sessionKey']),
      subagents: list(node['subagents']).flatMap((entry) => {
        const sub = record(entry);
        const agentId = text(sub?.['agentId']);
        return sub && agentId
          ? [
              {
                agentId,
                messageCount: count(sub['messageCount']),
                agentType: text(sub['agentType']),
                description: text(sub['description']),
                firstTimestamp: text(sub['firstTimestamp']),
              },
            ]
          : [];
      }),
      children: list(node['children']).flatMap((child) => asNode(child)),
    },
  ];
}

/**
 * The lineage of one room: every root whose own node, or any node beneath it, the desk stamped with
 * `sessionKey` (the room's entity id). A root is kept whole: a fork of the room's session is still
 * the room's history.
 */
export function sessionsOfKey(
  sessions: readonly SessionNode[],
  sessionKey: string,
): readonly SessionNode[] {
  const keyed = (node: SessionNode): boolean =>
    node.sessionKey === sessionKey || node.children.some(keyed);
  return sessions.filter(keyed);
}

/** One row of the flattened tree: a session, or one of its sub-agents. */
export interface SessionRow {
  readonly kind: 'session' | 'subagent';
  /** The session id, or the sub-agent's id. */
  readonly id: string;
  readonly depth: number;
  /** Which root the row descends from, newest root 0: the lineage's colour. */
  readonly lineage: number;
  readonly at?: string | null;
  readonly messageCount?: number;
  readonly forked: boolean;
  /** The newest command that drove the session (none for a sub-agent). */
  readonly command?: string;
  /** What the agent wrote about a sub-agent, shown as written. */
  readonly label?: string | null;
}

/**
 * The rows: newest root first, each followed by its sub-agents and then its forks (in the order the
 * daemon reports them, the order they were made), one level deeper each.
 */
export function sessionRows(nodes: readonly SessionNode[]): readonly SessionRow[] {
  const when = (node: SessionNode) => {
    const at = node.firstRecordedAt ? Date.parse(node.firstRecordedAt) : NaN;
    return Number.isFinite(at) ? at : 0;
  };
  const rows: SessionRow[] = [];
  const walk = (node: SessionNode, depth: number, lineage: number) => {
    rows.push({
      kind: 'session',
      id: node.sessionId,
      depth,
      lineage,
      at: node.firstRecordedAt,
      messageCount: node.messageCount,
      forked: node.forkedFromSessionId !== undefined,
      command: node.newestCommandId,
    });
    for (const sub of node.subagents) {
      rows.push({
        kind: 'subagent',
        id: sub.agentId,
        depth: depth + 1,
        lineage,
        at: sub.firstTimestamp,
        messageCount: sub.messageCount,
        forked: false,
        label: sub.description ?? sub.agentType,
      });
    }
    for (const child of node.children) walk(child, depth + 1, lineage);
  };
  [...nodes].sort((a, b) => when(b) - when(a)).forEach((root, index) => walk(root, 0, index));
  return rows;
}

/** A session's message count in words: "12 messages", or that it is counted when the run ends. */
export function messagesLabel(messageCount: number | undefined): string {
  if (messageCount === undefined) return 'messages counted when the run ends';
  return `${messageCount} message${messageCount === 1 ? '' : 's'}`;
}

/** A long id cut to its first eight characters. */
export function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}
