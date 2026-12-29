import { inject, Injectable, signal } from '@angular/core';
import { qitsMutation } from '@qits/angular';
import {
  reorderAnchor,
  type ReorderAnchor,
  type ReorderIndexMove,
} from '$core/reorder/reorder-anchor';
import { SelectedWork } from './selected-work';
import { projectOf } from './work-ids';
import type { WorkNode } from './work-tree';
import { reprioritizeParams, workWriteRunRefusal } from './work-writes';
import { REPRIORITIZE_WORK } from './work-writes.operations';

/**
 * Prioritising work by dragging it (qits-753): in the Backlog, the roots, an epic's features and a
 * feature's tasks are each a list of their own; on the board, the top-level epics and tickets.
 */

/** A list's move: the item's index among the list's drawn items before it, and after it. */
export type WorkMove = ReorderIndexMove;

/** The shared index-to-anchor translation, here for the work lists' callers. */
export { reorderAnchor };

/**
 * Whether `node` can be dragged: an item of the list's own phase (not context) that is still open
 * (qits-projects refuses a priority on a DONE or DROPPED item).
 */
export function movable(node: WorkNode): boolean {
  const status = node.entry.status;
  return !node.context && status !== 'DONE' && status !== 'DROPPED';
}

/**
 * Where the item moved in `move` sits among `nodes` after it, as the service takes it: directly above
 * or below the item next to it that is **of its own project**, the only ones it is ranked among
 * (qits-5892: a merged list holds several projects' items). None, and so no such drop is offered,
 * where both neighbours are of another project, or when the project's own order stays as it is.
 */
export function workAnchor(nodes: readonly WorkNode[], move: WorkMove): ReorderAnchor | undefined {
  const project = projectOf(nodes[move.from]?.entry);
  const own = new Set(
    nodes.flatMap(({ entry }) =>
      entry.qualifiedId && projectOf(entry) === project ? [entry.qualifiedId] : [],
    ),
  );
  const ids = nodes.map((node) => node.entry.qualifiedId ?? '');
  // The same order of the project's own items is no move.
  if (!reorderAnchor(ids, move, (id) => own.has(id))) return undefined;
  const others = ids.filter((_, index) => index !== move.from);
  const [above, below] = [others[move.to - 1], others[move.to]];
  if (own.has(below)) return { above: below };
  return own.has(above) ? { below: above } : undefined;
}

/**
 * The drops of the work's reorder lists, through `qitsMutation(REPRIORITIZE_WORK)`
 * (`reprioritizeWork`, qits-2146): the service renumbers, and its answered priorities go into the
 * work read at once (`SelectedWork.putPriorities`), so the item stays where it was
 * dropped; a refusal (400 for an anchor that is no open sibling, 409 for a DONE or DROPPED item)
 * reads the work again (`SelectedWork.reload`), so the item goes back, and is kept in `refusal` for
 * the page to show. One for the app, so a refusal from any list (the roots', an epic's features', a
 * feature's tasks') shows in one place.
 *
 * Staleness (qits-1270): no event follows a priority change, so the drop's own answer is the update.
 */
@Injectable({ providedIn: 'root' })
export class WorkReorders {
  private readonly work = inject(SelectedWork);
  private readonly reprioritize = qitsMutation(REPRIORITIZE_WORK);
  private readonly refused = signal<string | undefined>(undefined);

  /** Why the last drop was refused, in the service's words; gone when the next one starts. */
  readonly refusal = this.refused.asReadonly();

  /** Sends `move` among `nodes` (the list's drawn items, in order) as an anchor; nothing for none. */
  move(nodes: readonly WorkNode[], move: WorkMove): void {
    const moved = nodes[move.from]?.entry.qualifiedId;
    const anchor = workAnchor(nodes, move);
    if (!moved || !anchor) return;
    this.refused.set(undefined);
    this.reprioritize.run(reprioritizeParams(moved, anchor)).then(
      (answer) => this.work.putPriorities(answer?.items ?? []),
      (error: unknown) => {
        this.work.reload();
        this.refused.set(workWriteRunRefusal(error));
      },
    );
  }
}
