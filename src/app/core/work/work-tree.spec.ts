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
const entry = (title: string, archetype: string, status?: string, parent?: string): WorkEntry => {
  const qualifiedId = `qits-${++made}`;
  ids.set(title, qualifiedId);
  return {
    qualifiedId,
    title,
    archetype: archetype as WorkEntry['archetype'],
    status: status as WorkEntry['status'],
    parentQualifiedId: parent && (ids.get(parent) ?? parent),
    // A ticket nobody holds is not on the board (qits-5519).
    ...(archetype === 'TICKET' ? { assignee: 'dana' } : {}),
  } as WorkEntry;
};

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

  it('keeps a ticket nobody holds off the board, in the schedule (qits-5519)', () => {
    const free = (title: string, status: string) => ({
      ...entry(title, 'TICKET', status),
      assignee: null,
    });
    const graph = new WorkGraph([
      free('ready', 'READY_FOR_DEV'),
      free('started', 'IMPLEMENTING'),
      free('verifying', 'VERIFYING'),
      free('verified', 'VERIFIED'),
      free('reported', 'REPORTED'),
      entry('held', 'TICKET', 'IMPLEMENTED'),
      entry('epic of nobody', 'EPIC', 'IMPLEMENTING'),
    ]);
    const titles = (list: readonly WorkEntry[]) => list.map((e) => e.title);
    expect(graph.tree('board').map(shape)).toEqual(['held@2', 'epic of nobody@1']);
    expect(graph.count('board')).toBe(2);
    const { toSchedule, scheduled, unheld } = graph.scheduling();
    expect(toSchedule).toEqual([]);
    expect(titles(scheduled)).toEqual(['ready']);
    expect(titles(unheld)).toEqual(['started', 'verifying']);
    expect(graph.count('acceptance')).toBe(1);
    expect(graph.count('backlog')).toBe(1);
  });

  it('lands a READY_FOR_DEV epic and ticket on the board, in the Ready for Dev column', () => {
    const entries = [entry('e', 'EPIC', 'READY_FOR_DEV'), entry('t', 'TICKET', 'READY_FOR_DEV')];
    const graph = new WorkGraph(entries);
    expect(entries.map((e) => graph.phaseOf(e))).toEqual(['board', 'board']);
    expect(graph.tree('board').map(shape)).toEqual(['e@0', 't@0']);
  });

  it('puts REFINED work in the schedule, off the board, its pieces with it', () => {
    const entries = [
      entry('e', 'EPIC', 'REFINED'),
      entry('f', 'FEATURE', 'REFINED', 'e'),
      entry('t', 'TICKET', 'REFINED'),
    ];
    const graph = new WorkGraph(entries);
    expect(entries.map((e) => graph.phaseOf(e))).toEqual(['schedule', 'schedule', 'schedule']);
    expect(entries.map((e) => graph.columnOf(e))).toEqual([undefined, undefined, undefined]);
    expect(graph.tree('board')).toEqual([]);
    expect(graph.tree('schedule').map(shape)).toEqual(['e(f)', 't']);
    expect(graph.count('schedule')).toBe(2);
  });

  it('lists REFINED and READY_FOR_DEV epics and tickets for the Schedule tab, in number order', () => {
    const entries = [
      entry('scheduled-ticket', 'TICKET', 'READY_FOR_DEV'),
      entry('refined-epic', 'EPIC', 'REFINED'),
      entry('refined-feature', 'FEATURE', 'REFINED', 'refined-epic'),
      entry('refined-task', 'TASK', 'REFINED', 'refined-feature'),
      entry('scheduled-epic', 'EPIC', 'READY_FOR_DEV'),
      entry('scheduled-feature', 'FEATURE', 'READY_FOR_DEV', 'scheduled-epic'),
      entry('refined-ticket', 'TICKET', 'REFINED'),
      entry('started', 'TICKET', 'IMPLEMENTING'),
      entry('reported', 'EPIC', 'REPORTED'),
    ];
    const { toSchedule, scheduled } = new WorkGraph(entries).scheduling();
    expect(toSchedule.map((e) => e.title)).toEqual(['refined-epic', 'refined-ticket']);
    expect(scheduled.map((e) => e.title)).toEqual(['scheduled-ticket', 'scheduled-epic']);
  });

  it('falls a status this map does not know back to the backlog, rather than drawing it nowhere', () => {
    const entries = [entry('e', 'EPIC', 'SOME_FUTURE_STATUS')];
    const graph = new WorkGraph(entries);
    expect(graph.phaseOf(entries[0])).toBe('backlog');
    expect(graph.tree('backlog').map(shape)).toEqual(['e']);
    expect(graph.tree('board')).toEqual([]);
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

  it('keeps a reported epic with its feature in the backlog', () => {
    const reportedEpic = [
      entry('epic', 'EPIC', 'REPORTED'),
      entry('f', 'FEATURE', undefined, 'epic'),
    ];
    expect(new WorkGraph(reportedEpic).tree('backlog').map(shape)).toEqual(['epic(f)']);
  });

  it('shows an ancestor from another phase as context', () => {
    // A child whose phase differs from its parent's: a feature carrying a status of its own
    // stands in for that case, which the tree must handle whatever the lifecycle allows today.
    const mixed = [entry('epic', 'EPIC', 'REFINED'), entry('odd', 'FEATURE', 'REPORTED', 'epic')];
    expect(new WorkGraph(mixed).tree('backlog').map(shape)).toEqual(['~epic(odd)']);
  });

  it('gives the work with these qualified ids in these phases, with ancestors as context', () => {
    const work = [
      entry('reported', 'TICKET', 'REPORTED'),
      entry('refined', 'EPIC', 'REFINED'),
      entry('f', 'FEATURE', 'REPORTED', 'refined'),
      entry('busy', 'TICKET', 'IMPLEMENTING'),
      entry('verified', 'TICKET', 'VERIFIED'),
      entry('done', 'EPIC', 'DONE'),
      entry('idle', 'TICKET', 'REPORTED'),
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
      entry('r', 'TICKET', 'REPORTED'),
      entry('s', 'TICKET', 'REFINED'),
      entry('e', 'EPIC', 'IMPLEMENTING'),
      entry('f', 'FEATURE', 'IMPLEMENTING', 'e'),
      entry('k', 'TASK', 'REPORTED', 'f'),
      entry('t', 'TICKET', 'VERIFYING'),
      entry('d', 'TICKET', 'DONE'),
      entry('x', 'EPIC', 'DROPPED'),
    ]);
    expect(graph.count('backlog')).toBe(1);
    expect(graph.count('schedule')).toBe(1);
    expect(graph.count('board')).toBe(2);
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
    });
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

    it('gives each root epic on the board with its whole subtree, in the trees’ order', () => {
      const entries = [
        ...work(),
        entry('ready', 'EPIC', 'READY_FOR_DEV'),
        entry('verifying', 'EPIC', 'VERIFYING'),
        entry('refined', 'EPIC', 'REFINED'),
      ];
      const graph = new WorkGraph(entries);
      expect(graph.epicBoards().map(shape)).toEqual([
        'epic(shipped(t1 t2) open(t3))',
        'ready',
        'verifying',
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
