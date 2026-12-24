import type { BranchCommit } from '$core/release-requests/branch-boxes';
import { releaseHistory, type MergedRequest } from './release-history';

// Pure, so hand-built commits, newest first: two releases on main, and a push after them. The second
// folded two branches, one of them merged into the other; the first is an old one that kept no
// branch's commit.
const c = (hash: string, ...parents: string[]): BranchCommit => ({ hash, parents });
const COMMITS = [
  c('push', 'r2'),
  c('r2', 'bump'),
  c('bump', 'merge'),
  c('merge', 'r1', 'b2'),
  c('b2', 'b1', 'i1'),
  c('i1', 'r1'),
  c('b1', 'r1'),
  c('r1', 'x2'),
  c('x2', 'x1'),
  c('x1', 'before'),
];
const SECOND: MergedRequest = {
  qualifiedId: 'q-rr-2',
  mergedSha: 'bump',
  releasedSha: 'r2',
  sources: [
    { name: 'main', headSha: 'r1' },
    { name: 'ticket/b', headSha: 'b2' },
    { name: 'ticket/i', headSha: 'i1' },
  ],
};
const FIRST: MergedRequest = {
  qualifiedId: 'q-rr-1',
  mergedSha: 'x2',
  releasedSha: 'r1',
  sources: [{ name: 'main' }, { name: 'ticket/x', headSha: null }],
};
const rowsOf = (commits: readonly BranchCommit[], releases: readonly MergedRequest[]) =>
  releaseHistory(commits, releases, 'main').map((row) => [
    row.release?.qualifiedId,
    row.own,
    row.stacks.map((stack) => [stack.branches, stack.hashes, stack.into]),
  ]);

describe('release history', () => {
  it('gives each commit to the release that brought it, sorted into its branches', () => {
    expect(rowsOf(COMMITS, [SECOND, FIRST])).toEqual([
      [undefined, [], [[[], ['push'], undefined]]],
      [
        'q-rr-2',
        ['r2', 'bump', 'merge'],
        [
          [['ticket/b'], ['b2', 'b1'], undefined],
          [['ticket/i'], ['i1'], 'ticket/b'],
        ],
      ],
      ['q-rr-1', ['r1'], [[['ticket/x'], ['x2', 'x1'], undefined]]],
    ]);
  });

  it('reads the fold where the release wrote no commit of its own', () => {
    const release = { ...FIRST, releasedSha: null };
    expect(rowsOf(COMMITS.slice(8), [release])).toEqual([
      ['q-rr-1', ['x2'], [[['ticket/x'], ['x1'], undefined]]],
    ]);
  });

  it('keeps every commit exactly once, whatever the releases say', () => {
    const odd = { qualifiedId: 'q-rr-3', mergedSha: 'gone', releasedSha: 'gone', sources: [] };
    const again = { ...FIRST, qualifiedId: 'q-rr-4' };
    for (const releases of [[], [odd], [SECOND], [FIRST], [again, SECOND, FIRST, odd]]) {
      const all = releaseHistory(COMMITS, releases, 'main').flatMap((row) => [
        ...row.own,
        ...row.stacks.flatMap((stack) => stack.hashes),
      ]);
      expect([...all].sort()).toEqual(COMMITS.map(({ hash }) => hash).sort());
    }
  });
});
