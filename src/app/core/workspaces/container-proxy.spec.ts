import { containerRoute, containerTerminalSocketUrl } from './container-proxy';

describe('container proxy addresses', () => {
  it('is the slot on qits-workspaces’ origin', () => {
    expect(containerRoute('https://workspaces.qits.example', 7)).toEqual({
      baseUrl: 'https://workspaces.qits.example',
      path: { workspaceId: '7' },
    });
  });

  it('is a slot command’s terminal socket, as ws(s)', () => {
    expect(containerTerminalSocketUrl('https://workspaces.qits.example', 7, 'c 1')).toBe(
      'wss://workspaces.qits.example/workspaces/container/7/terminal/commands/c%201',
    );
    expect(containerTerminalSocketUrl('http://localhost:8080', 7, 'c1')).toBe(
      'ws://localhost:8080/workspaces/container/7/terminal/commands/c1',
    );
  });
});
