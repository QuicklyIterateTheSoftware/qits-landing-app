import { releaseTabOf, releaseTabs } from './release-tabs';

describe('release request tabs', () => {
  it('reads the tab from ?tab=, and anything else as the overview', () => {
    expect(['commits', 'changes', 'overview'].map(releaseTabOf)).toEqual([
      'commits',
      'changes',
      'overview',
    ]);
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
      ['Commits', 51],
      ['Changes', undefined],
    ]);
    expect(releaseTabs({}).every((tab) => tab.count === undefined)).toBe(true);
  });
});
