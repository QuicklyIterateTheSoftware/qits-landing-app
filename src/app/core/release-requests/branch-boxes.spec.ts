import {
  branchBoxes,
  foldChain,
  hasParents,
  unsortedBoxes,
  type BranchCommit,
} from './branch-boxes';

// Pure, so hand-built commits in the shape of request dd113f4c: a chain of 23 fold merges
// on release/r1, each merging the newest maintenance/dependencies tip into the previous fold; 25
// bumps on maintenance/dependencies; two ticket branches of one commit each, merged at the first
// fold; main's tip is the base, outside the list. Newest first, as git log answers.

function dd113f4c(): BranchCommit[] {
  const commits: BranchCommit[] = [];
  for (let k = 23; k >= 1; k--) {
    commits.push({
      hash: `f${k}`,
      parents: k === 1 ? ['base', 'b3', 't1', 't2'] : [`f${k - 1}`, `b${k + 2}`],
      fold: true,
    });
    commits.push({ hash: `b${k + 2}`, parents: [`b${k + 1}`], fold: false });
  }
  commits.push({ hash: 'b2', parents: ['b1'], fold: false });
  commits.push({ hash: 'b1', parents: ['main-old'], fold: false });
  commits.push({ hash: 't2', parents: ['main-old'], fold: false });
  commits.push({ hash: 't1', parents: ['main-old'], fold: false });
  return commits;
}

const SOURCES = [
  { name: 'main', tipSha: 'main-tip' },
  { name: 'maintenance/dependencies', tipSha: 'b25' },
  { name: 'ticket/a', tipSha: 't1' },
  { name: 'ticket/b', tipSha: 't2' },
];

const sorted = () =>
  branchBoxes({
    commits: dd113f4c(),
    mergedSha: 'f23',
    backingBranch: 'release/r1',
    sources: SOURCES,
  });

const labels = (boxes: readonly { label: string }[]) => boxes.map((box) => box.label);

describe('branch boxes', () => {
  it('needs parents on every commit', () => {
    expect(hasParents([{ parents: ['a'] }, { parents: [] }])).toBe(true);
    expect(hasParents([{ parents: ['a'] }, {}])).toBe(false);
    expect(hasParents([])).toBe(false);
  });

  it('follows the chain of fold merges from the newest fold, by the service’s marker', () => {
    const chain = foldChain(dd113f4c(), 'f23');
    expect([chain.length, chain[0], chain[22]]).toEqual([23, 'f23', 'f1']);
    expect(
      foldChain(
        [
          { hash: 'f2', parents: ['f1', 'x'], fold: true },
          { hash: 'f1', parents: ['f0', 'y'], fold: false },
        ],
        'f2',
      ),
    ).toEqual(['f2']);
  });

  it('gives a box to every branch: the backing one, those with commits, then those without', () => {
    const { boxes, notYetFolded } = sorted();
    expect(labels(boxes)).toEqual([
      'release/r1',
      'maintenance/dependencies',
      'ticket/a',
      'ticket/b',
      'main',
    ]);
    expect(boxes.map((box) => box.hashes.length)).toEqual([23, 25, 1, 1, 0]);
    expect(boxes[0].hashes.slice(0, 2)).toEqual(['f23', 'f22']);
    expect(boxes[1].hashes.slice(0, 2)).toEqual(['b25', 'b24']);
    expect(notYetFolded.size).toBe(0);
    expect(boxes.some((box) => box.pending)).toBe(false);
  });

  it('says a tip pushed after the newest fold is not yet folded', () => {
    const { boxes, notYetFolded } = branchBoxes({
      commits: [{ hash: 'b26', parents: ['b25'], fold: false }, ...dd113f4c()],
      mergedSha: 'f23',
      backingBranch: 'release/r1',
      sources: SOURCES.map((s) => (s.tipSha === 'b25' ? { ...s, tipSha: 'b26' } : s)),
    });
    expect([...notYetFolded]).toEqual(['b26']);
    expect(labels(boxes.filter((box) => box.pending))).toEqual(['maintenance/dependencies']);
  });

  it('gives a commit two equal sources reach to the earlier one, neither inside the other', () => {
    const { boxes } = branchBoxes({
      commits: [
        { hash: 'f', parents: ['x', 'y'], fold: true },
        { hash: 'x', parents: ['shared'], fold: false },
        { hash: 'y', parents: ['shared'], fold: false },
        { hash: 'shared', parents: [], fold: false },
      ],
      mergedSha: 'f',
      backingBranch: 'release/r3',
      sources: [
        { name: 'first', tipSha: 'x' },
        { name: 'second', tipSha: 'y' },
      ],
    });
    expect(boxes.map((box) => box.hashes)).toEqual([['f'], ['x', 'shared'], ['y']]);
    expect(boxes.some((box) => box.into)).toBe(false);
  });

  it('leaves a branch merged into another its commits, and says into which', () => {
    // ticket/one (1 commit) is merged into ticket/five by m, after f1; ticket/three stands alone.
    const { boxes } = branchBoxes({
      commits: [
        { hash: 'fold', parents: ['base', 't3', 'f4'], fold: true },
        { hash: 'f4', parents: ['f3'], fold: false },
        { hash: 'f3', parents: ['m'], fold: false },
        { hash: 'm', parents: ['f1', 'o1'], fold: false },
        { hash: 'f1', parents: ['f0'], fold: false },
        { hash: 'o1', parents: ['base'], fold: false },
        { hash: 'f0', parents: ['base'], fold: false },
        { hash: 't3', parents: ['t2'], fold: false },
        { hash: 't2', parents: ['t1'], fold: false },
        { hash: 't1', parents: ['base'], fold: false },
      ],
      mergedSha: 'fold',
      backingBranch: 'rel/r1',
      sources: [
        { name: 'main', tipSha: 'base' },
        { name: 'ticket/three', tipSha: 't3' },
        { name: 'ticket/five', tipSha: 'f4' },
        { name: 'ticket/one', tipSha: 'o1' },
      ],
    });
    expect(boxes.map(({ label, hashes, into }) => [label, hashes, into])).toEqual([
      ['rel/r1', ['fold'], undefined],
      ['ticket/three', ['t3', 't2', 't1'], undefined],
      ['ticket/five', ['f4', 'f3', 'm', 'f1', 'f0'], undefined],
      ['ticket/one', ['o1'], 'ticket/five'],
      ['main', [], undefined],
    ]);
  });

  it('keeps what the platform added in the backing branch’s box, as qlana-rr-139 was folded', () => {
    // The fold's head is an automation's commit on top of the merge, not the merge.
    const { boxes, notYetFolded } = branchBoxes({
      commits: [
        { hash: 'bump', parents: ['merge'], fold: false },
        { hash: 'merge', parents: ['base', 't2'], fold: false },
        { hash: 't2', parents: ['t1'], fold: false },
        { hash: 't1', parents: ['older'], fold: false },
      ],
      mergedSha: 'bump',
      backingBranch: 'rel/r2/fold',
      sources: [
        { name: 'main', tipSha: 'base' },
        { name: 'ticket/a', tipSha: 't2' },
      ],
    });
    expect(boxes.map(({ label, hashes, folds }) => [label, hashes, !!folds])).toEqual([
      ['rel/r2/fold', ['bump', 'merge'], false],
      ['ticket/a', ['t2', 't1'], false],
      ['main', [], false],
    ]);
    expect(notYetFolded.size).toBe(0);
  });
});

describe('unsorted boxes', () => {
  it('keeps the commits in the backing branch’s box, and every source without any', () => {
    const { boxes } = unsortedBoxes({
      commits: [{ hash: 'a' }, { hash: 'b' }],
      backingBranch: 'release/r1',
      sources: [{ name: 'main' }, { name: 'maintenance/dependencies' }],
    });
    expect(boxes.map((box) => [box.label, box.hashes.length])).toEqual([
      ['release/r1', 2],
      ['main', 0],
      ['maintenance/dependencies', 0],
    ]);
  });
});
