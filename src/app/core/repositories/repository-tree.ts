import type { RepositoryEntry, WrapperView } from './repository-records.consumes';
import { wrapperEntry } from './wrapper-commits';

/** A repository at its place in the tree. */
export interface RepositoryNode {
  readonly kind: 'repository';
  readonly entry: RepositoryEntry;
}

/** A directory of the wrapper, e.g. `components` or `components/contract`. */
export interface FolderNode {
  readonly kind: 'folder';
  /** The directory's own name, its last path segment. */
  readonly name: string;
  /** The whole path from the wrapper's root, e.g. `components/contract`. */
  readonly path: string;
  readonly children: readonly TreeNode[];
}

export type TreeNode = FolderNode | RepositoryNode;

/** A project's repositories laid out the way its wrapper checks them out. */
export interface RepositoryTree {
  /** The wrapper itself (the PROJECT repository), shown at the top. */
  readonly wrapper?: RepositoryEntry;
  /** The wrapper's directories and the repositories mounted in them, by path. */
  readonly nodes: readonly TreeNode[];
  /** Repositories of the project the wrapper does not mount (undeclared). */
  readonly other: readonly RepositoryEntry[];
}

interface MutableFolder {
  name: string;
  path: string;
  folders: Map<string, MutableFolder>;
  repositories: RepositoryEntry[];
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
const repositoryName = (entry: RepositoryEntry) => entry.repository?.name ?? '';

function freeze(folder: MutableFolder): TreeNode[] {
  const folders = [...folder.folders.values()].sort(byName).map((child): FolderNode => ({
    kind: 'folder',
    name: child.name,
    path: child.path,
    children: freeze(child),
  }));
  const repositories = [...folder.repositories]
    .sort((a, b) => repositoryName(a).localeCompare(repositoryName(b)))
    .map((entry): RepositoryNode => ({ kind: 'repository', entry }));
  return [...folders, ...repositories];
}

/**
 * Places each repository where the wrapper mounts it: a wrapper entry's path
 * (`components/<component>/<name>`) names the directories above it, so the result reads like the
 * wrapper's checkout. Directories come first, then repositories, each sorted by name.
 *
 * The wrapper repository itself goes on top; a repository the wrapper does not mount goes into
 * `other`. Both lists are one project's, so an entry is matched to a wrapper entry by its
 * repository's name (`repositoryName`, never the `name` `.gitmodules` gives the entry; qits-4946). A
 * repository without a name is in `other`.
 */
export function repositoryTree(
  entries: readonly RepositoryEntry[],
  wrapper: WrapperView | undefined,
): RepositoryTree {
  const byRepositoryName = new Map<string, RepositoryEntry>();
  for (const entry of entries) {
    const name = entry.repository?.name;
    if (name) byRepositoryName.set(name, entry);
  }
  const root: MutableFolder = { name: '', path: '', folders: new Map(), repositories: [] };
  const placed = new Set<RepositoryEntry>();
  for (const mount of wrapper?.entries ?? []) {
    const name = mount.repositoryName;
    const entry = name ? byRepositoryName.get(name) : undefined;
    if (!entry || !mount.path) continue;
    const segments = mount.path.split('/').filter((segment) => segment.length > 0);
    let folder = root;
    for (const segment of segments.slice(0, -1)) {
      const path = folder.path ? `${folder.path}/${segment}` : segment;
      let next = folder.folders.get(segment);
      if (!next) {
        next = { name: segment, path, folders: new Map(), repositories: [] };
        folder.folders.set(segment, next);
      }
      folder = next;
    }
    folder.repositories.push(entry);
    placed.add(entry);
  }
  const top = wrapperEntry(entries, wrapper);
  const other = entries
    .filter((entry) => entry !== top && !placed.has(entry))
    .sort((a, b) => repositoryName(a).localeCompare(repositoryName(b)));
  return {
    wrapper: top,
    nodes: freeze(root),
    other,
  };
}
