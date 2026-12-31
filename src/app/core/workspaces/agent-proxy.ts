/**
 * qits-workspaces' agent proxy (epic qits-1667): `/workspaces/agent/<agent id>/…` reaches the
 * daemon of the workspace the agent is placed in now, so a caller names the agent and never its
 * slot. Its routes are its own, and the service maps each onto the daemon's path:
 *
 * - `WS terminal`, `WS tui`, `WS chat`, `WS audio`: the agent's running harness command's raw
 *   terminal, per-viewer `qits agents open --web` TUI, chat socket, or Antigravity voice audio
 *   bridge;
 * - `POST images`, `GET images`, `GET images/<image id>`: uploads a pasted PNG or JPEG into the
 *   agent's container and answers its path, lists submitted images, or fetches one image's bytes;
 * - `GET log`: its harness command's log (the last one of a stopped agent too);
 * - `POST prompt-refinements`: the daemon's prompt rewrite, over the harness installed in the
 *   agent's container;
 * - `GET files[/…]`, `GET detection`, `GET component-map`: its worktree
 *   (`agent-worktrees/<agent id>/…` on the daemon).
 *
 * The daemon's answers come back verbatim, so a read keeps the daemon's generated client and its
 * types, and only its address changes (`agentRoute`).
 */
export const AGENT_PREFIX = '/workspaces/agent';

/** The agent's base on the proxy, `<qits-workspaces' origin>/workspaces/agent/<agent id>`. */
export function agentBase(origin: string, agentId: string): string {
  return `${origin}${AGENT_PREFIX}/${encodeURIComponent(agentId)}`;
}

/**
 * The agent's terminal, TUI, chat or audio socket: `wss://workspaces.<domain>/workspaces/agent/<agent
 * id>/<channel>` (`ws:` when qits-workspaces' origin is `http:`). The service attaches it to the
 * agent's running harness command (or, for `tui`, spawns a per-viewer `qits agents open --web`
 * TUI; for `audio`, bridges container `ANTIGRAVITY_MIC` audio); a caller never names the command.
 */
export function agentSocketUrl(
  origin: string,
  agentId: string,
  channel: 'terminal' | 'tui' | 'chat' | 'audio',
) {
  return `${agentBase(origin, agentId).replace(/^http(s?):/, 'ws$1:')}/${channel}`;
}

/**
 * The agent's multiplexed binary audio bridge socket (qits-6044, qits-6046):
 * `wss://workspaces.<domain>/workspaces/agent/<agent id>/audio`.
 */
export function agentAudioSocketUrl(origin: string, agentId: string): string {
  return agentSocketUrl(origin, agentId, 'audio');
}

/**
 * The agent's pasted-image upload endpoint on qits-workspaces' agent proxy:
 * `<origin>/workspaces/agent/<agent id>/images`.
 */
export function agentImageUploadUrl(origin: string, agentId: string): string {
  return `${agentBase(origin, agentId)}/images`;
}

/**
 * The agent's submitted-images listing endpoint on qits-workspaces' agent proxy:
 * `<origin>/workspaces/agent/<agent id>/images`.
 */
export function agentImagesListUrl(origin: string, agentId: string): string {
  return `${agentBase(origin, agentId)}/images`;
}

/**
 * One submitted image's raw bytes endpoint on qits-workspaces' agent proxy:
 * `<origin>/workspaces/agent/<agent id>/images/<image id>`.
 */
export function agentImageContentUrl(origin: string, agentId: string, imageId: string): string {
  return `${agentBase(origin, agentId)}/images/${encodeURIComponent(imageId)}`;
}

/** A route of the agent proxy that a daemon operation is reached at. */
export type AgentRoute =
  'files' | 'files/content' | 'detection' | 'component-map' | 'log' | 'prompt-refinements';

/**
 * Where a daemon operation is reached through the agent proxy, as the generated call's `baseUrl`
 * and `url`: `listFiles(agentRoute(origin, agentId, 'files'))` goes to
 * `<origin>/workspaces/agent/<agent id>/files`, which the service forwards to the daemon's
 * `…/agent-worktrees/<agent id>/files`. The generated function spreads its options after its own
 * `url`, so this `url` is the one sent; the answer is the daemon's, typed by its client. The `path`
 * is only what the daemon's types ask for: no part of it is sent, and the proxy finds the agent's
 * slot and command.
 */
export function agentRoute(origin: string, agentId: string, route: AgentRoute) {
  return {
    baseUrl: agentBase(origin, agentId),
    url: `/${route}`,
    path: { workspaceId: '', agentId, commandId: '' },
  };
}
