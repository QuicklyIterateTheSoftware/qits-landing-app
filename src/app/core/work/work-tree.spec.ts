import type { WorkEntry } from './work.consumes';
import {
  byNumber,
  byPriority,
  taskDistribution,
  WorkGraph,
  withoutHidden,
  type WorkNode,
} from './work-tree';

/**
 * The tree and its columns, on inline entries: this is a pure function of entries. (The pages'
 * specs use qits-projects' golden masters.)
 */
/**
 * Each entry's qualified id is numbered in the order the entries are made: the list's order. The
 * tests name an entry, and a parent, by its title.
 */
let made = 0;
const ids = new Map<string, string>();
const entry = (
  title: string,
  archetype: string,
  status?: string,
  parent?: string,
  more: Partial<WorkEntry> = {},
): WorkEntry => {
  const qualifiedId = `qits-${++made}`;
  ids.set(title, qualifiedId);
  return {
    qualifiedId,
    title,
    archetype: archetype as WorkEntry['archetype'],
    status: status as WorkEntry['status'],
    parentQualifiedId: parent && (ids.get(parent) ?? parent),
    // Board tests construct held roots by default; pass `{ assignee: null }` (or use `unassigned`)
    // for unassigned work (qits-6079).
    ...(archetype === 'EPIC' || archetype === 'TICKET' ? { assignee: 'dana' } : {}),
    ...more,
  } as WorkEntry;
};
const unassigned = (title: string, archetype: string, status?: string, parent?: string) =>
  entry(title, archetype, status, parent, { assignee: null });

/** `node` and its descendants as `title@column` (on the board) or `title`, context marked `~`. */
function shape(node: WorkNode): string {
  const own = `${node.context ? '~' : ''}${node.entry.title}${node.column === undefined ? '' : `@${node.column}`}`;
  return node.children.length ? `${own}(${node.children.map(shape).join(' ')})` : own;
}

describe('WorkGraph', () => {
  it('keeps an issue off every work list: the Desk page shows it', () => {
    const graph = new WorkGraph([entry('issue', 'ISSUE', 'OPEN')]);
    expect(graph.tree('backlog')).toEqual([]);
    expect(graph.tree('board')).toEqual([]);
    expect(graph.scheduling().toSchedule).toEqual([]);
    expect(graph.count('backlog')).toBe(0);
  });

  it('draws a retired campaign nowhere, its former members as plain work (epic qits-1899)', () => {
    const graph = new WorkGraph([
      entry('campaign', 'CAMPAIGN', 'DONE'),
      entry('member', 'TICKET', 'DONE'),
    ]);
    expect(graph.tree('archive').map(shape)).toEqual(['member']);
    expect(graph.count('archive')).toBe(1);
  });

  // An IMPLEMENTING epic: one implemented feature (one of its tasks implemented, one started), one
  // scheduled feature, not started. Features and tasks hold their own status (qits-763).
  const epic = [
    entry('epic', 'EPIC', 'IMPLEMENTING'),
    entry('shipped', 'FEATURE', 'IMPLEMENTED', 'epic'),
    entry('t1', 'TASK', 'IMPLEMENTED', 'shipped'),
    entry('t2', 'TASK', 'IMPLEMENTING', 'shipped'),
    entry('open', 'FEATURE', 'READY_FOR_DEV', 'epic'),
    entry('t3', 'TASK', 'READY_FOR_DEV', 'open'),
  ];
  const withStatus = (statuses: Record<string, string>) =>
    epic.map((e) =>
      e.title && statuses[e.title] ? { ...e, status: statuses[e.title] as WorkEntry['status'] } : e,
    );
  const withEpic = (status: string) => withStatus({ epic: status });

  it('places features and tasks by their own status', () => {
    const graph = new WorkGraph(epic);
    expect(epic.map((e) => graph.columnOf(e))).toEqual([1, 2, 2, 1, 0, 0]);
  });

  it('gives a feature or a task without a status its epic’s, and an orphan none', () => {
    const bare = epic.map((e) =>
      e.title === 'epic' ? e : ({ ...e, status: undefined } as unknown as WorkEntry),
    );
    const entries = [...bare, entry('lost', 'TASK', undefined, 'gone')];
    const graph = new WorkGraph(entries);
    expect(entries.map((e) => graph.statusOf(e))).toEqual([
      'IMPLEMENTING',
      'IMPLEMENTING',
      'IMPLEMENTING',
      'IMPLEMENTING',
      'IMPLEMENTING',
      'IMPLEMENTING',
      undefined,
    ]);
  });

  it('places work by its status: READY_FOR_DEV, IMPLEMENTING, IMPLEMENTED, VERIFYING', () => {
    const tickets = ['READY_FOR_DEV', 'IMPLEMENTING', 'IMPLEMENTED', 'VERIFYING'].map((status) =>
      entry(status, 'TICKET', status),
    );
    expect(new WorkGraph(tickets).tree('board').map(shape)).toEqual([
      'READY_FOR_DEV@0',
      'IMPLEMENTING@1',
      'IMPLEMENTED@2',
      'VERIFYING@3',
    ]);
  });

  it('partitions every status by root assignment for both epics and tickets (qits-6079)', () => {
    const cases: readonly [
      status: string,
      unassignedPhase: string,
      assignedPhase: string,
      assignedCol: number | undefined,
    ][] = [
      ['REPORTED', 'backlog', 'board', undefined],
      ['REFINED', 'schedule', 'board', undefined],
      ['READY_FOR_DEV', 'schedule', 'board', 0],
      ['IMPLEMENTING', 'schedule', 'board', 1],
      ['IMPLEMENTED', 'schedule', 'board', 2],
      ['VERIFYING', 'schedule', 'board', 3],
      ['VERIFIED', 'acceptance', 'acceptance', undefined],
      ['DONE', 'archive', 'archive', undefined],
      ['DROPPED', 'archive', 'archive', undefined],
      ['SOME_FUTURE_STATUS', 'backlog', 'board', undefined],
    ];
    for (const archetype of ['EPIC', 'TICKET'] as const) {
      for (const [status, freePhase, heldPhase, heldCol] of cases) {
        const freeItem = unassigned(`${archetype}-${status}-free`, archetype, status);
        const heldItem = entry(`${archetype}-${status}-held`, archetype, status);
        const idOnly = entry(`${archetype}-${status}-id`, archetype, status, undefined, {
          assignee: null,
          assigneeType: 'AGENT',
          assigneeId: 'a-1',
        });
        const graph = new WorkGraph([freeItem, heldItem, idOnly]);
        expect(graph.phaseOf(freeItem), `${archetype} ${status} unassigned`).toBe(freePhase);
        expect(graph.columnOf(freeItem), `${archetype} ${status} unassigned col`).toBeUndefined();
        expect(graph.phaseOf(heldItem), `${archetype} ${status} assigned`).toBe(heldPhase);
        expect(graph.columnOf(heldItem), `${archetype} ${status} assigned col`).toBe(heldCol);
        expect(graph.phaseOf(idOnly), `${archetype} ${status} type+id`).toBe(heldPhase);
      }
    }
  });

  it('keeps refiner-assigned items out of In Progress across all statuses and trees, showing REPORTED/REFINED under Refinement (qits-6152)', () => {
    const cases: readonly [status: string, expectedPhase: string][] = [
      ['REPORTED', 'backlog'],
      ['REFINED', 'backlog'],
      ['SOME_FUTURE_STATUS', 'backlog'],
      ['READY_FOR_DEV', 'schedule'],
      ['IMPLEMENTING', 'schedule'],
      ['IMPLEMENTED', 'schedule'],
      ['VERIFYING', 'schedule'],
      ['VERIFIED', 'acceptance'],
      ['DONE', 'archive'],
      ['DROPPED', 'archive'],
    ];
    for (const archetype of ['EPIC', 'TICKET'] as const) {
      for (const [status, expectedPhase] of cases) {
        const nameOnly = entry(`${archetype}-${status}-refiner`, archetype, status, undefined, {
          assignee: 'refiner',
          assigneeType: null,
          assigneeId: null,
        });
        const agentRow = entry(
          `${archetype}-${status}-refiner-agent`,
          archetype,
          status,
          undefined,
          {
            assignee: 'refiner',
            assigneeType: 'AGENT',
            assigneeId: 'a-ref',
          },
        );
        const userSameName = entry(
          `${archetype}-${status}-refiner-user`,
          archetype,
          status,
          undefined,
          {
            assignee: 'refiner',
            assigneeType: 'USER',
            assigneeId: 'u-ref',
          },
        );
        const graph = new WorkGraph([nameOnly, agentRow, userSameName]);
        expect(graph.phaseOf(nameOnly), `${archetype} ${status} refiner name-only`).toBe(
          expectedPhase,
        );
        expect(graph.columnOf(nameOnly)).toBeUndefined();
        expect(graph.phaseOf(agentRow), `${archetype} ${status} refiner agent`).toBe(expectedPhase);
        expect(graph.columnOf(agentRow)).toBeUndefined();
        const userExpected =
          status === 'DONE' || status === 'DROPPED'
            ? 'archive'
            : status === 'VERIFIED'
              ? 'acceptance'
              : 'board';
        expect(graph.phaseOf(userSameName), `${archetype} ${status} refiner USER`).toBe(
          userExpected,
        );
      }
    }

    // End-to-end subtree check: refiner-assigned REPORTED and REFINED epics (with children) and
    // tickets stay in Refinement, never appear in In Progress (board, epicBoards, preDev, count)
    // or Schedule, and move cleanly to READY_FOR_DEV / Schedule once unassigned.
    const refinerEntries = [
      entry('ref-reported-epic', 'EPIC', 'REPORTED', undefined, {
        assignee: 'refiner',
        assigneeType: null,
        assigneeId: null,
      }),
      entry('ref-reported-feature', 'FEATURE', 'REPORTED', 'ref-reported-epic'),
      entry('ref-reported-task', 'TASK', 'REPORTED', 'ref-reported-feature'),
      entry('ref-refined-epic', 'EPIC', 'REFINED', undefined, {
        assignee: 'refiner',
        assigneeType: 'AGENT',
        assigneeId: 'a-ref',
      }),
      entry('ref-refined-feature', 'FEATURE', 'REFINED', 'ref-refined-epic'),
      entry('ref-refined-ticket', 'TICKET', 'REFINED', undefined, {
        assignee: 'refiner',
        assigneeType: null,
        assigneeId: null,
      }),
      entry('ref-reported-ticket', 'TICKET', 'REPORTED', undefined, {
        assignee: 'refiner',
        assigneeType: 'AGENT',
        assigneeId: 'a-ref',
      }),
      entry('ref-impl-epic', 'EPIC', 'IMPLEMENTING', undefined, {
        assignee: 'refiner',
        assigneeType: null,
        assigneeId: null,
      }),
    ];
    const whileHeld = new WorkGraph(refinerEntries);
    expect(whileHeld.tree('backlog').map(shape)).toEqual([
      'ref-reported-epic(ref-reported-feature(ref-reported-task))',
      'ref-refined-epic(ref-refined-feature)',
      'ref-refined-ticket',
      'ref-reported-ticket',
    ]);
    expect(whileHeld.tree('board')).toEqual([]);
    expect(whileHeld.epicBoards()).toEqual([]);
    expect(whileHeld.preDev()).toEqual([]);
    expect(whileHeld.count('board')).toBe(0);
    expect(whileHeld.count('backlog')).toBe(4);
    expect(whileHeld.count('schedule')).toBe(1);
    expect(whileHeld.scheduling().toSchedule).toEqual([]);
    expect(whileHeld.scheduling().scheduled).toEqual([]);
    expect(whileHeld.scheduling().unheld.map((e) => e.title)).toEqual(['ref-impl-epic']);

    // Unassigning refiner and transitioning to READY_FOR_DEV moves cleanly to Schedule.
    const released = refinerEntries.map((e) =>
      e.title === 'ref-refined-epic' ||
      e.title === 'ref-refined-feature' ||
      e.title === 'ref-refined-ticket'
        ? {
            ...e,
            status: 'READY_FOR_DEV' as WorkEntry['status'],
            assignee: null,
            assigneeType: null,
            assigneeId: null,
          }
        : e,
    );
    const afterRelease = new WorkGraph(released);
    expect(afterRelease.tree('backlog').map(shape)).toEqual([
      'ref-reported-epic(ref-reported-feature(ref-reported-task))',
      'ref-reported-ticket',
    ]);
    expect(afterRelease.tree('board')).toEqual([]);
    expect(afterRelease.epicBoards()).toEqual([]);
    expect(afterRelease.preDev()).toEqual([]);
    expect(afterRelease.count('board')).toBe(0);
    expect(afterRelease.count('backlog')).toBe(2);
    expect(afterRelease.count('schedule')).toBe(3);
    expect(afterRelease.scheduling().scheduled.map((e) => e.title)).toEqual([
      'ref-refined-epic',
      'ref-refined-ticket',
    ]);
  });

  it('keeps unassigned dev-status epics and tickets off the board, in Schedule, with no double counting (qits-5519, qits-6079)', () => {
    const graph = new WorkGraph([
      unassigned('ready-ticket', 'TICKET', 'READY_FOR_DEV'),
      unassigned('ready-epic', 'EPIC', 'READY_FOR_DEV'),
      unassigned('started-ticket', 'TICKET', 'IMPLEMENTING'),
      unassigned('started-epic', 'EPIC', 'IMPLEMENTING'),
      unassigned('verifying-ticket', 'TICKET', 'VERIFYING'),
      unassigned('verifying-epic', 'EPIC', 'VERIFYING'),
      unassigned('refined-epic', 'EPIC', 'REFINED'),
      unassigned('verified', 'TICKET', 'VERIFIED'),
      unassigned('reported', 'TICKET', 'REPORTED'),
      entry('held-ticket', 'TICKET', 'IMPLEMENTED'),
      entry('held-epic', 'EPIC', 'IMPLEMENTING'),
      entry('held-refined', 'TICKET', 'REFINED'),
      entry('held-reported', 'EPIC', 'REPORTED'),
    ]);
    const titles = (list: readonly WorkEntry[]) => list.map((e) => e.title);
    expect(graph.tree('board').map(shape)).toEqual(['held-ticket@2', 'held-epic@1']);
    expect(graph.preDev().map(shape)).toEqual(['held-refined', 'held-reported']);
    expect(graph.epicBoards().map(shape)).toEqual(['held-epic']);
    expect(graph.count('board')).toBe(4);
    const { toSchedule, scheduled, unheld } = graph.scheduling();
    expect(titles(toSchedule)).toEqual(['refined-epic']);
    expect(titles(scheduled)).toEqual(['ready-ticket', 'ready-epic']);
    expect(titles(unheld)).toEqual([
      'started-ticket',
      'started-epic',
      'verifying-ticket',
      'verifying-epic',
    ]);
    expect(toSchedule.length + scheduled.length + unheld.length).toBe(graph.count('schedule'));
    expect(graph.count('schedule')).toBe(7);
    expect(graph.count('acceptance')).toBe(1);
    expect(graph.count('backlog')).toBe(1);
    // Zero gaps, zero overlaps across all five phases.
    expect(
      graph.count('backlog') +
        graph.count('schedule') +
        graph.count('board') +
        graph.count('acceptance') +
        graph.count('archive'),
    ).toBe(13);
  });

  it('lands an assigned READY_FOR_DEV epic and ticket on the board, in the Ready for Dev column', () => {
    const entries = [entry('e', 'EPIC', 'READY_FOR_DEV'), entry('t', 'TICKET', 'READY_FOR_DEV')];
    const graph = new WorkGraph(entries);
    expect(entries.map((e) => graph.phaseOf(e))).toEqual(['board', 'board']);
    expect(graph.tree('board').map(shape)).toEqual(['e@0', 't@0']);
    expect(graph.scheduling()).toEqual({ toSchedule: [], scheduled: [], unheld: [] });
  });

  it('puts unassigned REFINED work in the schedule, off the board, its pieces with it', () => {
    const entries = [
      unassigned('e', 'EPIC', 'REFINED'),
      entry('f', 'FEATURE', 'REFINED', 'e'),
      unassigned('t', 'TICKET', 'REFINED'),
    ];
    const graph = new WorkGraph(entries);
    expect(entries.map((e) => graph.phaseOf(e))).toEqual(['schedule', 'schedule', 'schedule']);
    expect(entries.map((e) => graph.columnOf(e))).toEqual([undefined, undefined, undefined]);
    expect(graph.tree('board')).toEqual([]);
    expect(graph.preDev()).toEqual([]);
    expect(graph.tree('schedule').map(shape)).toEqual(['e(f)', 't']);
    expect(graph.count('schedule')).toBe(2);
  });

  it('puts assigned REPORTED and REFINED work (with descendants) in preDev, never backlog or schedule, and deduplicates with active agents', () => {
    const entries = [
      entry('held-reported-epic', 'EPIC', 'REPORTED'),
      entry('held-reported-feature', 'FEATURE', 'REPORTED', 'held-reported-epic'),
      entry('held-refined-ticket', 'TICKET', 'REFINED'),
      entry('held-unknown', 'TICKET', 'SOME_FUTURE_STATUS'),
      entry('held-impl-epic', 'EPIC', 'IMPLEMENTING'),
      entry('refined-child-of-board-epic', 'FEATURE', 'REFINED', 'held-impl-epic'),
      unassigned('free-reported', 'TICKET', 'REPORTED'),
      unassigned('free-refined', 'TICKET', 'REFINED'),
      unassigned('free-started', 'TICKET', 'IMPLEMENTING'),
      entry('held-impl-ticket', 'TICKET', 'IMPLEMENTING'),
    ];
    const graph = new WorkGraph(entries);
    // Without active agents: only assigned pre-dev roots (and their descendants); never children of
    // an epic already on an epic board.
    expect(graph.preDev().map(shape)).toEqual([
      'held-reported-epic(held-reported-feature)',
      'held-refined-ticket',
      'held-unknown',
    ]);
    expect(graph.tree('backlog').map(shape)).toEqual(['free-reported']);
    expect(graph.tree('schedule').map(shape)).toEqual(['free-refined', 'free-started']);
    expect(graph.tree('board').map(shape)).toEqual(['held-impl-epic@1', 'held-impl-ticket@1']);

    // With active agents on both an assigned pre-dev item and unassigned earlier items: deduplicated.
    const active = new Set([
      entries[2].qualifiedId!, // held-refined-ticket (already in preDev)
      entries[6].qualifiedId!, // free-reported (unassigned backlog)
      entries[8].qualifiedId!, // free-started (unassigned schedule)
      entries[9].qualifiedId!, // held-impl-ticket (already on board)
    ]);
    expect(graph.preDev(active).map(shape)).toEqual([
      'held-reported-epic(held-reported-feature)',
      'held-refined-ticket',
      'held-unknown',
      'free-reported',
      'free-started',
    ]);
  });

  it('lists unassigned REFINED and READY_FOR_DEV epics and tickets for the Schedule tab, in number order', () => {
    const entries = [
      unassigned('scheduled-ticket', 'TICKET', 'READY_FOR_DEV'),
      unassigned('refined-epic', 'EPIC', 'REFINED'),
      entry('refined-feature', 'FEATURE', 'REFINED', 'refined-epic'),
      entry('refined-task', 'TASK', 'REFINED', 'refined-feature'),
      unassigned('scheduled-epic', 'EPIC', 'READY_FOR_DEV'),
      entry('scheduled-feature', 'FEATURE', 'READY_FOR_DEV', 'scheduled-epic'),
      unassigned('refined-ticket', 'TICKET', 'REFINED'),
      entry('held-refined', 'TICKET', 'REFINED'),
      entry('held-ready', 'EPIC', 'READY_FOR_DEV'),
      entry('started', 'TICKET', 'IMPLEMENTING'),
      unassigned('reported', 'EPIC', 'REPORTED'),
    ];
    const { toSchedule, scheduled, unheld } = new WorkGraph(entries).scheduling();
    expect(toSchedule.map((e) => e.title)).toEqual(['refined-epic', 'refined-ticket']);
    expect(scheduled.map((e) => e.title)).toEqual(['scheduled-ticket', 'scheduled-epic']);
    expect(unheld).toEqual([]);
  });

  it('falls a status this map does not know back to backlog when unassigned, or board preDev when assigned', () => {
    const entries = [
      unassigned('free-unknown', 'EPIC', 'SOME_FUTURE_STATUS'),
      entry('held-unknown', 'EPIC', 'SOME_FUTURE_STATUS'),
    ];
    const graph = new WorkGraph(entries);
    expect(graph.phaseOf(entries[0])).toBe('backlog');
    expect(graph.phaseOf(entries[1])).toBe('board');
    expect(graph.tree('backlog').map(shape)).toEqual(['free-unknown']);
    expect(graph.tree('board')).toEqual([]);
    expect(graph.preDev().map(shape)).toEqual(['held-unknown']);
  });

  it('nests features and tasks under their epic, each in its own column', () => {
    const tree = new WorkGraph(epic).tree('board');
    expect(tree.map(shape)).toEqual(['epic@1(shipped@2(t1@2 t2@1) open@0(t3@0))']);
  });

  it('leaves the pieces of a VERIFYING epic where their own status puts them', () => {
    const tree = new WorkGraph(withEpic('VERIFYING')).tree('board');
    expect(tree.map(shape)).toEqual(['epic@3(shipped@2(t1@2 t2@1) open@0(t3@0))']);
  });

  it('takes a VERIFIED epic into acceptance and leaves its open pieces on the board', () => {
    const graph = new WorkGraph(withEpic('VERIFIED'));
    expect(graph.tree('board').map(shape)).toEqual(['~epic(shipped@2(t1@2 t2@1) open@0(t3@0))']);
    expect(graph.tree('acceptance').map(shape)).toEqual(['epic']);
  });

  it('takes a VERIFIED task into acceptance, its feature and epic as context', () => {
    const entries = withStatus({ t1: 'VERIFIED' });
    const graph = new WorkGraph(entries);
    expect(graph.tree('acceptance').map(shape)).toEqual(['~epic(~shipped(t1))']);
    expect(graph.columnOf(entries[2])).toBeUndefined();
    expect(graph.tree('board').map(shape)).toEqual(['epic@1(shipped@2(t2@1) open@0(t3@0))']);
  });

  it('archives a DONE epic with its whole tree, verified items included', () => {
    const graph = new WorkGraph(withStatus({ epic: 'DONE', t1: 'VERIFIED' }));
    expect(graph.tree('board')).toEqual([]);
    expect(graph.tree('acceptance')).toEqual([]);
    expect(graph.tree('archive').map(shape)).toEqual(['epic(shipped(t1 t2) open(t3))']);
  });

  it('archives a DROPPED epic with its whole tree', () => {
    const graph = new WorkGraph(withEpic('DROPPED'));
    expect(graph.tree('board')).toEqual([]);
    expect(graph.tree('archive').map(shape)).toEqual(['epic(shipped(t1 t2) open(t3))']);
  });

  it('gives an item with its whole subtree, whatever the phase', () => {
    const epics = new WorkGraph(epic);
    expect(shape(epics.nodeOf(epic[0]))).toBe('epic(shipped(t1 t2) open(t3))');
    expect(shape(epics.nodeOf(epic[1]))).toBe('shipped(t1 t2)');
    expect(shape(epics.nodeOf(epic[2]))).toBe('t1');
  });

  it('keeps an unassigned reported epic with its feature in the backlog', () => {
    const reportedEpic = [
      unassigned('epic', 'EPIC', 'REPORTED'),
      entry('f', 'FEATURE', undefined, 'epic'),
    ];
    expect(new WorkGraph(reportedEpic).tree('backlog').map(shape)).toEqual(['epic(f)']);
  });

  it('shows an ancestor from another phase as context', () => {
    // A child whose phase differs from its parent's: a feature carrying a status of its own
    // stands in for that case, which the tree must handle whatever the lifecycle allows today.
    const mixed = [
      unassigned('epic', 'EPIC', 'REFINED'),
      entry('odd', 'FEATURE', 'REPORTED', 'epic'),
    ];
    expect(new WorkGraph(mixed).tree('backlog').map(shape)).toEqual(['~epic(odd)']);
  });

  it('gives the work with these qualified ids in these phases, with ancestors as context', () => {
    const work = [
      unassigned('reported', 'TICKET', 'REPORTED'),
      unassigned('refined', 'EPIC', 'REFINED'),
      entry('f', 'FEATURE', 'REPORTED', 'refined'),
      entry('busy', 'TICKET', 'IMPLEMENTING'),
      entry('verified', 'TICKET', 'VERIFIED'),
      entry('done', 'EPIC', 'DONE'),
      unassigned('idle', 'TICKET', 'REPORTED'),
    ];
    const graph = new WorkGraph(work);
    const named = ['reported', 'f', 'busy', 'verified', 'done'];
    const wanted = new Set(
      work.flatMap((each) => (named.includes(each.title ?? '') ? [each.qualifiedId ?? ''] : [])),
    );
    expect(graph.treeOf(wanted, ['backlog', 'schedule']).map(shape)).toEqual([
      'reported',
      '~refined(f)',
    ]);
    expect(graph.treeOf(wanted, ['acceptance', 'archive']).map(shape)).toEqual([
      'verified',
      'done',
    ]);
    expect(graph.treeOf(new Set(), ['backlog'])).toEqual([]);
  });

  it('archives an entity whose parent is not in the list, as its closed parent would (qits-5108)', () => {
    // The work pages read the items not yet closed: a parent they lack is DONE or DROPPED.
    const orphans = [
      entry('lost', 'TASK', undefined, 'missing-epic'),
      entry('open', 'FEATURE', 'IMPLEMENTING', 'dropped-epic'),
      entry('task', 'TASK', 'READY_FOR_DEV', 'open'),
      entry('t', 'TICKET', 'READY_FOR_DEV'),
    ];
    const graph = new WorkGraph(orphans);
    expect(orphans.map((e) => graph.phaseOf(e))).toEqual([
      'archive',
      'archive',
      'archive',
      'board',
    ]);
    expect(graph.tree('board').map(shape)).toEqual(['t@0']);
    expect(graph.tree('archive').map(shape)).toEqual(['lost', 'open(task)']);
    // Its own status stays its own.
    expect(graph.statusOf(orphans[1])).toBe('IMPLEMENTING');
  });

  it('archives done and dropped work, with no columns off the board', () => {
    const done = [
      entry('d', 'TICKET', 'DONE'),
      entry('x', 'EPIC', 'DROPPED'),
      entry('f', 'FEATURE', undefined, 'x'),
    ];
    expect(new WorkGraph(done).tree('archive').map(shape)).toEqual(['d', 'x(f)']);
  });

  it('counts the epics and tickets in a phase, not their features or tasks', () => {
    const graph = new WorkGraph([
      unassigned('r', 'TICKET', 'REPORTED'),
      unassigned('s', 'TICKET', 'REFINED'),
      entry('e', 'EPIC', 'IMPLEMENTING'),
      entry('f', 'FEATURE', 'IMPLEMENTING', 'e'),
      entry('k', 'TASK', 'REPORTED', 'f'),
      entry('t', 'TICKET', 'VERIFYING'),
      entry('held-pre', 'TICKET', 'REFINED'),
      entry('d', 'TICKET', 'DONE'),
      entry('x', 'EPIC', 'DROPPED'),
    ]);
    expect(graph.count('backlog')).toBe(1);
    expect(graph.count('schedule')).toBe(1);
    expect(graph.count('board')).toBe(3);
    expect(graph.count('acceptance')).toBe(0);
    expect(graph.count('archive')).toBe(2);
  });

  it('counts an epic’s tasks per board column, zero columns included', () => {
    const [implementing] = new WorkGraph(epic).tree('board');
    expect(taskDistribution(implementing)).toEqual({
      columns: [1, 1, 1, 0],
      verified: 0,
      total: 3,
    });
    const [verifying] = new WorkGraph(withStatus({ t1: 'VERIFYING' })).tree('board');
    expect(taskDistribution(verifying)).toEqual({
      columns: [1, 1, 0, 1],
      verified: 0,
      total: 3,
    });
  });

  it('counts the tasks below a node whose own status is VERIFIED or DONE, wherever they are', () => {
    const graph = new WorkGraph(withStatus({ t1: 'VERIFIED', t2: 'DONE' }));
    const [board] = graph.tree('board');
    expect(shape(board)).toBe('epic@1(shipped@2 open@0(t3@0))');
    expect(taskDistribution(board)).toEqual({ columns: [1, 0, 0, 0], verified: 2, total: 3 });
    // The epic in acceptance, there only as context to t1, counts the same tasks.
    const [acceptance] = graph.tree('acceptance');
    expect(acceptance.tasks).toEqual(board.tasks);
    // A feature whose tasks are all past the board: on the board, no task in a column, both counted.
    const shipped = board.children[0];
    expect(taskDistribution(shipped)).toEqual({ columns: [0, 0, 0, 0], verified: 2, total: 2 });
    expect(taskDistribution(board.children[1])).toEqual({
      columns: [1, 0, 0, 0],
      verified: 0,
      total: 1,
    });
  });

  it('counts only the total off the board', () => {
    const reported = withStatus({
      epic: 'REPORTED',
      shipped: 'REPORTED',
      t1: 'REPORTED',
      t2: 'REPORTED',
      open: 'REPORTED',
      t3: 'REPORTED',
    }).map((e) => (e.title === 'epic' ? { ...e, assignee: null } : e));
    const [backlog] = new WorkGraph(reported).tree('backlog');
    expect(taskDistribution(backlog)).toEqual({ columns: [0, 0, 0, 0], verified: 0, total: 3 });
  });

  // qits-2051: In Progress's epic boards view draws each root epic on the board with its own board;
  // the board for the rest, and Acceptance, leave those epics' trees out.
  describe('epic boards', () => {
    const work = () => [
      entry('ticket', 'TICKET', 'IMPLEMENTING'),
      ...withStatus({ shipped: 'VERIFIED', t1: 'VERIFIED' }),
      entry('closed', 'EPIC', 'VERIFIED'),
      entry('late', 'FEATURE', 'IMPLEMENTING', 'closed'),
      entry('late-task', 'TASK', 'VERIFIED', 'late'),
    ];

    it('gives each assigned root epic on the board with its whole subtree, excluding unassigned ones', () => {
      const entries = [
        ...work(),
        entry('ready', 'EPIC', 'READY_FOR_DEV'),
        entry('verifying', 'EPIC', 'VERIFYING'),
        entry('refined', 'EPIC', 'REFINED'),
        unassigned('unheld-impl', 'EPIC', 'IMPLEMENTING'),
      ];
      const graph = new WorkGraph(entries);
      expect(graph.epicBoards().map(shape)).toEqual([
        'epic(shipped(t1 t2) open(t3))',
        'ready',
        'verifying',
      ]);
    });

    it('leaves an assigned board epic’s verified features and tasks out of Acceptance, but keeps an unassigned implementing epic’s verified children visible', () => {
      const base = work();
      const unheld = [
        unassigned('free-epic', 'EPIC', 'IMPLEMENTING'),
        entry('free-verified', 'FEATURE', 'VERIFIED', 'free-epic'),
      ];
      const graph = new WorkGraph([...base, ...unheld]);
      expect(graph.tree('acceptance').map(shape)).toEqual([
        '~epic(shipped(t1))',
        'closed(~late(late-task))',
        '~free-epic(free-verified)',
      ]);
      expect(graph.tree('acceptance', { withoutEpicBoards: true }).map(shape)).toEqual([
        'closed(~late(late-task))',
        '~free-epic(free-verified)',
      ]);
    });

    it('leaves those epics’ trees off the board for the rest, an epic off the board as context', () => {
      const graph = new WorkGraph(work());
      expect(graph.tree('board').map(shape)).toEqual([
        'epic@1(~shipped(t2@1) open@0(t3@0))',
        'ticket@1',
        '~closed(late@1)',
      ]);
      expect(graph.tree('board', { withoutEpicBoards: true }).map(shape)).toEqual([
        'ticket@1',
        '~closed(late@1)',
      ]);
    });

    it('leaves a board epic’s verified features and tasks out of Acceptance, not another epic’s', () => {
      const graph = new WorkGraph(work());
      expect(graph.tree('acceptance').map(shape)).toEqual([
        '~epic(shipped(t1))',
        'closed(~late(late-task))',
      ]);
      expect(graph.tree('acceptance', { withoutEpicBoards: true }).map(shape)).toEqual([
        'closed(~late(late-task))',
      ]);
    });

    it('counts as before: the count is of epics and tickets by their own status', () => {
      const graph = new WorkGraph(work());
      expect(graph.count('board')).toBe(2);
      expect(graph.count('acceptance')).toBe(1);
    });
  });

  describe('order', () => {
    const numbered = (
      title: string,
      qualifiedId: string | undefined,
      archetype: string,
      parent?: string,
    ) => {
      const made = entry(title, archetype, parent ? undefined : 'READY_FOR_DEV', parent);
      if (qualifiedId) ids.set(title, qualifiedId);
      return { ...made, qualifiedId } as WorkEntry;
    };

    it('sorts by the number of the qualified id, numerically, not lexically', () => {
      const list = [numbered('a', 'qits-10', 'TICKET'), numbered('b', 'qits-9', 'TICKET')];
      expect(new WorkGraph(list).tree('board').map(shape)).toEqual(['b@0', 'a@0']);
    });

    it('puts epics and tickets in one order, and each parent’s children in it too', () => {
      const list = [
        numbered('t12', 'qits-12', 'TICKET'),
        numbered('e3', 'qits-3', 'EPIC'),
        numbered('f20', 'qits-20', 'FEATURE', 'e3'),
        numbered('f4', 'qits-4', 'FEATURE', 'e3'),
        numbered('k11', 'qits-11', 'TASK', 'f4'),
        numbered('k5', 'qits-5', 'TASK', 'f4'),
        numbered('t7', 'qits-7', 'TICKET'),
      ];
      expect(new WorkGraph(list).tree('board').map(shape)).toEqual([
        'e3@0(f4@0(k5@0 k11@0) f20@0)',
        't7@0',
        't12@0',
      ]);
    });

    it('keeps the others in place when one goes', () => {
      const list = [
        numbered('t2', 'qits-2', 'TICKET'),
        numbered('e1', 'qits-1', 'EPIC'),
        numbered('t3', 'qits-3', 'TICKET'),
      ];
      const titles = (entries: WorkEntry[]) =>
        new WorkGraph(entries).tree('board').map((node) => node.entry.title);
      expect(titles(list)).toEqual(['e1', 't2', 't3']);
      expect(titles(list.filter((e) => e.title !== 't2'))).toEqual(['e1', 't3']);
    });

    it('puts an entry without a qualified id last, and one number of two projects by its whole id', () => {
      const sorted = [
        numbered('none', undefined, 'TICKET'),
        numbered('q2', 'qits-2', 'TICKET'),
        numbered('m2', 'my-app-2', 'TICKET'),
        numbered('m1', 'my-app-1', 'TICKET'),
      ].sort(byNumber);
      expect(sorted.map((e) => e.title)).toEqual(['m1', 'm2', 'q2', 'none']);
    });

    it('nests by the whole qualified id: qits-1 is not qits-12, nor my-app-1', () => {
      const list = [
        numbered('one', 'qits-1', 'EPIC'),
        numbered('twelve', 'qits-12', 'EPIC'),
        numbered('other', 'my-app-1', 'EPIC'),
        numbered('f', 'qits-20', 'FEATURE', 'twelve'),
        numbered('g', 'my-app-2', 'FEATURE', 'other'),
      ];
      expect(new WorkGraph(list).tree('board').map(shape)).toEqual([
        'other@0(g@0)',
        'one@0',
        'twelve@0(f@0)',
      ]);
    });

    describe('by priority (qits-753)', () => {
      const ranked = (
        title: string,
        qualifiedId: string,
        priority: number | null,
        archetype = 'TICKET',
        parent?: string,
      ) => ({ ...numbered(title, qualifiedId, archetype, parent), priority }) as WorkEntry;
      const roots = (list: WorkEntry[]) =>
        new WorkGraph(list).tree('board').map((node) => node.entry.title);

      it('puts a higher priority first, whatever the number', () => {
        const list = [ranked('a', 'qits-1', 1), ranked('b', 'qits-2', 5), ranked('c', 'qits-3', 3)];
        expect(roots(list)).toEqual(['b', 'c', 'a']);
      });

      it('counts an entry nobody ranked as 0, above a negative priority (qits-2496)', () => {
        const list = [
          ranked('a', 'qits-1', null),
          ranked('b', 'qits-9', 0),
          ranked('c', 'qits-5', -2),
        ];
        expect(roots(list)).toEqual(['a', 'b', 'c']);
        expect([ranked('x', 'qits-1', null), ranked('y', 'qits-2', 1)].sort(byPriority)).toEqual([
          expect.objectContaining({ title: 'y' }),
          expect.objectContaining({ title: 'x' }),
        ]);
      });

      it('falls back to the number for equal priorities, and for two unranked entries', () => {
        const list = [
          ranked('a', 'qits-12', 2),
          ranked('b', 'qits-3', 2),
          ranked('c', 'qits-10', null),
          ranked('d', 'qits-9', null),
        ];
        expect(roots(list)).toEqual(['b', 'a', 'd', 'c']);
      });

      it('sorts each parent’s children among themselves', () => {
        const list = [
          ranked('e1', 'qits-1', null, 'EPIC'),
          ranked('f2', 'qits-2', null, 'FEATURE', 'e1'),
          ranked('f3', 'qits-3', 1, 'FEATURE', 'e1'),
          ranked('k4', 'qits-4', 1, 'TASK', 'f2'),
          ranked('k5', 'qits-5', 7, 'TASK', 'f2'),
          ranked('k6', 'qits-6', null, 'TASK', 'f2'),
          ranked('t7', 'qits-7', 3),
        ];
        expect(new WorkGraph(list).tree('board').map(shape)).toEqual([
          't7@0',
          'e1@0(f3@0 f2@0(k5@0 k4@0 k6@0))',
        ]);
        expect(
          new WorkGraph(list).nodeOf(list[0]).children.map((node) => node.entry.title),
        ).toEqual(['f3', 'f2']);
      });
    });
  });
});

describe('withoutHidden', () => {
  // A VERIFIED epic waiting in Acceptance, its features VERIFIED, one with a task (qits-1685).
  const entries = [
    entry('epic', 'EPIC', 'VERIFIED'),
    entry('f1', 'FEATURE', 'VERIFIED', 'epic'),
    entry('t1', 'TASK', 'VERIFIED', 'f1'),
    entry('f2', 'FEATURE', 'IMPLEMENTED', 'epic'),
    entry('ticket', 'TICKET', 'VERIFIED'),
  ];

  it('leaves the pieces of an epic whose finish waits out with it', () => {
    const kept = withoutHidden(entries, new Set([entries[0].qualifiedId!]));
    expect(kept.map((e) => e.title)).toEqual(['ticket']);
  });

  it('never draws a hidden epic’s feature as a root of its own', () => {
    const graph = new WorkGraph(withoutHidden(entries, new Set([entries[0].qualifiedId!])));
    expect(graph.tree('acceptance').map(shape)).toEqual(['ticket']);
    expect(graph.tree('board').map(shape)).toEqual([]);
  });

  it('keeps everything when nothing is hidden', () => {
    expect(withoutHidden(entries, new Set())).toBe(entries);
  });
});
