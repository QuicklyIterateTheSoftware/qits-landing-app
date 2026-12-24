import type { Consumed } from '@qits/angular';
import type { ListAgentSessionsResponses } from '../../api/workspaces';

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
