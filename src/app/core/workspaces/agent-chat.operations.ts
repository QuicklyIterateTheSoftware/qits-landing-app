import { qitsOperation } from '@qits/angular';
import { getCommandLog, refinePrompt } from '../../api/workspace-daemon';
import { getAgentTranscript, listAgentSessions } from '../../api/workspaces';
import {
  GET_ARCHIVED_AGENT_TRANSCRIPT,
  GET_TRANSCRIPT,
  LIST_AGENT_SESSIONS,
  REFINE_PROMPT,
} from './agent-chat.consumes';
import type { HeldTranscript } from './held-transcript';

/**
 * An agent's conversation on the daemon of the slot it is placed in, through qits-workspaces' agent
 * proxy (`/workspaces/agent/<agent id>/…`, epic qits-1667), declared as operations (qits-2145) the
 * Chat tab reads through `qitsResource` and its prompt composer writes through `qitsMutation`, in
 * place of the former `AgentChatStore` (qits-2146). Each is the daemon's generated call, addressed
 * at the agent's route on qits-workspaces' origin (`agentRoute`, in the params); the answer is the
 * daemon's. `agent-chat.operations.pact.spec.ts` binds each.
 */

/** The daemon's own read: with a `cursor` only what is new since that answer, else every line. */
const TRANSCRIPT_LOG = qitsOperation({
  provider: 'qits-workspace-daemon',
  operationId: 'getCommandLog',
  method: 'GET',
  call: getCommandLog,
  consumes: GET_TRANSCRIPT,
});

/** The params of a read of the transcript: the generated call's, and what the reader has already. */
export type TranscriptRead = Parameters<typeof TRANSCRIPT_LOG.fetch>[0] & {
  readonly held: HeldTranscript;
};

/**
 * Reads what is new since the holder's last answer and gives all lines there are now. The cursor is
 * the holder's when the call is made, not when the params were: `reload()` uses the same params. A
 * failed read changes nothing, so the next one sends the same cursor; only a refused cursor (400) is
 * dropped, and everything read at once.
 */
async function readTranscript({ held, ...read }: TranscriptRead) {
  const ask = held.ask();
  const answer = await TRANSCRIPT_LOG.fetch(
    ask.cursor === undefined ? read : { ...read, query: { ...read.query, cursor: ask.cursor } },
  );
  if (answer.data) return { ...answer, data: held.answer(ask, answer.data) };
  if (ask.cursor === undefined || answer.response?.status !== 400) return answer;
  held.forgetCursor();
  const again = held.ask();
  const all = await TRANSCRIPT_LOG.fetch(read);
  return all.data ? { ...all, data: held.answer(again, all.data) } : all;
}

/**
 * The agent's harness transcript (`GET …/log?channel=TRANSCRIPT`, which the service maps to the
 * daemon's `getCommandLog` of the agent's command, the last one of a stopped agent too). The params
 * carry a `HeldTranscript`, one for each agent and slot: the first read gets every line, each later
 * one only what is new, and the value is always all of them (qits-5544).
 */
export const AGENT_TRANSCRIPT = Object.freeze({ ...TRANSCRIPT_LOG, fetch: readTranscript });

/**
 * Rewrite rough notes into a task prompt (`POST …/prompt-refinements`, the daemon's
 * `refinePrompt`): one model call over the harness installed in the agent's container.
 */
export const PROMPT_REFINEMENT = qitsOperation({
  provider: 'qits-workspace-daemon',
  operationId: 'refinePrompt',
  method: 'POST',
  call: refinePrompt,
  consumes: REFINE_PROMPT,
});

/**
 * Archived harness sessions of an ended agent (`GET /workspaces/api/agents/{id}/sessions`,
 * qits-6025): oldest first, with start/end timestamps, message counts, and subagents.
 */
export const AGENT_SESSIONS = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'listAgentSessions',
  method: 'GET',
  call: listAgentSessions,
  consumes: LIST_AGENT_SESSIONS,
});

/**
 * One chunk of an ended agent's archived transcript
 * (`GET /workspaces/api/agents/{id}/sessions/{sessionId}/transcript`, qits-6025).
 */
export const ARCHIVED_AGENT_TRANSCRIPT = qitsOperation({
  provider: 'qits-workspaces-goservice',
  operationId: 'getAgentTranscript',
  method: 'GET',
  call: getAgentTranscript,
  consumes: GET_ARCHIVED_AGENT_TRANSCRIPT,
});
