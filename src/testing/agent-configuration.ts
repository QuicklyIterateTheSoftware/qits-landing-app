import type {
  McpCatalog,
  SurfaceList,
} from '$core/agent-configuration/agent-configuration.consumes';

/**
 * Hand-built answers of qits-projects' agent configuration doors, for the agent configuration
 * pages' plain specs (qits-3054). qits-projects records no `listAgentSurfaces` or
 * `listAgentMcpCatalog` answer yet, so there is no golden master to read; the shapes follow its
 * `SurfaceListResponse` and `CatalogListResponse`. Browser specs never use these: they show the
 * pages refused, which needs no recording.
 */
export function surfaceList(): SurfaceList {
  return {
    builtInServers: ['qits'],
    surfaces: [
      {
        surface: 'project.work',
        harness: 'CLAUDE',
        model: 'opus',
        effort: 'high',
        remoteControl: true,
        permissionMode: 'SKIP_PERMISSIONS',
        activityTracking: true,
        systemPrompt: 'You are the front desk.',
        initialPrompt: 'Project {{project}}',
        mcpServers: [
          {
            server: 'qits',
            narrowProject: true,
            narrowRepository: false,
            narrowWorkspace: false,
            readOnly: false,
            allowedTools: ['work_list'],
          },
        ],
        externalMcpServers: [{ key: 'docs', displayName: 'Docs search' }],
        shipped: false,
      },
      {
        surface: 'ticket.dispatch',
        harness: 'KIMI',
        model: '',
        effort: '',
        remoteControl: false,
        permissionMode: 'PROMPT',
        activityTracking: false,
        systemPrompt: '',
        initialPrompt: '',
        mcpServers: [],
        externalMcpServers: [],
        shipped: true,
      },
    ],
  };
}

/** A catalog with one entry, attached by one surface, and the platform's reserved key. */
export function mcpCatalog(): McpCatalog {
  return {
    reservedKeys: ['qits'],
    entries: [
      {
        key: 'docs',
        displayName: 'Docs search',
        url: 'https://docs.example.test/mcp',
        headerName: 'Authorization',
        credentialKey: 'env.DOCS_TOKEN',
        allowedTools: ['search'],
        attachedBy: ['project.work'],
      },
    ],
  };
}
