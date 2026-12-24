import { QitsApiError } from '@qits/angular';

/** Who may read the nodes, and who may change what (nodes-control's roles, qits-5015). */
export const READ_FORBIDDEN =
  'Reading the nodes needs qits:admin, qits:admin-agent, qits:desk-admin, qits:desk or qits:agent.';
export const EDIT_FORBIDDEN =
  'Only an administrator may do this: it needs qits:admin, qits:admin-agent or qits:desk-admin.';
export const DIRECT_FORBIDDEN =
  'Changing connections needs qits:admin, qits:admin-agent, qits:desk-admin, qits:desk or qits:agent.';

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
  }
  return message || `The control service of the nodes refused it (${error.status}).`;
}

/** Whether an invite was refused because no machine outside can join now. */
export const outsideUnavailable = (error: unknown): boolean =>
  error instanceof QitsApiError &&
  (error.error as { code?: string } | null)?.code === 'outside-unavailable';

/** Whether a read failed because the viewer's roles may not read it. */
export function readForbidden(read: { status(): string; error(): unknown }): boolean {
  const error = read.status() === 'error' ? read.error() : undefined;
  return error instanceof QitsApiError && error.status === 403;
}
