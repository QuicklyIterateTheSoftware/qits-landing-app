import { deskLabel, mayNameIssue, openIssues } from './open-issues';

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

  it('carries the count, singular for one', () => {
    expect(deskLabel(1)).toBe('Desk, 1 open issue');
    expect(deskLabel(4)).toBe('Desk, 4 open issues');
  });
});
