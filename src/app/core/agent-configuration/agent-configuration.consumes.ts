import type { Consumed } from '@qits/angular';
import type {
  GetAgentCapabilitiesResponses,
  ListAgentMcpCatalogResponses,
  ListAgentSurfacesResponses,
} from '../../api/projects';

/**
 * What the agent configuration pages (qits-3054, from qits-projects-frontend) read from
 * qits-projects' agent configuration store. Each operation in `agent-configuration.operations.ts`
 * reads its list through `consume(...)`, so a page cannot read any other field. To read another
 * field, add it here.
 */

/**
 * `listAgentSurfaces`: every session surface, resolved (shipped defaults where no row exists),
 * and the built-in MCP servers a surface may attach. The list page shows each surface's name,
 * badge and one-line summary; the surface page fills its form from the one it is about.
 */
export const LIST_AGENT_SURFACES = [
  'surfaces[].surface',
  'surfaces[].harness',
  'surfaces[].model',
  'surfaces[].effort',
  'surfaces[].remoteControl',
  'surfaces[].permissionMode',
  'surfaces[].activityTracking',
  'surfaces[].systemPrompt',
  'surfaces[].initialPrompt',
  'surfaces[].mcpServers[].server',
  'surfaces[].mcpServers[].narrowProject',
  'surfaces[].mcpServers[].narrowRepository',
  'surfaces[].mcpServers[].narrowWorkspace',
  'surfaces[].mcpServers[].readOnly',
  'surfaces[].mcpServers[].allowedTools',
  'surfaces[].externalMcpServers[].key',
  'surfaces[].externalMcpServers[].displayName',
  'surfaces[].shipped',
  'builtInServers',
] as const;

/** The surfaces answer, cut to what the pages read. */
export type SurfaceList = Consumed<ListAgentSurfacesResponses[200], typeof LIST_AGENT_SURFACES>;

/** One surface's configuration, cut to what the pages read. */
export type SurfaceEntry = NonNullable<SurfaceList['surfaces']>[number];

/**
 * `updateAgentSurface`: the stored surface. The page reads the whole surface list again after a
 * save, so it reads nothing of the answer.
 */
export const UPDATE_AGENT_SURFACE = [] as const;

/**
 * `getAgentCapabilities`: what each harness reported it can be configured with, for the surface
 * page's model and effort controls, and whether somebody is signed in to it, for the Workers page.
 */
export const GET_AGENT_CAPABILITIES = [
  'harnesses[].harness',
  'harnesses[].displayName',
  'harnesses[].imageVersion',
  'harnesses[].harnessVersion',
  'harnesses[].models',
  'harnesses[].modelsEnumerated',
  'harnesses[].effortSupported',
  'harnesses[].effortLevels',
  'harnesses[].authenticated',
  'harnesses[].probeFailed',
  'harnesses[].probeDetail',
  'harnesses[].shipped',
] as const;

/** The capability catalogue, cut to what the surface page reads. */
export type CapabilityCatalogue = Consumed<
  GetAgentCapabilitiesResponses[200],
  typeof GET_AGENT_CAPABILITIES
>;

/** One harness's report, cut to what the surface page reads. */
export type HarnessCapability = NonNullable<CapabilityCatalogue['harnesses']>[number];

/**
 * `listAgentMcpCatalog`: the external MCP servers, and the keys an entry may not claim. The
 * catalog page lists every entry; the surface page offers each as a checkbox.
 */
export const LIST_AGENT_MCP_CATALOG = [
  'entries[].key',
  'entries[].displayName',
  'entries[].url',
  'entries[].headerName',
  'entries[].credentialKey',
  'entries[].allowedTools',
  'entries[].attachedBy',
  'reservedKeys',
] as const;

/** The catalog answer, cut to what the pages read. */
export type McpCatalog = Consumed<ListAgentMcpCatalogResponses[200], typeof LIST_AGENT_MCP_CATALOG>;

/** One catalog entry, cut to what the pages read. */
export type McpCatalogEntry = NonNullable<McpCatalog['entries']>[number];

/** `saveAgentMcpCatalogEntry`: the page reads the catalog again after a save, not the answer. */
export const SAVE_AGENT_MCP_CATALOG_ENTRY = [] as const;

/** `deleteAgentMcpCatalogEntry`: the status only. */
export const DELETE_AGENT_MCP_CATALOG_ENTRY = [] as const;

/** A refused write's body: the service's own sentence (a reserved key, a URL, a missing credential). */
export const AGENT_CONFIGURATION_REFUSAL = ['message'] as const;
