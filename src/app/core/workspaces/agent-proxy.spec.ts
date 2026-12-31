import { agentAudioSocketUrl, agentImageUploadUrl, agentSocketUrl } from './agent-proxy';

describe('agent-proxy', () => {
  it('formats audio WebSocket URLs for https and http origins and escapes agent ids', () => {
    expect(agentSocketUrl('https://workspaces.qits.example', 'agent-1', 'audio')).toBe(
      'wss://workspaces.qits.example/workspaces/agent/agent-1/audio',
    );
    expect(agentAudioSocketUrl('https://workspaces.qits.example', 'agent-1')).toBe(
      'wss://workspaces.qits.example/workspaces/agent/agent-1/audio',
    );
    expect(agentAudioSocketUrl('http://localhost:8080', 'agent/with spaces?x=1')).toBe(
      'ws://localhost:8080/workspaces/agent/agent%2Fwith%20spaces%3Fx%3D1/audio',
    );
  });

  it('keeps tui, terminal, chat, and image upload URLs consistent', () => {
    expect(agentSocketUrl('https://workspaces.qits.example', 'a1', 'tui')).toBe(
      'wss://workspaces.qits.example/workspaces/agent/a1/tui',
    );
    expect(agentImageUploadUrl('https://workspaces.qits.example', 'a1')).toBe(
      'https://workspaces.qits.example/workspaces/agent/a1/images',
    );
  });
});
