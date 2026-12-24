import { messagesLabel, sessionRows, shortId } from './session-tree';

describe('session tree helpers', () => {
  const sessions = [
    { sessionId: 'old', startedAt: '2026-10-01T10:00:00Z', messageCount: 12, subagents: [] },
    {
      sessionId: 'new',
      startedAt: '2026-10-02T10:00:00Z',
      messageCount: 5,
      subagents: [
        { agentId: 'a1', messageCount: 3, description: 'Read the tests', agentType: 'Explore' },
        { agentId: 'a2', messageCount: 1, description: null, agentType: 'Explore' },
      ],
    },
  ];

  it('flattens newest session first, each with its sub-agents', () => {
    const rows = sessionRows({ sessions }, false);
    expect(rows.map((row) => [row.kind, row.id, row.depth, row.lineage, row.messageCount])).toEqual(
      [
        ['session', 'new', 0, 0, 5],
        ['subagent', 'a1', 1, 0, 3],
        ['subagent', 'a2', 1, 0, 1],
        ['session', 'old', 0, 1, 12],
      ],
    );
    expect(rows.map((row) => row.label)).toEqual([
      undefined,
      'Read the tests',
      'Explore',
      undefined,
    ]);
    expect(rows.some((row) => row.live)).toBe(false);
  });

  it('marks the newest session as the running one', () => {
    const live = sessionRows({ sessions }, true).filter((row) => row.live);
    expect(live.map((row) => row.id)).toEqual(['new']);
  });

  it('has no row before the read answered', () => {
    expect(sessionRows(undefined, true)).toEqual([]);
  });

  it('says a count, and a long id short', () => {
    expect(messagesLabel(1)).toBe('1 message');
    expect(messagesLabel(12)).toBe('12 messages');
    expect(shortId('00000000-0000-4000-8000-00000000a002')).toBe('00000000…');
    expect(shortId('short')).toBe('short');
  });
});
