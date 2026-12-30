import { nodeTerminalSocketUrl } from './node-terminal-socket-url';

describe('nodeTerminalSocketUrl', () => {
  it('swaps https to wss and appends the encoded terminal path', () => {
    expect(nodeTerminalSocketUrl('https://nodes.example.test', 'term-1')).toBe(
      'wss://nodes.example.test/nodes/api/terminals/term-1',
    );
  });

  it('swaps http to ws and strips trailing slashes', () => {
    expect(nodeTerminalSocketUrl('http://localhost:8080///', 'a/b c')).toBe(
      'ws://localhost:8080/nodes/api/terminals/a%2Fb%20c',
    );
  });

  it('works with an empty origin (same-origin relative path)', () => {
    expect(nodeTerminalSocketUrl('', 'term-1')).toBe('/nodes/api/terminals/term-1');
  });
});
