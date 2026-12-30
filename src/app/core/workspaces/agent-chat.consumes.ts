import type { Consumed } from '@qits/angular';
import type { GetCommandLogResponses, RefinePromptResponses } from '../../api/workspace-daemon';
import type { GetAgentTranscriptResponses, ListAgentSessionsResponses } from '../../api/workspaces';

/**
 * What the operations in `agent-chat.operations.ts` read from qits-workspace-daemon's answers,
 * through qits-workspaces' agent proxy (epic qits-1667; the container proxy before it). Each
 * operation declares its list as its `consumes`, so a page cannot read any other field, and its
 * pact spec binds the same lists. To read another field, add it here.
 */

/**
 * `AGENT_TRANSCRIPT`: the agent's command's transcript (`getCommandLog`,
 * `channel=TRANSCRIPT`), the harness's own JSON lines, put in order by `sequence`;
 * `cursor` and `reset` say what a read adds to the ones before it (qits-5544, `HeldTranscript`). A
 * daemon from before them sends neither.
 */
export const GET_TRANSCRIPT = ['lines[].sequence', 'lines[].content', 'cursor', 'reset'] as const;

/** The transcript, cut to what the page reads. */
export type CommandTranscript = Consumed<GetCommandLogResponses[200], typeof GET_TRANSCRIPT>;

/** `PROMPT_REFINEMENT`: the rewrite (`refinePrompt`). */
export const REFINE_PROMPT = ['prompt'] as const;

/** The rewrite, cut to what the page reads. */
export type PromptRefinement = Consumed<RefinePromptResponses[200], typeof REFINE_PROMPT>;

/**
 * `AGENT_SESSIONS`: the archived harness sessions of an ended agent at qits-workspaces
 * (`listAgentSessions`, qits-6025), oldest first.
 */
export const LIST_AGENT_SESSIONS = [
  'sessions[].sessionId',
  'sessions[].startedAt',
  'sessions[].endedAt',
  'sessions[].messageCount',
  'sessions[].subagents[].agentId',
  'sessions[].subagents[].messageCount',
  'sessions[].subagents[].agentType',
  'sessions[].subagents[].description',
] as const;

/** The sessions of an ended agent, cut to what the Chat tab reads. */
export type AgentSessions = Consumed<ListAgentSessionsResponses[200], typeof LIST_AGENT_SESSIONS>;

/** One archived session of an ended agent. */
export type AgentSession = NonNullable<AgentSessions['sessions']>[number];

/**
 * `ARCHIVED_AGENT_TRANSCRIPT`: one chunk of an ended agent's archived session transcript at
 * qits-workspaces (`getAgentTranscript`, qits-6025).
 */
export const GET_ARCHIVED_AGENT_TRANSCRIPT = ['lines', 'older', 'size'] as const;

/** One archived transcript chunk, cut to what the Chat tab reads. */
export type ArchivedAgentTranscript = Consumed<
  GetAgentTranscriptResponses[200],
  typeof GET_ARCHIVED_AGENT_TRANSCRIPT
>;
