import { ideaTree } from './idea-tree';

/** An idea with an id, an enabler, and whether the page shows it. */
interface Idea {
  readonly id: string;
  readonly enabledBy?: string | null;
  readonly hidden?: boolean;
}

const all = () => true;
const unhidden = (idea: Idea) => !idea.hidden;

/** The tree as ids: each root, `(dimmed)` where it is, with its children's ids. */
function drawn(ideas: readonly Idea[], shown: (idea: Idea) => boolean = all) {
  return ideaTree(ideas, shown).map(
    (root) =>
      `${root.idea.id}${root.dimmed ? ' (dimmed)' : ''}: ${root.children.map((c) => c.id).join(' ')}`,
  );
}

/** The Ideas page's tree (qits-2820): enabled ideas under their enabler, at most two levels. */
describe('ideaTree', () => {
  it('puts each enabled idea under its enabler, and the rest are roots', () => {
    expect(
      drawn([
        { id: 'dns' },
        { id: 'certs' },
        { id: 'wireguard' },
        { id: 'tls', enabledBy: 'wireguard' },
        { id: 'rollout', enabledBy: 'certs' },
      ]),
    ).toEqual(['dns: ', 'certs: rollout', 'wireguard: tls']);
  });

  it('keeps the order given for the roots and for the children under each', () => {
    expect(
      drawn([
        { id: 'b', enabledBy: 'root' },
        { id: 'other' },
        { id: 'a', enabledBy: 'root' },
        { id: 'root' },
      ]),
    ).toEqual(['other: ', 'root: b a']);
  });

  it('makes an idea whose enabler is not listed, or names itself, a root', () => {
    expect(
      drawn([
        { id: 'orphan', enabledBy: 'gone' },
        { id: 'self', enabledBy: 'self' },
        { id: 'none', enabledBy: null },
      ]),
    ).toEqual(['orphan: ', 'self: ', 'none: ']);
  });

  it('never grows a third level: an idea under a child is a root', () => {
    expect(
      drawn([{ id: 'top' }, { id: 'mid', enabledBy: 'top' }, { id: 'low', enabledBy: 'mid' }]),
    ).toEqual(['top: mid', 'low: ']);
  });

  it('leaves out hidden children, and keeps a shown root without its hidden ones', () => {
    expect(
      drawn(
        [
          { id: 'root' },
          { id: 'kept', enabledBy: 'root' },
          { id: 'gone', enabledBy: 'root', hidden: true },
        ],
        unhidden,
      ),
    ).toEqual(['root: kept']);
  });

  it('keeps a hidden parent, dimmed, for a shown child, and drops one with none', () => {
    expect(
      drawn(
        [
          { id: 'parent', hidden: true },
          { id: 'child', enabledBy: 'parent' },
          { id: 'alone', hidden: true },
          { id: 'empty', hidden: true },
          { id: 'hiddenChild', enabledBy: 'empty', hidden: true },
        ],
        unhidden,
      ),
    ).toEqual(['parent (dimmed): child']);
  });
});
