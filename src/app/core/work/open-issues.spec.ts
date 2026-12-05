import { deskLabel, openIssues } from './open-issues';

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

describe('deskLabel', () => {
  it('names the desk alone with no open issue', () => {
    expect(deskLabel(0)).toBe('Desk');
  });

  it('carries the count, singular for one', () => {
    expect(deskLabel(1)).toBe('Desk, 1 open issue');
    expect(deskLabel(4)).toBe('Desk, 4 open issues');
  });
});
