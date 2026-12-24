import { withLeaving } from './leaving';
import type { WorkNode } from './work-tree';

/** A bare node: only its qualified id matters here. */
const node = (id: string): WorkNode => ({
  entry: { qualifiedId: id, title: id, archetype: 'EPIC' } as WorkNode['entry'],
  children: [],
  context: false,
  tasks: { verified: 0, total: 0 },
});

const ids = (rows: ReturnType<typeof withLeaving>) =>
  rows.map((row) => `${row.node.entry.qualifiedId}${row.leaving ? '…' : ''}`);

describe('withLeaving', () => {
  it('draws the tree as it is on first sight', () => {
    expect(ids(withLeaving([], [node('a'), node('b')]))).toEqual(['a', 'b']);
  });

  it('keeps a node that left in its place, marked leaving', () => {
    const before = withLeaving([], [node('a'), node('b'), node('c')]);
    expect(ids(withLeaving(before, [node('a'), node('c')]))).toEqual(['a', 'b…', 'c']);
  });

  it('adds new nodes in the tree’s order', () => {
    const before = withLeaving([], [node('a')]);
    expect(ids(withLeaving(before, [node('n'), node('a')]))).toEqual(['n', 'a']);
  });
});
