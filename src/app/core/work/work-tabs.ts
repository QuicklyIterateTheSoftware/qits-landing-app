import type { WorkGraph } from './work-tree';

/** One page of the work section, below `/projects/<slug>/work`. */
export interface WorkTab {
  /** The URL segment after `work/`. */
  readonly segment: string;
  readonly label: string;
  /** The number the tab shows once the work is loaded; a tab without one shows none. */
  readonly count?: (graph: WorkGraph) => number;
  /**
   * The count needs the closed items, which the work holds only while a page wants them
   * (`SelectedWork.holdsClosed`, qits-5108): shown then only, else none.
   */
  readonly countsClosed?: boolean;
}

/**
 * The work section's pages: the phases in the order work moves through them: the backlog, the
 * schedule, the board, the acceptance list and the archive. Then the work whose holder is gone
 * (qits-5036), which is no phase; it has a read of its own, so no count. `/work` itself opens
 * In Progress.
 */
export const WORK_TABS: readonly WorkTab[] = [
  { segment: 'refinement', label: 'Refinement', count: (graph) => graph.count('backlog') },
  {
    segment: 'schedule',
    label: 'Schedule',
    // Both of the page's lists: REFINED to schedule, READY_FOR_DEV scheduled and not started.
    count: (graph) => {
      const { toSchedule, scheduled } = graph.scheduling();
      return toSchedule.length + scheduled.length;
    },
  },
  { segment: 'in-progress', label: 'In Progress', count: (graph) => graph.count('board') },
  { segment: 'acceptance', label: 'Acceptance', count: (graph) => graph.count('acceptance') },
  {
    segment: 'archive',
    label: 'Archive',
    count: (graph) => graph.count('archive'),
    countsClosed: true,
  },
  { segment: 'orphaned', label: 'Orphaned' },
];

/**
 * The segment below `work/` that holds one item's page: `work/detail/<qualified id>`. A segment
 * of its own, so an item's id can never be taken for a tab.
 */
export const WORK_DETAIL = 'detail';
