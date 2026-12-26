import { workspaceDaemonGoldenMaster } from '../../../testing/golden-masters';
import { barePluginId, PLUGIN_CATALOGUES, pluginRows } from './plugin-catalogue';

describe('plugin catalogue', () => {
  it('strips the marketplace from an id, and keeps a bare one', () => {
    expect(barePluginId('gopls-lsp@claude-plugins-official')).toBe('gopls-lsp');
    expect(barePluginId('gopls-lsp')).toBe('gopls-lsp');
  });

  it('marks the recorded plugins installed, switched on or off, and the rest not installed', () => {
    const { installed } = workspaceDaemonGoldenMaster(
      'a workspace daemon with plugins installed',
      'listPlugins',
    );
    const rows = pluginRows(installed, 'CLAUDE');
    // The recording has one that the catalogue does not offer.
    expect(rows.map((r) => r.pluginId)).toEqual(['gopls-lsp', 'typescript-lsp', 'jdtls-lsp']);
    const by = new Map(rows.map((r) => [r.pluginId, r]));
    expect(by.get('jdtls-lsp')).toMatchObject({ installed: true, enabled: true });
    expect(by.get('typescript-lsp')).toMatchObject({ installed: true, enabled: false });
    expect(by.get('gopls-lsp')).toMatchObject({ installed: false, enabled: false });
  });

  it('lists an installed plugin it does not curate under the catalogue', () => {
    const rows = pluginRows(
      [{ pluginId: 'other@claude-plugins-official', enabled: true }],
      'CLAUDE',
    );
    expect(rows.at(-1)).toMatchObject({
      pluginId: 'other',
      name: 'other@claude-plugins-official',
      installed: true,
    });
  });

  it('offers Antigravity its own set, and keeps an installed plugin outside it', () => {
    const rows = pluginRows([{ pluginId: 'other', enabled: true }], 'AGY');
    expect(rows.map((r) => r.pluginId)).toEqual([
      ...PLUGIN_CATALOGUES.get('AGY')!.map((o) => o.pluginId),
      'other',
    ]);
    expect(rows.map((r) => r.pluginId).slice(0, 3)).toEqual([
      'chrome-devtools-plugin',
      'modern-web-guidance-plugin',
      'android-cli-plugin',
    ]);
    expect(rows.at(-1)).toMatchObject({ name: 'other', installed: true });
  });

  it.each(['KIMI', 'SOMETHING_ELSE', null])('offers nothing for harness %s', (harness) => {
    expect(pluginRows([], harness)).toEqual([]);
    expect(
      pluginRows([{ pluginId: 'other@x', enabled: false }], harness).map((r) => r.pluginId),
    ).toEqual(['other']);
  });
});
