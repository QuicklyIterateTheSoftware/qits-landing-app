import type { InstalledPlugin } from './agent-plugins.consumes';
import type { containerRoute } from './container-proxy';

/** One plugin the plugins section offers by name. */
export interface PluginOffer {
  /** The bare id, which the install takes; the listing reports it marketplace-qualified. */
  readonly pluginId: string;
  readonly name: string;
  readonly summary: string;
}

/** Claude Code's curated set, ported from qits-workspaces-frontend. */
const CLAUDE_PLUGINS: readonly PluginOffer[] = [
  {
    pluginId: 'jdtls-lsp',
    name: 'Java language server',
    summary: 'Eclipse JDT over the agent’s edits: types, references and diagnostics for Java.',
  },
  {
    pluginId: 'typescript-lsp',
    name: 'TypeScript language server',
    summary: 'Types and references for TypeScript, which is every frontend here.',
  },
  {
    pluginId: 'pyright-lsp',
    name: 'Python language server',
    summary: 'Pyright, for a checkout with Python in it.',
  },
  {
    pluginId: 'rust-analyzer-lsp',
    name: 'Rust language server',
    summary: 'rust-analyzer, for a Cargo workspace.',
  },
];

/** Antigravity's curated set. */
const AGY_PLUGINS: readonly PluginOffer[] = [
  {
    pluginId: 'chrome-devtools-plugin',
    name: 'Chrome DevTools',
    summary: 'Automation, debugging and performance analysis in Chrome.',
  },
  {
    pluginId: 'modern-web-guidance-plugin',
    name: 'Modern web guidance',
    summary: 'Current web best practices for the agent.',
  },
  {
    pluginId: 'android-cli-plugin',
    name: 'Android CLI',
    summary: 'Core tools and knowledge for Android development.',
  },
];

/**
 * The curated set per harness; a harness not named here is offered nothing. The lists are the
 * client's curation and the harness's marketplace is the authority: an id one gets wrong fails with
 * the marketplace's own words.
 */
export const PLUGIN_CATALOGUES: ReadonlyMap<string, readonly PluginOffer[]> = new Map([
  ['CLAUDE', CLAUDE_PLUGINS],
  ['AGY', AGY_PLUGINS],
]);

/** `jdtls-lsp@claude-plugins-official` → `jdtls-lsp`: the id the install takes. */
export function barePluginId(pluginId: string): string {
  const at = pluginId.indexOf('@');
  return at < 0 ? pluginId : pluginId.slice(0, at);
}

/** One row of the plugins section. */
export interface PluginRow {
  readonly pluginId: string;
  readonly name: string;
  readonly summary: string;
  readonly installed: boolean;
  readonly enabled: boolean;
}

/**
 * The section's rows: the harness's catalogue (none while the harness is unknown), each with what
 * the shared agent home says of it, then every installed plugin the catalogue does not name, so the
 * list never claims less than the home holds.
 */
export function pluginRows(
  installed: readonly InstalledPlugin[],
  harness: string | null,
): readonly PluginRow[] {
  const catalogue = PLUGIN_CATALOGUES.get(harness ?? '') ?? [];
  const byId = new Map(installed.map((entry) => [barePluginId(entry.pluginId), entry]));
  const known = catalogue.map((offer) => {
    const entry = byId.get(offer.pluginId);
    return { ...offer, installed: !!entry, enabled: entry?.enabled ?? false };
  });
  const extra = installed
    .filter((entry) => !catalogue.some((o) => o.pluginId === barePluginId(entry.pluginId)))
    .map((entry) => ({
      pluginId: barePluginId(entry.pluginId),
      name: entry.pluginId,
      summary: 'Installed on the shared agent home, and not one this page curates.',
      installed: true,
      enabled: entry.enabled,
    }));
  return [...known, ...extra];
}

/**
 * `PLUGIN_INSTALL`'s params at the slot's daemon (`containerRoute`): the plugin by its bare id,
 * and an empty JSON object as the body, as qits-workspace-daemon's recording sends (and its
 * microfrontend did); its OpenAPI document declares no body for the install. Built here for the
 * plugins section and the pact spec alike.
 */
export function installPluginParams(slot: ReturnType<typeof containerRoute>, pluginId: string) {
  return {
    baseUrl: slot.baseUrl,
    path: { ...slot.path, pluginId },
    body: {} as never,
    headers: { 'Content-Type': 'application/json' },
  };
}
