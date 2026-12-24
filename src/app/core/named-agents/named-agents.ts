import { isProject, type ProjectRef } from '$core/events/project-ref';
import { payloadField, payloadOf, type WithPayload } from '$core/events/refresh-on';
import { agentTerminalSocketUrl } from '$core/workspaces/terminal-socket';
import type { NamedAgentEntry } from './named-agents.consumes';

/** The UI builder's named agent (qits-2154): one per project, on surface `project.ui-builder`. */
export const UI_BUILDER_AGENT = 'ui-builder';

/** The front desk, as a named agent (qits-2154, qits-2495): its own row and keeper. */
export const DESK_AGENT = 'desk';

/**
 * qits-projects' event saying a named agent's computed state moved (qits-2157): its `projectId`,
 * `agentName`, `state`, `commandId` (null while no command runs), `sessionId` and `changedAt`. It is
 * announced for every named agent but the desk, and only when the state or the command changed:
 * no event says the desk's state moved.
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

/**
 * A named agent's terminal: the daemon command running it, through qits-projects' container proxy,
 * `WS /projects/container/{projectId}/terminal/commands/{commandId}` on qits-projects' origin
 * (`wss://projects.<domain>/…`; `ws:` when that origin is `http:`). Opening it attaches to the
 * running Claude TUI, and the daemon replays its scrollback; closing only detaches. The wire is
 * `TerminalSocket`'s, signed in with the bearer as a subprotocol (`WEB_SOCKET`), as the backup
 * remote's sign-in terminal (`remoteLoginSocketUrl`).
 */
export function namedAgentTerminalSocketUrl(
  origin: string,
  projectId: string,
  commandId: string,
): string {
  const base = origin.replace(/\/+$/, '').replace(/^http(s?):/, 'ws$1:');
  return `${base}/projects/container/${encodeURIComponent(projectId)}/terminal/commands/${encodeURIComponent(commandId)}`;
}

/**
 * The terminal of a named agent wherever it runs: at qits-workspaces as any agent's
 * (`agentTerminalSocketUrl`) when it names its agent there (qits-4855), else on the project's desk
 * (`namedAgentTerminalSocketUrl`).
 */
export function namedAgentSocketUrl(
  origins: { readonly projects: string; readonly workspaces: string },
  projectId: string,
  agent: { readonly commandId: string; readonly agentId: string | null },
): string {
  return agent.agentId
    ? agentTerminalSocketUrl(origins.workspaces, agent.agentId)
    : namedAgentTerminalSocketUrl(origins.projects, projectId, agent.commandId);
}

/**
 * Whether `event` is about the named agents of `project` (its payload's `projectId`, the project's id
 * or slug: `isProject`, qits-3083).
 */
export function aboutProjectAgents(event: WithPayload, project: ProjectRef | undefined): boolean {
  return isProject(payloadField(event, 'projectId'), project);
}

/** What a `NamedAgentStateChanged` says of one agent: its state and its command. */
export interface HeardAgentState {
  readonly state: NamedAgentState;
  readonly commandId: string | null;
}

/**
 * What `event` (a `NamedAgentStateChanged`) says of the agent `name` of `project` (by id or slug);
 * null when it is about another agent or project, or names no state this app knows.
 */
export function heardAgentState(
  event: WithPayload,
  project: ProjectRef | undefined,
  name: string,
): HeardAgentState | null {
  const payload = payloadOf(event);
  if (!payload || !isProject(payloadField(event, 'projectId'), project)) return null;
  if (payload['agentName'] !== name) return null;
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
