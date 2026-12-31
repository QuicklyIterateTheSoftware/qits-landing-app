import { QitsApiError } from '@qits/angular';

/** Who may read the nodes, and who may change what (nodes-control's roles, qits-5015). */
export const READ_FORBIDDEN =
  'Reading the nodes needs qits:admin, qits:admin-agent, qits:desk-admin, qits:desk or qits:agent.';
export const EDIT_FORBIDDEN =
  'Only an administrator may do this: it needs qits:admin, qits:admin-agent or qits:desk-admin.';
export const DIRECT_FORBIDDEN =
  'Changing connections needs qits:admin, qits:admin-agent, qits:desk-admin, qits:desk or qits:agent.';
export const TERMINAL_FORBIDDEN =
  'Opening a terminal needs qits:admin, qits:admin-agent or qits:desk-admin.';

/**
 * Why nodes-control refused a write, for a person: the role for a 403 (`forbidden`), the page's
 * words for the codes it can say better, else the service's own message.
 */
export function nodesRefusal(error: unknown, forbidden: string = EDIT_FORBIDDEN): string {
  if (!(error instanceof QitsApiError) || !error.status) {
    return 'The control service of the nodes could not be reached.';
  }
  if (error.status === 403) return forbidden;
  const { code, message } = (error.error ?? {}) as { code?: string; message?: string };
  switch (code) {
    case 'admin-only':
      return 'An administrator defined this connection to an address the node did not report, so only an administrator may change it.';
    case 'no-direct-connection':
      return 'The two nodes have no direct connection any more.';
    case 'suggestion-not-open':
      return 'Somebody has decided on this suggestion already.';
    case 'unknown-suggestion':
      return 'This suggestion is gone.';
    case 'unknown-node':
      return 'There is no such node any more.';
    case 'unknown-schedule':
      return 'This recurring window is gone already.';
    case 'other-occurrence':
      return 'Nothing was ended: the time you saw is over, and the next one of this window has started. End that one if you want to.';
    case 'not-holding':
      return 'This recurring window does not hold any more.';
    case 'unknown-container':
      return 'This container is gone: nobody requested it, or it was given up and is gone.';
    case 'unknown-orphan':
      return 'This orphan is gone already.';
    case 'unknown-service':
      return message
        ? capitalized(message)
        : 'This service is gone: nobody requested it, or it was removed or handed back and is gone.';
    case 'ended':
      return message
        ? capitalized(message)
        : 'This container was given up; its consumer has to request a new one.';
    case 'no-answer':
      return message ? capitalized(message) : 'The node has not answered in time: try again.';
    case 'no-space':
      // nodes-control's own words: "no space available: … the most that a fitting node has free is …".
      return message ? capitalized(message) : 'No space available: no node has the memory now.';
    case 'no-mirror':
      return message
        ? capitalized(message)
        : 'The agent of this node says nothing of its mirror: it is from before nodes-18, or the node has no Docker.';
    case 'not-managed':
      return message
        ? capitalized(message)
        : 'The runner of qits-system has the mirror of this node, so only it can reset it.';
    case 'agent-too-old':
      return message
        ? capitalized(message)
        : 'The agent of this node has no terminal ability: update it first.';
    case 'container-not-running':
      return message ? capitalized(message) : 'The container is not running.';
    case 'terminal-limit-reached':
      return message
        ? capitalized(message)
        : 'This node already has as many open terminals as it allows.';
    case 'node-away':
      return message
        ? capitalized(message)
        : 'The node cannot be reached right now: its agent or Docker does not answer.';
    case 'terminal-unavailable':
      return message
        ? capitalized(message)
        : 'The terminal could not be started right now; try again.';
    case 'backup-host-conflict':
      return message
        ? capitalized(message)
        : 'Another node is already the backup store host: disable it first.';
    case 'port-443-in-use':
      return message ? capitalized(message) : 'Port 443 is already in use on this node.';
    case 'no-docker':
      return message ? capitalized(message) : 'This node has no Docker that answers.';
    case 'public-endpoint-unsupported':
      return message
        ? capitalized(message)
        : 'This operation does not apply to a public-endpoint node.';
  }
  return message || `The control service of the nodes refused it (${error.status}).`;
}

/** `text` with its first letter upper case. */
const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Whether an invite was refused because no machine outside can join now. */
export const outsideUnavailable = (error: unknown): boolean =>
  error instanceof QitsApiError &&
  (error.error as { code?: string } | null)?.code === 'outside-unavailable';

/**
 * Why the name of a new node was refused, for its field; null for any other refusal. The form checks its
 * other values before it sends them, so what is `invalid-request` then is the name.
 */
export function refusedName(error: unknown): string | null {
  if (!(error instanceof QitsApiError)) return null;
  const { code, message } = (error.error ?? {}) as { code?: string; message?: string };
  if (code === 'name-taken') {
    return 'There is a node of this name already. Take another name, or choose that node under Machine.';
  }
  return code === 'invalid-request' && message ? capitalized(message) : null;
}

/** Whether a read failed because the viewer's roles may not read it. */
export function readForbidden(read: { status(): string; error(): unknown }): boolean {
  const error = read.status() === 'error' ? read.error() : undefined;
  return error instanceof QitsApiError && error.status === 403;
}
