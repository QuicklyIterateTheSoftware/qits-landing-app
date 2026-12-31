import {
  reorderAnchor,
  type ReorderAnchor,
  type ReorderIndexMove,
} from '$core/reorder/reorder-anchor';
import { projectOfIdeaEntry } from './idea-ids';

/**
 * The ideas' order (qits-1791), qits-projects' rule: `priority` highest first, an idea nobody
 * ranked (null) after every ranked one, then oldest first. The service answers `listIdeas` in this
 * order; the store sorts again after a drop writes new priorities into the cached list. The age is
 * not read: the sort is stable, so equal priorities (and two unranked ideas) keep the order the
 * service answered them in, which is oldest first.
 */

/** What the order reads of an idea. */
interface Ranked {
  readonly priority?: number | null;
}

/** Ideas in rank order: `priority` descending, null after every number; ties stay as they are. */
export function byIdeaRank(a: Ranked, b: Ranked): number {
  const x = a.priority ?? undefined;
  const y = b.priority ?? undefined;
  if (x !== undefined && y !== undefined) return y - x;
  if (x !== undefined) return -1;
  if (y !== undefined) return 1;
  return 0;
}

/** `ideas` in rank order, as a new array; equal ranks keep their order (a stable sort). */
export function inIdeaRank<T extends Ranked>(ideas: readonly T[]): T[] {
  return [...ideas].sort(byIdeaRank);
}

/**
 * Whether an idea can be ranked (dragged): neither archived nor DONE. qits-projects refuses a
 * priority on any other idea (409), and an anchor naming one (400).
 */
export function rankableIdea(idea: {
  readonly archived?: boolean;
  readonly status?: string;
}): boolean {
  return !idea.archived && idea.status !== 'DONE';
}

/** What `ideaAnchor` reads of each shown idea. */
export interface RankableIdea {
  readonly qualifiedId?: string | null;
  readonly projectSlug?: string | null;
  readonly archived?: boolean;
  readonly status?: string;
}

/**
 * Where the idea moved in `move` sits among `ideas` after it, as the service takes it: directly
 * above or below the rankable idea next to it that is **of its own project**, the only ones it is
 * ranked among (qits-6072: a merged list holds several projects' ideas). None, and so no such drop
 * is offered, for an unrankable idea, where both immediate neighbours are unrankable or of another
 * project, or when the project's own rankable order stays as it is.
 */
export function ideaAnchor(
  ideas: readonly RankableIdea[],
  move: ReorderIndexMove,
): ReorderAnchor | undefined {
  const moved = ideas[move.from];
  if (!moved || !rankableIdea(moved)) return undefined;
  const project = projectOfIdeaEntry(moved);
  const own = new Set(
    ideas.flatMap((idea) =>
      idea.qualifiedId && rankableIdea(idea) && projectOfIdeaEntry(idea) === project
        ? [idea.qualifiedId]
        : [],
    ),
  );
  const ids = ideas.map((idea) => idea.qualifiedId ?? '');
  // The same order of the project's own rankable ideas is no move.
  if (!reorderAnchor(ids, move, (id) => own.has(id))) return undefined;
  const others = ids.filter((_, index) => index !== move.from);
  const [above, below] = [others[move.to - 1], others[move.to]];
  if (own.has(below)) return { above: below };
  return own.has(above) ? { below: above } : undefined;
}
