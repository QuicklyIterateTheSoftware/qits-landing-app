import { workspaceDaemonGoldenMaster } from '../../../testing/golden-masters';
import {
  asSessionTree,
  deskProjectId,
  messagesLabel,
  sessionRows,
  sessionsOfKey,
  shortId,
  type SessionNode,
} from './session-tree';

/**
 * The room's session history helpers. The daemon's recording ("a daemon that drove one agent
 * session") holds one root session, never keyed, without forks or sub-agents; the forks, keys and
 * sub-agents below are hand-built, as no recording holds them.
 */
const node = (sessionId: string, extra: Partial<SessionNode> = {}): SessionNode => ({
  sessionId,
  subagents: [],
  children: [],
  ...extra,
});

describe('session tree helpers', () => {
  it('reads the project id from the room’s deskBase', () => {
    expect(deskProjectId('/projects/container/00000000-0000-4000-8000-000000000002/')).toBe(
      '00000000-0000-4000-8000-000000000002',
    );
    expect(deskProjectId('projects/container/p1')).toBe('p1');
    expect(deskProjectId('/projects/refinement-container/7')).toBeNull();
    expect(deskProjectId(null)).toBeNull();
  });

  it('reads the recorded lineage', () => {
    const tree = asSessionTree(
      workspaceDaemonGoldenMaster('a daemon that drove one agent session', 'listAgentSessions'),
    );
    expect(tree).toEqual([
      {
        sessionId: '00000000-0000-4000-8000-00000000a002',
        firstRecordedAt: '2026-10-01T12:00:01Z',
        forkedFromSessionId: undefined,
        messageCount: 12,
        newestCommandId: '00000000-0000-4000-8000-00000000a001',
        sessionKey: undefined,
        subagents: [],
        children: [],
      },
    ]);
  });

  it('drops what is not a session, and reads a missing list as empty', () => {
    expect(asSessionTree(null)).toEqual([]);
    expect(asSessionTree({ sessions: 'no' })).toEqual([]);
    expect(
      asSessionTree({
        sessions: [{ firstRecordedAt: 'x' }, { sessionId: 's', messageCount: 'x' }],
      }),
    ).toEqual([
      {
        sessionId: 's',
        firstRecordedAt: undefined,
        forkedFromSessionId: undefined,
        messageCount: undefined,
        newestCommandId: undefined,
        sessionKey: undefined,
        subagents: [],
        children: [],
      },
    ]);
  });

  it('keeps the roots holding a session of the room’s key, whole', () => {
    const fork = node('fork', { forkedFromSessionId: 'room', sessionKey: 'contract-1' });
    const room = node('room', { children: [fork] });
    const desk = node('desk', { sessionKey: 'front-desk' });
    expect(sessionsOfKey([room, desk], 'contract-1')).toEqual([room]);
    expect(sessionsOfKey([room, desk], 'front-desk')).toEqual([desk]);
    expect(sessionsOfKey([room, desk], 'other')).toEqual([]);
  });

  it('flattens newest root first, each with its sub-agents and then its forks', () => {
    const rows = sessionRows([
      node('old', { firstRecordedAt: '2026-10-01T10:00:00Z' }),
      node('new', {
        firstRecordedAt: '2026-10-02T10:00:00Z',
        subagents: [{ agentId: 'a1', messageCount: 3, description: 'Read the tests' }],
        children: [node('fork', { forkedFromSessionId: 'new', messageCount: 1 })],
      }),
    ]);
    expect(rows.map((row) => [row.kind, row.id, row.depth, row.lineage, row.forked])).toEqual([
      ['session', 'new', 0, 0, false],
      ['subagent', 'a1', 1, 0, false],
      ['session', 'fork', 1, 0, true],
      ['session', 'old', 0, 1, false],
    ]);
    expect(rows[1].label).toBe('Read the tests');
  });

  it('says a count not taken yet, and a long id short', () => {
    expect(messagesLabel(undefined)).toBe('messages counted when the run ends');
    expect(messagesLabel(1)).toBe('1 message');
    expect(messagesLabel(12)).toBe('12 messages');
    expect(shortId('00000000-0000-4000-8000-00000000a002')).toBe('00000000…');
    expect(shortId('short')).toBe('short');
  });
});
