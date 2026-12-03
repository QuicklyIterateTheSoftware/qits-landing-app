import type { FileTreeRow } from '$ui/components/file-tree/file-tree';

/**
 * The Code page's tree, as pure functions (qits-3051, ported from qits-githost-frontend's
 * `code/tree-model.ts`): the tree built from the listing's file paths, the directories implied, and
 * flattened into rows with single-child directory chains folded into one row.
 */

/** What a node is. No `lazy` here: every directory's contents are already in hand. */
export type NodeKind = 'file' | 'dir';

/** One node of the committed tree, as this app models it. */
export interface TreeNode {
  readonly kind: NodeKind;
  /** Repository-root-relative. The empty string is the tree root, which is never rendered. */
  readonly path: string;
  /** The last segment, which is what a row shows. */
  readonly name: string;
  readonly children: readonly TreeNode[];
}

/**
 * One drawn row (`ui-file-tree`'s), with `chain`: every directory path the row stands for,
 * deepest last. Toggling a folded row writes all of them, so its ancestors stay open if the chain
 * splits later.
 */
export interface TreeRow extends FileTreeRow {
  readonly chain: readonly string[];
}

/**
 * Build the tree from the listing's blob paths. Directories are implied by the paths and created
 * on the way down — the same trick the workspaces root listing uses, and what makes the eager
 * `GET …/tree` answer enough on its own.
 */
export function buildTree(paths: readonly string[]): TreeNode {
  const draft = newDraft('dir', '', '');
  for (const path of paths) {
    addFile(draft, path);
  }
  return freeze(draft);
}

/**
 * The rows to render, in order: closed directories are not descended into, and a run of
 * single-child directories folds into one `src / main / java` row.
 */
export function flatten(root: TreeNode, expanded: ReadonlySet<string>): readonly TreeRow[] {
  const rows: TreeRow[] = [];
  const walk = (parent: TreeNode, depth: number): void => {
    for (const child of parent.children) {
      if (child.kind === 'file') {
        rows.push({ ...row(child), prefix: [], chain: [], depth, open: false });
        continue;
      }
      const chain = foldChain(child);
      const tail = chain[chain.length - 1];
      const open = expanded.has(tail.path);
      rows.push({
        ...row(tail),
        prefix: chain.slice(0, -1).map((node) => node.name),
        chain: chain.map((node) => node.path),
        depth,
        open,
      });
      if (open) {
        walk(tail, depth + 1);
      }
    }
  };
  walk(root, 0);
  return rows;
}

/** Every ancestor directory path of `path`, shallowest first — what opening a deep link expands. */
export function ancestorDirs(path: string): readonly string[] {
  const segments = path.split('/').filter((segment) => segment !== '');
  return segments.slice(0, -1).map((_, at) => segments.slice(0, at + 1).join('/'));
}

// ---- the mechanics ------------------------------------------------------------------------------

function row(node: TreeNode): Pick<TreeRow, 'path' | 'name' | 'dir'> {
  return { path: node.path, name: node.name, dir: node.kind === 'dir' };
}

interface Draft {
  kind: NodeKind;
  path: string;
  name: string;
  children: Map<string, Draft>;
}

function newDraft(kind: NodeKind, path: string, name: string): Draft {
  return { kind, path, name, children: new Map() };
}

function addFile(root: Draft, path: string): void {
  const segments = path.split('/').filter((segment) => segment !== '');
  if (segments.length === 0) {
    return;
  }
  let node = root;
  for (let at = 0; at < segments.length - 1; at += 1) {
    node = childDraft(node, segments[at]);
  }
  const name = segments[segments.length - 1];
  if (node.children.has(name)) {
    // A directory already stands here (an earlier path implied it). A file cannot replace it.
    return;
  }
  node.children.set(name, newDraft('file', joinPath(node.path, name), name));
}

function childDraft(parent: Draft, name: string): Draft {
  const existing = parent.children.get(name);
  if (existing) {
    return existing;
  }
  const made = newDraft('dir', joinPath(parent.path, name), name);
  parent.children.set(name, made);
  return made;
}

/** Directories before files, then by name — the order every file browser has. */
function freeze(draft: Draft): TreeNode {
  const children = [...draft.children.values()]
    .map(freeze)
    .sort(
      (left, right) => rankOf(left) - rankOf(right) || left.name.localeCompare(right.name, 'en'),
    );
  return { kind: draft.kind, path: draft.path, name: draft.name, children };
}

function rankOf(node: TreeNode): number {
  return node.kind === 'file' ? 1 : 0;
}

/** Fold a run of single-child directories into one row. */
function foldChain(head: TreeNode): readonly TreeNode[] {
  const chain: TreeNode[] = [head];
  let node = head;
  for (;;) {
    const only = node.children.length === 1 ? node.children[0] : null;
    if (!only || only.kind !== 'dir') {
      return chain;
    }
    chain.push(only);
    node = only;
  }
}

function joinPath(parent: string, name: string): string {
  return parent === '' ? name : `${parent}/${name}`;
}
