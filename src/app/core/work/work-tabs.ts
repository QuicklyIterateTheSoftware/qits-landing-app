import type { WorkEntry } from './work.consumes';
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
 * (qits-5036), and the workers with the queue that gives them work, of every project (qits-5552):
 * neither is a phase, and each has reads of its own, so no count. `/work` itself opens In Progress.
 */
export const WORK_TABS: readonly WorkTab[] = [
  { segment: 'refinement', label: 'Refinement', count: (graph) => graph.count('backlog') },
  {
    segment: 'schedule',
    label: 'Schedule',
    // All of the page's lists: to schedule, scheduled and not started, started and held by nobody.
    count: (graph) => {
      const { toSchedule, scheduled, unheld } = graph.scheduling();
      return toSchedule.length + scheduled.length + unheld.length;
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
  { segment: 'workers', label: 'Workers' },
];

/** What a tab draws beside the work's own phases. */
export interface DrawnOptions {
  /** In Progress draws each epic with a board of its own, and Acceptance leaves those out. */
  readonly epicBoards: boolean;
  /** The items agents are on: In Progress draws them whatever their status. */
  readonly agentItems: ReadonlySet<string>;
}

/**
 * The epics and tickets the tab `segment` draws, itself or a piece of theirs (qits-5519): who holds
 * them is whom that tab's filter offers.
 */
export function drawnOn(
  segment: string | undefined,
  graph: WorkGraph,
  { epicBoards, agentItems }: DrawnOptions,
): readonly WorkEntry[] {
  switch (segment) {
    case 'refinement':
      return graph.tree('backlog').map((node) => node.entry);
    case 'schedule': {
      const { toSchedule, scheduled, unheld } = graph.scheduling();
      return [...toSchedule, ...scheduled, ...unheld];
    }
    case 'in-progress':
      return [
        ...graph.tree('board'),
        ...graph.treeOf(agentItems, ['backlog', 'schedule', 'acceptance', 'archive']),
      ].map((node) => node.entry);
    case 'acceptance':
      return graph.tree('acceptance', { withoutEpicBoards: epicBoards }).map((node) => node.entry);
    case 'archive':
      return graph.tree('archive').map((node) => node.entry);
    default:
      return [];
  }
}

/**
 * The segment below `work/` that holds one item's page: `work/detail/<qualified id>`. A segment
 * of its own, so an item's id can never be taken for a tab.
 */
export const WORK_DETAIL = 'detail';
