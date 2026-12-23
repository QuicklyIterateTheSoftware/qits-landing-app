import {
  activityLabel,
  attachmentSrc,
  base64Of,
  deskLine,
  dossierEditable,
  draftBody,
  draftText,
  liveCommand,
  roomSocket,
  roomSocketUrl,
  roomTab,
  sessionChip,
  sizeLabel,
  wantsSession,
} from './refinement-room';

describe('refinement room helpers', () => {
  it('reads the tab from ?tab=, the first for an unknown or missing one', () => {
    expect(roomTab('chat')).toBe('chat');
    expect(roomTab('designs')).toBe('designs');
    expect(roomTab('web-view')).toBe('item');
    expect(roomTab(null)).toBe('item');
  });

  it('asks for the session only when it is not running or on its way', () => {
    expect(wantsSession({ runtimeStatus: 'STOPPED' })).toBe(true);
    expect(wantsSession({ runtimeStatus: null })).toBe(true);
    expect(wantsSession({ runtimeStatus: 'FAILED' })).toBe(true);
    expect(wantsSession({ runtimeStatus: 'RUNNING' })).toBe(false);
    expect(wantsSession({ runtimeStatus: 'STARTING' })).toBe(false);
    expect(wantsSession({ runtimeStatus: 'PROVISIONING' })).toBe(false);
  });

  it('names the live command only while the session runs', () => {
    expect(liveCommand({ runtimeStatus: 'RUNNING', commandId: 'c1' })).toBe('c1');
    expect(liveCommand({ runtimeStatus: 'STARTING', commandId: 'c1' })).toBeNull();
    expect(liveCommand({ runtimeStatus: 'RUNNING', commandId: null })).toBeNull();
  });

  it('says the session state, the activity and the desk', () => {
    expect(sessionChip('RUNNING')).toEqual({ label: 'Running', tone: 'ok' });
    expect(sessionChip('STARTING').tone).toBe('waiting');
    expect(sessionChip('FAILED').tone).toBe('failed');
    expect(sessionChip(null).label).toBe('Not started');
    expect(activityLabel('BUSY')).toBe('The agent is working');
    expect(activityLabel(null)).toBeNull();
    expect(deskLine('QUEUED', null)).toBe('Desk: queued');
    expect(deskLine('NOT_RUNNING', ' no desk ')).toBe('Desk: not running — no desk');
    expect(deskLine(null, 'x')).toBeNull();
  });

  it('builds the session sockets on the desk proxy the room names', () => {
    expect(
      roomSocketUrl('https://projects.qits.example', '/projects/container/p1/', 'chat', 'c/1'),
    ).toBe('wss://projects.qits.example/projects/container/p1/chat/commands/c%2F1');
    expect(roomSocketUrl('http://localhost:8080/', 'projects/container/p1', 'terminal', 'c1')).toBe(
      'ws://localhost:8080/projects/container/p1/terminal/commands/c1',
    );
  });

  it('reaches a running session wherever it runs', () => {
    const origins = {
      projects: 'https://projects.qits.example',
      workspaces: 'https://workspaces.qits.example',
    };
    const room = { runtimeStatus: 'RUNNING', commandId: 'c1', deskBase: '/projects/container/p1/' };
    expect(roomSocket(origins, room, 'chat')).toEqual({
      url: 'wss://projects.qits.example/projects/container/p1/chat/commands/c1',
      key: '/projects/container/p1//c1',
    });
    expect(roomSocket(origins, { ...room, agentId: 'a1' }, 'terminal')).toEqual({
      url: 'wss://workspaces.qits.example/workspaces/agent/a1/terminal',
      key: 'a1/c1',
    });
    expect(
      roomSocket(origins, { ...room, runtimeStatus: 'STOPPED', agentId: 'a1' }, 'chat'),
    ).toBeNull();
    expect(roomSocket(origins, { ...room, deskBase: null }, 'chat')).toBeNull();
  });

  it('reads and writes the prompt draft', () => {
    expect(draftText('{"text":"Hello"}', null)).toBe('Hello');
    // The old room's editor document: its serialized prompt says it.
    expect(draftText('{"type":"doc","content":[]}', 'Old prompt')).toBe('Old prompt');
    expect(draftText('not json', null)).toBe('');
    // The old editor's document without a serialized prompt: its blocks' text.
    expect(
      draftText(
        '{"type":"doc","content":[{"type":"paragraph","text":"Add the CSV export."},' +
          '{"type":"paragraph","content":[{"type":"text","text":"Then "},{"text":"test it."}]}]}',
        null,
      ),
    ).toBe('Add the CSV export.\n\nThen test it.');
    expect(draftBody(' Do it ')).toEqual({
      content: '{"text":" Do it "}',
      serializedPrompt: 'Do it',
    });
  });

  it('turns images into data URLs and back', () => {
    expect(attachmentSrc({ mimeType: 'image/jpeg', dataBase64: 'AA==' })).toBe(
      'data:image/jpeg;base64,AA==',
    );
    expect(attachmentSrc({ mimeType: null, dataBase64: 'AA==' })).toBe(
      'data:image/png;base64,AA==',
    );
    expect(attachmentSrc({ dataBase64: null })).toBe('');
    expect(base64Of('data:image/png;base64,AA==')).toBe('AA==');
    expect(base64Of('AA==')).toBe('');
  });

  it('lets a ticket’s dossier be edited, an epic’s only while REPORTED', () => {
    expect(dossierEditable('TICKET', 'REFINED')).toBe(true);
    expect(dossierEditable('EPIC', 'REPORTED')).toBe(true);
    expect(dossierEditable('EPIC', 'REFINED')).toBe(false);
    expect(dossierEditable('FEATURE', 'REPORTED')).toBe(false);
  });

  it('says a size', () => {
    expect(sizeLabel(88)).toBe('88 B');
    expect(sizeLabel(1234)).toBe('1.2 kB');
    expect(sizeLabel(null)).toBe('');
  });
});
