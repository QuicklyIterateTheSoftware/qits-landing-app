import { releaseTabOf, releaseTabs } from './release-tabs';

describe('release request tabs', () => {
  it('reads the tab from ?tab=, and anything else as the overview', () => {
    expect(['builds', 'commits', 'changes', 'reports', 'overview'].map(releaseTabOf)).toEqual([
      'builds',
      'commits',
      'changes',
      'reports',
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
      ['Builds', undefined],
      ['Commits', 51],
      ['Changes', undefined],
      ['Reports', undefined],
    ]);
    expect(releaseTabs({}).every((tab) => tab.count === undefined)).toBe(true);
  });
});
