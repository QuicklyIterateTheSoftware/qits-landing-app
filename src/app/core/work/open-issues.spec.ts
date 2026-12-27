import { deskLabel, mayNameIssue, openIssueCount, openIssues } from './open-issues';

describe('openIssues', () => {
  it('counts only the OPEN issues', () => {
    expect(
      openIssues([
        { archetype: 'ISSUE', status: 'OPEN' },
        { archetype: 'ISSUE', status: 'RESOLVED' },
        { archetype: 'TICKET', status: 'OPEN' },
        { archetype: 'ISSUE', status: 'OPEN' },
      ]),
    ).toHaveLength(2);
  });

  it('puts the oldest first, whatever order the service lists them in (qits-5417)', () => {
    const issue = (createdAt: string) =>
      ({ archetype: 'ISSUE', status: 'OPEN', createdAt }) as const;
    const [old, mid, late] = [
      '2026-12-01T10:00:00Z',
      '2026-12-01T10:00:00.5Z',
      '2026-12-02T09:00:00Z',
    ];
    expect(openIssues([issue(late), issue(mid), issue(old)]).map((i) => i.createdAt)).toEqual([
      old,
      mid,
      late,
    ]);
  });
});

describe('mayNameIssue', () => {
  const named = (payload: object) => mayNameIssue({ payload: JSON.stringify(payload) });
  it('is an event of an issue, or one that does not say what it is of', () => {
    expect(named({ archetype: 'ISSUE' })).toBe(true);
    expect(named({ entities: [{ archetype: 'TICKET' }, { archetype: 'ISSUE' }] })).toBe(true);
    expect(named({ archetype: 'TICKET' })).toBe(false);
    expect(named({ entities: [{ archetype: 'EPIC' }] })).toBe(false);
    expect(named({ entityId: 'x' })).toBe(true);
    expect(mayNameIssue({})).toBe(true);
  });
});

describe('deskLabel', () => {
  it('does not call a failed read no open issue', () => {
    expect(deskLabel(0, true)).toBe('Desk, open issues unknown');
    expect(deskLabel(3, true)).toBe('Desk, open issues unknown');
  });

  it('names the desk alone with no open issue', () => {
    expect(deskLabel(0)).toBe('Desk');
  });

  it('says that more are open than were listed (qits-5417)', () => {
    expect(deskLabel(200, false, true)).toBe('Desk, 200+ open issues');
    expect(openIssueCount(200, true)).toBe('200+');
    expect(openIssueCount(200, false)).toBe('200');
  });

  it('carries the count, singular for one', () => {
    expect(deskLabel(1)).toBe('Desk, 1 open issue');
    expect(deskLabel(4)).toBe('Desk, 4 open issues');
  });
});
