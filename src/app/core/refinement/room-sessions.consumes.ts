import type { Consumed } from '@qits/angular';
import type { ListAgentSessionsResponses } from '../../api/workspaces';

/**
 * What the refinement room reads from the project desk's daemon, qits-workspace-daemon (qits-3089,
 * unified in qits-4214),
 * through qits-projects' container proxy. The operation declares the list as its `consumes`, and
 * its pact spec binds the same list (the paths its recording holds). The daemon's document leaves
 * the body untyped, so `session-tree.ts` reads it field by field (`asSessionTree`), and only these
 * fields. To read another field, add it here and there.
 *
 * `ROOM_SESSION_TREE`: the session lineage (`listAgentSessions`). A fork is a child of the session
 * it forked from, read with the same fields; `sessionKey` names the room the desk ran it for.
 */
export const LIST_AGENT_SESSIONS = [
  'sessions[].sessionId',
  'sessions[].firstRecordedAt',
  'sessions[].forkedFromSessionId',
  'sessions[].messageCount',
  'sessions[].newestCommandId',
  'sessions[].sessionKey',
  'sessions[].subagents[].agentId',
  'sessions[].subagents[].messageCount',
  'sessions[].subagents[].agentType',
  'sessions[].subagents[].description',
  'sessions[].subagents[].firstTimestamp',
  'sessions[].children[]',
] as const;

/**
 * `ROOM_AGENT_SESSIONS`: the sessions of a room's agent at qits-workspaces (`listAgentSessions`,
 * qits-4855), oldest first, each with its sub-agents. That service records no forks.
 */
export const LIST_ROOM_AGENT_SESSIONS = [
  'sessions[].sessionId',
  'sessions[].startedAt',
  'sessions[].messageCount',
  'sessions[].subagents[].agentId',
  'sessions[].subagents[].messageCount',
  'sessions[].subagents[].agentType',
  'sessions[].subagents[].description',
] as const;

/** The sessions, as their read answers them. */
export type RoomAgentSessions = Consumed<
  ListAgentSessionsResponses[200],
  typeof LIST_ROOM_AGENT_SESSIONS
>;
