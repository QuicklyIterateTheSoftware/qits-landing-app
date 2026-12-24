import { ideaTree } from './idea-tree';

/** An idea with an id, an enabler, and whether the page shows it. */
interface Idea {
  readonly qualifiedId: string;
  readonly enabledByQualifiedId?: string | null;
  readonly hidden?: boolean;
}

const all = () => true;
const unhidden = (idea: Idea) => !idea.hidden;

/** The tree as ids: each root, `(dimmed)` where it is, with its children's ids. */
function drawn(ideas: readonly Idea[], shown: (idea: Idea) => boolean = all) {
  return ideaTree(ideas, shown).map(
    (root) =>
      `${root.idea.qualifiedId}${root.dimmed ? ' (dimmed)' : ''}: ${root.children.map((c) => c.qualifiedId).join(' ')}`,
  );
}

/** The Ideas page's tree (qits-2820): enabled ideas under their enabler, at most two levels. */
describe('ideaTree', () => {
  it('puts each enabled idea under its enabler, and the rest are roots', () => {
    expect(
      drawn([
        { qualifiedId: 'dns' },
        { qualifiedId: 'certs' },
        { qualifiedId: 'wireguard' },
        { qualifiedId: 'tls', enabledByQualifiedId: 'wireguard' },
        { qualifiedId: 'rollout', enabledByQualifiedId: 'certs' },
      ]),
    ).toEqual(['dns: ', 'certs: rollout', 'wireguard: tls']);
  });

  it('keeps the order given for the roots and for the children under each', () => {
    expect(
      drawn([
        { qualifiedId: 'b', enabledByQualifiedId: 'root' },
        { qualifiedId: 'other' },
        { qualifiedId: 'a', enabledByQualifiedId: 'root' },
        { qualifiedId: 'root' },
      ]),
    ).toEqual(['other: ', 'root: b a']);
  });

  it('makes an idea whose enabler is not listed, or names itself, a root', () => {
    expect(
      drawn([
        { qualifiedId: 'orphan', enabledByQualifiedId: 'gone' },
        { qualifiedId: 'self', enabledByQualifiedId: 'self' },
        { qualifiedId: 'none', enabledByQualifiedId: null },
      ]),
    ).toEqual(['orphan: ', 'self: ', 'none: ']);
  });

  it('never grows a third level: an idea under a child is a root', () => {
    expect(
      drawn([
        { qualifiedId: 'top' },
        { qualifiedId: 'mid', enabledByQualifiedId: 'top' },
        { qualifiedId: 'low', enabledByQualifiedId: 'mid' },
      ]),
    ).toEqual(['top: mid', 'low: ']);
  });

  it('tells an enabler from one whose logical id only starts with it', () => {
    expect(
      drawn([
        { qualifiedId: 'my-app-i-1' },
        { qualifiedId: 'my-app-i-12' },
        { qualifiedId: 'my-app-i-3', enabledByQualifiedId: 'my-app-i-12' },
      ]),
    ).toEqual(['my-app-i-1: ', 'my-app-i-12: my-app-i-3']);
  });

  it('leaves out hidden children, and keeps a shown root without its hidden ones', () => {
    expect(
      drawn(
        [
          { qualifiedId: 'root' },
          { qualifiedId: 'kept', enabledByQualifiedId: 'root' },
          { qualifiedId: 'gone', enabledByQualifiedId: 'root', hidden: true },
        ],
        unhidden,
      ),
    ).toEqual(['root: kept']);
  });

  it('keeps a hidden parent, dimmed, for a shown child, and drops one with none', () => {
    expect(
      drawn(
        [
          { qualifiedId: 'parent', hidden: true },
          { qualifiedId: 'child', enabledByQualifiedId: 'parent' },
          { qualifiedId: 'alone', hidden: true },
          { qualifiedId: 'empty', hidden: true },
          { qualifiedId: 'hiddenChild', enabledByQualifiedId: 'empty', hidden: true },
        ],
        unhidden,
      ),
    ).toEqual(['parent (dimmed): child']);
  });
});
