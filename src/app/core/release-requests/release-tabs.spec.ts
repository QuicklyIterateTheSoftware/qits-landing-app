import { releaseTabOf, releaseTabs } from './release-tabs';

describe('release request tabs', () => {
  it('reads the tab from ?tab=, and anything else as the overview', () => {
    expect(
      ['builds', 'tests', 'commits', 'changes', 'comments', 'reports', 'overview'].map(
        releaseTabOf,
      ),
    ).toEqual(['builds', 'tests', 'commits', 'changes', 'comments', 'reports', 'overview']);
    expect([null, undefined, '', 'gates', 'runs'].map(releaseTabOf)).toEqual([
      'overview',
      'overview',
      'overview',
      'overview',
      'overview',
    ]);
  });

  it('counts the commits where they are known', () => {
    expect(releaseTabs({ commits: 51 }).map((tab) => [tab.label, tab.count])).toEqual([
      ['Overview', undefined],
      ['Builds', undefined],
      ['Tests', undefined],
      ['Commits', 51],
      ['Changes', undefined],
      ['Comments', undefined],
      ['Reports', undefined],
    ]);
    expect(releaseTabs({}).every((tab) => tab.count === undefined)).toBe(true);
  });

  it('counts the unresolved threads on Comments, and none shows no count (qits-3668)', () => {
    const comments = (unresolvedThreads?: number) =>
      releaseTabs({ unresolvedThreads }).find((tab) => tab.key === 'comments')!.count;
    expect(comments(2)).toBe(2);
    expect(comments(0)).toBeUndefined();
    expect(comments()).toBeUndefined();
  });
});
