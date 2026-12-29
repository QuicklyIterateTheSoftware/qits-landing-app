import { payloadField, payloadOf, type WithPayload } from '$core/events/refresh-on';
import type { ChipTone } from '$ui/components/chip/chip';
import type { NamedAgentEntry } from './named-agents.consumes';

/** The UI builder's named agent (qits-2154), surface `project.ui-builder`: one for all projects. */
export const UI_BUILDER_AGENT = 'ui-builder';

/** The front desk, as a named agent (qits-2154, qits-2495): one for all projects (qits-5404). */
export const DESK_AGENT = 'desk';

/**
 * qits-projects' event saying a named agent's computed state moved (qits-2157): its
 * `agentName`, `state`, `commandId` (null while no command runs), `sessionId` and `changedAt`. Its
 * `projectId` is always `qits`, whose agents the named agents are, whichever project is open
 * (qits-5404): it says nothing of whom the event concerns. It is announced for every named agent but
 * the desk, and only when the state or the command changed: no event says the desk's state moved.
 */
export const NAMED_AGENT_STATE_CHANGED = 'NamedAgentStateChanged';

/** A named agent's state, as qits-projects computes it on read (`NamedAgentHost.list`). */
export type NamedAgentState = NamedAgentEntry['state'];

const STATES: ReadonlySet<string> = new Set(['STOPPED', 'STARTING', 'IDLE', 'BUSY', 'FAILED']);

/** A state in words, as the dialog's chip says it: BUSY is a turn running, so "Working". */
export const NAMED_AGENT_STATE_LABELS: Readonly<Record<NamedAgentState, string>> = {
  STOPPED: 'Stopped',
  STARTING: 'Starting',
  IDLE: 'Idle',
  BUSY: 'Working',
  FAILED: 'Failed',
};

/** The state chip's tone per state. */
export const NAMED_AGENT_STATE_TONES: Readonly<Record<NamedAgentState, ChipTone>> = {
  STOPPED: 'neutral',
  STARTING: 'waiting',
  IDLE: 'ok',
  BUSY: 'waiting',
  FAILED: 'failed',
};

/** Whether `event` (a `NamedAgentStateChanged`) is about the agent `name`. */
export function aboutNamedAgent(event: WithPayload, name: string): boolean {
  return !!name && payloadField(event, 'agentName') === name;
}

/** What a `NamedAgentStateChanged` says of one agent: its state and its command. */
export interface HeardAgentState {
  readonly state: NamedAgentState;
  readonly commandId: string | null;
}

/**
 * What `event` (a `NamedAgentStateChanged`) says of the agent `name`; null when it is about
 * another agent, or names no state this app knows.
 */
export function heardAgentState(event: WithPayload, name: string): HeardAgentState | null {
  const payload = payloadOf(event);
  if (!payload || !aboutNamedAgent(event, name)) return null;
  const state = payload['state'];
  if (typeof state !== 'string' || !STATES.has(state)) return null;
  const commandId = payload['commandId'];
  return {
    state: state as NamedAgentState,
    commandId: typeof commandId === 'string' && commandId ? commandId : null,
  };
}

/**
 * A refused or failed start, in one line: its status and the service's `reason`; status 0 is no
 * answer at all.
 */
export function startRefusalLine(status: number, reason: string | undefined): string {
  if (status === 0) return 'Could not start the agent: the service is unreachable.';
  const why = reason?.trim() || 'the service refused it';
  return `Could not start the agent (${status}): ${/[.!?]$/.test(why) ? why : `${why}.`}`;
}

/**
 * Every C0 and C1 control character but line feed and tab, and DEL: what a terminal reads as a
 * key or an escape sequence rather than as text.
 */
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/**
 * `text` as a bracketed paste for an agent's terminal (qits-2499): wrapped in `ESC[200~` and
 * `ESC[201~`, so the TUI takes it as typed text and sends nothing. Every control character but
 * line feed and tab is dropped first: parts of the text come from the URL, and an `ESC[201~`
 * (or a lone `\r`) inside it would end the paste early and type keys into an agent that holds
 * platform rights.
 */
export function bracketedPaste(text: string): string {
  return `\x1b[200~${text.replace(CONTROL, '')}\x1b[201~`;
}
