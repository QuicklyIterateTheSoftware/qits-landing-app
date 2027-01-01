import {
  agentAudioSocketUrl,
  agentImageContentUrl,
  agentImageHtmlUrl,
  agentImagePitchHtmlUrl,
  agentImagePitchImageUrl,
  agentImagesListUrl,
  agentImageUploadUrl,
  agentSocketUrl,
} from './agent-proxy';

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

  it('formats image listing and content URLs and escapes agent and image ids (qits-6094)', () => {
    expect(agentImagesListUrl('https://workspaces.qits.example', 'agent-1')).toBe(
      'https://workspaces.qits.example/workspaces/agent/agent-1/images',
    );
    expect(agentImagesListUrl('https://workspaces.qits.example', 'agent/1?x=2')).toBe(
      'https://workspaces.qits.example/workspaces/agent/agent%2F1%3Fx%3D2/images',
    );
    expect(
      agentImageContentUrl(
        'https://workspaces.qits.example',
        'agent-1',
        '0195a000-0000-7000-8000-000000000001.png',
      ),
    ).toBe(
      'https://workspaces.qits.example/workspaces/agent/agent-1/images/0195a000-0000-7000-8000-000000000001.png',
    );
    expect(
      agentImageContentUrl('https://workspaces.qits.example', 'agent/1', '../bad name.png'),
    ).toBe('https://workspaces.qits.example/workspaces/agent/agent%2F1/images/..%2Fbad%20name.png');
  });

  it('formats capture HTML and pitch image/HTML URLs and escapes segments (qits-6095)', () => {
    const id = '0195a000-0000-7000-8000-000000000001.png';
    expect(agentImageHtmlUrl('https://workspaces.qits.example', 'agent-1', id)).toBe(
      `https://workspaces.qits.example/workspaces/agent/agent-1/images/${id}/html`,
    );
    expect(agentImageHtmlUrl('https://workspaces.qits.example', 'agent/1', '../bad name.png')).toBe(
      'https://workspaces.qits.example/workspaces/agent/agent%2F1/images/..%2Fbad%20name.png/html',
    );
    expect(agentImagePitchImageUrl('https://workspaces.qits.example', 'agent-1', id, 2)).toBe(
      `https://workspaces.qits.example/workspaces/agent/agent-1/images/${id}/pitches/2/image`,
    );
    expect(
      agentImagePitchImageUrl('https://workspaces.qits.example', 'agent/1', id, 'latest'),
    ).toBe(
      `https://workspaces.qits.example/workspaces/agent/agent%2F1/images/${id}/pitches/latest/image`,
    );
    expect(agentImagePitchHtmlUrl('https://workspaces.qits.example', 'agent-1', id, 3)).toBe(
      `https://workspaces.qits.example/workspaces/agent/agent-1/images/${id}/pitches/3/html`,
    );
    expect(agentImagePitchHtmlUrl('https://workspaces.qits.example', 'agent-1', id, 'latest')).toBe(
      `https://workspaces.qits.example/workspaces/agent/agent-1/images/${id}/pitches/latest/html`,
    );
  });
});
