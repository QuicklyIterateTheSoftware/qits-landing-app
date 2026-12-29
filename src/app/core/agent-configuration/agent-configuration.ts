import { QitsApiError } from '@qits/angular';
import type { SurfaceEntry } from './agent-configuration.consumes';
import { harnessName } from './harness-names';

/**
 * The placeholder names an initial prompt may use (`AgentPromptTemplate.NAMES` in
 * qits-coding-agents, a library with no HTTP door, so listed here). A name nothing answers is left
 * as written.
 */
export const TEMPLATE_NAMES: readonly string[] = [
  'project',
  'epic',
  'repository',
  'branch',
  'workspace',
  'ticket',
  'commit',
];

/** What a refused read of an agent-configuration door says: the visitor's session lacks an allowed role. */
export const ADMIN_ONLY =
  'Reading agent configuration needs qits:admin, qits:admin-agent, qits:desk-admin or qits:agent.';

/** Whether a read or write failed because of who asks (401 or 403), not what was asked. */
export function isForbidden(error: unknown): boolean {
  return error instanceof QitsApiError && (error.status === 401 || error.status === 403);
}

/** The one line under a surface's row: harness, model, permissions and server count. */
export function surfaceSummary(surface: SurfaceEntry): string {
  const servers = (surface.mcpServers?.length ?? 0) + (surface.externalMcpServers?.length ?? 0);
  return [
    harnessName(surface.harness),
    surface.model?.trim() || 'the harness’s default model',
    surface.permissionMode === 'PROMPT' ? 'asks before acting' : 'skips permissions',
    servers === 1 ? '1 MCP server' : `${servers} MCP servers`,
  ].join(' · ');
}

/** A comma- or newline-separated list, as a list; blank entries dropped. */
export function splitTools(text: string): readonly string[] {
  return text
    .split(/[\n,]/)
    .map((tool) => tool.trim())
    .filter((tool) => tool.length > 0);
}

/**
 * Why a write was refused, for a person: the service's own `message` when it gave one (a reserved
 * key, a URL that is not http(s), a credential key with no credential set), else by status.
 */
export function writeRefusal(
  error: unknown,
  what: string,
  roles = 'qits:admin or qits:admin-agent',
): string {
  if (error instanceof QitsApiError) {
    const message = (error.error as { message?: unknown } | null | undefined)?.message;
    if (typeof message === 'string' && message.trim()) return message.trim();
    if (error.status === 401 || error.status === 403) {
      return `${what} was not saved: your session does not carry ${roles}.`;
    }
    return `${what} was not saved: the service answered ${error.status}.`;
  }
  return `${what} was not saved: the service could not be reached.`;
}
