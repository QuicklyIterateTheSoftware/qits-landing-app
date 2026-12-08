import { githostGoldenMaster } from '../../../testing/golden-masters';
import { repositoryTree, type TreeNode } from './repository-tree';

/** qits-githost's rows of a project with a wrapper: it mounts qits-ci-service, not contract-old-service. */
const WRAPPER = 'a project with a wrapper repository';
/** qits-githost's rows of a project without a wrapper. */
const ROWS = 'a project with repository rows';
const recorded = (state: string) => githostGoldenMaster(state, 'listProjectRepositoryRecords');

/** The tree as text: `dir/` for a directory, the name for a repository, indented by depth. */
function outline(nodes: readonly TreeNode[], depth = 0): string[] {
  return nodes.flatMap((node) =>
    node.kind === 'folder'
      ? [`${'  '.repeat(depth)}${node.name}/`, ...outline(node.children, depth + 1)]
      : [`${'  '.repeat(depth)}${node.entry.repository?.name}`],
  );
}

describe('repositoryTree', () => {
  it('lays the repositories out the way the wrapper mounts them, the wrapper on top', () => {
    const answer = recorded(WRAPPER);
    const tree = repositoryTree(answer.entries, answer.wrapper);
    expect(tree.wrapper?.repository?.archetype).toBe('PROJECT');
    expect(tree.wrapper?.repository?.name).toBe('contract-qits');
    expect(outline(tree.nodes)).toEqual(['components/', '  qits-ci/', '    qits-ci-service']);
  });

  it('puts a repository the wrapper does not mount into other', () => {
    const answer = recorded(WRAPPER);
    const tree = repositoryTree(answer.entries, answer.wrapper);
    expect(tree.other.map((entry) => entry.repository?.name)).toEqual(['contract-old-service']);
  });

  it('without a wrapper, every repository is other', () => {
    const answer = recorded(ROWS);
    expect(answer.wrapper).toBeNull();
    const tree = repositoryTree(answer.entries, answer.wrapper ?? undefined);
    expect(tree.wrapper).toBeUndefined();
    expect(tree.nodes).toEqual([]);
    expect(tree.other).toHaveLength(answer.entries.length);
  });
});
