import { qitsOperation } from '@qits/angular';
import {
  deleteAgentMcpCatalogEntry,
  getAgentCapabilities,
  listAgentMcpCatalog,
  listAgentSurfaces,
  saveAgentMcpCatalogEntry,
} from '../../api/projects';
import {
  AGENT_CONFIGURATION_REFUSAL,
  DELETE_AGENT_MCP_CATALOG_ENTRY,
  GET_AGENT_CAPABILITIES,
  LIST_AGENT_MCP_CATALOG,
  LIST_AGENT_SURFACES,
  SAVE_AGENT_MCP_CATALOG_ENTRY,
} from './agent-configuration.consumes';

/**
 * qits-projects' agent configuration store, declared as operations for the agent configuration
 * pages (qits-3054): one read-only configuration per session surface for the whole platform, and
 * the catalog of external MCP servers. The doors take `qits:admin` (or a desk or agent admin role);
 * a refused reader sees the page say so.
 *
 * `agent-configuration.operations.pact.spec.ts` binds `getAgentCapabilities`, the one of these
 * qits-projects records. The others have no recording yet (no provider state lists the surfaces or
 * the catalog), so they have no pact interaction; their operationIds are the names qits-projects'
 * recordings would use.
 */

/** Every surface and the built-in MCP servers (`GET /agent-surfaces`). */
export const AGENT_SURFACES = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listAgentSurfaces',
  method: 'GET',
  call: listAgentSurfaces,
  consumes: LIST_AGENT_SURFACES,
});

/** What the harnesses reported (`GET /agent-capabilities`), for display names and sign-in status. */
export const AGENT_CAPABILITIES = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'getAgentCapabilities',
  method: 'GET',
  call: getAgentCapabilities,
  consumes: GET_AGENT_CAPABILITIES,
});

/** The external MCP server catalog and its reserved keys (`GET /agent-mcp-catalog`). */
export const MCP_CATALOG = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listAgentMcpCatalog',
  method: 'GET',
  call: listAgentMcpCatalog,
  consumes: LIST_AGENT_MCP_CATALOG,
});

/** Adds or replaces one catalog entry (`PUT /agent-mcp-catalog/{key}`). */
export const SAVE_MCP_ENTRY = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'saveAgentMcpCatalogEntry',
  method: 'PUT',
  call: saveAgentMcpCatalogEntry,
  consumes: SAVE_AGENT_MCP_CATALOG_ENTRY,
  errorConsumes: AGENT_CONFIGURATION_REFUSAL,
});

/** Removes one catalog entry (`DELETE /agent-mcp-catalog/{key}`). */
export const DELETE_MCP_ENTRY = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'deleteAgentMcpCatalogEntry',
  method: 'DELETE',
  call: deleteAgentMcpCatalogEntry,
  consumes: DELETE_AGENT_MCP_CATALOG_ENTRY,
  errorConsumes: AGENT_CONFIGURATION_REFUSAL,
});
