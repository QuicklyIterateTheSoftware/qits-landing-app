/**
 * The Ideas page's tree (qits-2820): each idea under the idea its
 * `enabledByQualifiedId` names.
 *
 * qits-projects refuses an enabler that is itself enabled, so the tree is two levels at most: the
 * roots, and their children. An idea whose enabler is not in the list, or which names itself, is a
 * root. An idea whose enabler is itself a child (which the service does not let happen) is a root
 * too, so the tree never grows a third level.
 *
 * Which ideas are shown is the page's to say (`shown`: its status filter and Show archived). The
 * tree applies it to every idea, so the same ideas are shown as in the flat list. A shown child
 * keeps its place under its parent even when the parent is not shown: the parent is then in the
 * tree too, `dimmed`, as the context the child is read in. A root that is not shown and has no
 * shown child is left out.
 */

/** What the tree reads of an idea. */
interface TreeIdea {
  readonly qualifiedId?: string | null;
  readonly enabledByQualifiedId?: string | null;
}

/** One root of the tree, with its shown children. */
export interface IdeaTreeRoot<T> {
  readonly idea: T;
  /** Whether the root is here only for its children: it is not shown itself. */
  readonly dimmed: boolean;
  readonly children: readonly T[];
}

/**
 * The roots of `ideas`, in the order given, each with its shown children in the order given. The
 * order is the caller's (rank order on the page), so roots keep it and children follow it under
 * their parent.
 */
export function ideaTree<T extends TreeIdea>(
  ideas: readonly T[],
  shown: (idea: T) => boolean,
): IdeaTreeRoot<T>[] {
  const ids = new Set(ideas.map((idea) => idea.qualifiedId));
  /** The enabler an idea names among the listed ideas; none for itself or an absent one. */
  const enabler = (idea: T) =>
    idea.enabledByQualifiedId &&
    idea.enabledByQualifiedId !== idea.qualifiedId &&
    ids.has(idea.enabledByQualifiedId)
      ? idea.enabledByQualifiedId
      : undefined;
  const enablers = new Map(ideas.map((idea) => [idea.qualifiedId, enabler(idea)]));
  // A child is an idea whose enabler is listed and is not a child itself.
  const parentOf = (idea: T) => {
    const parent = enablers.get(idea.qualifiedId);
    return parent && !enablers.get(parent) ? parent : undefined;
  };

  const children = new Map<string, T[]>();
  for (const idea of ideas) {
    const parent = parentOf(idea);
    if (parent && shown(idea)) children.set(parent, [...(children.get(parent) ?? []), idea]);
  }

  return ideas
    .filter((idea) => !parentOf(idea))
    .map((idea) => ({
      idea,
      dimmed: !shown(idea),
      children: children.get(idea.qualifiedId ?? '') ?? [],
    }))
    .filter((root) => !root.dimmed || root.children.length > 0);
}
