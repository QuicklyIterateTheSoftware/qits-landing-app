/**
 * qits-workspaces' container proxy (epic qits-1230): `/workspaces/container/<slot row id>/…` reaches
 * one slot's daemon, whose document spells these paths in full. It addresses the slot, not an
 * agent, so only what belongs to the slot's container uses it — the harness install (sign-in,
 * plugins) on the workspace page. The agent page reaches its agent through the agent proxy
 * (`agent-proxy.ts`) and never imports this module (`agent-doors.spec.ts`).
 */
export const CONTAINER_PREFIX = '/workspaces/container';

/** Where the slot's daemon is reached: the generated call's `baseUrl`, and the slot in its `path`. */
export function containerRoute(origin: string, workspaceRowId: number) {
  return { baseUrl: origin, path: { workspaceId: String(workspaceRowId) } };
}

/**
 * The daemon's terminal socket for one of the slot's own commands (the sign-in terminal), `WS
 * /terminal/commands/{id}`: `wss://workspaces.<domain>/workspaces/container/<slot row
 * id>/terminal/commands/<command id>` (`ws:` when qits-workspaces' origin is `http:`).
 */
export function containerTerminalSocketUrl(
  origin: string,
  workspaceRowId: number,
  commandId: string,
): string {
  const base = origin.replace(/^http(s?):/, 'ws$1:');
  return `${base}${CONTAINER_PREFIX}/${workspaceRowId}/terminal/commands/${encodeURIComponent(commandId)}`;
}
