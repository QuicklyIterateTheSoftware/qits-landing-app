import type {
  AgentCapabilityCatalogueDto,
  PlatformWorker,
  PlatformWorkers,
  WorkQueue,
  WorkQueueItem,
  WorkQueueQuota,
} from '../app/api/projects';

/**
 * Answers of qits-projects about the workers and their queue (qits-5552), typed by its document, for
 * the plain specs: a queue and workers with more in them than one of its recordings has, such as a
 * worker that does not start. The screenshots and the pact use the recordings.
 */

/** The clock of the specs. */
export const WORKERS_NOW = new Date('2026-12-27T18:30:10Z');

const item = (
  qualifiedId: string,
  title: string,
  status: string,
  over: Partial<WorkQueueItem> = {},
): WorkQueueItem => ({
  qualifiedId,
  archetype: 'TICKET',
  title,
  status,
  priority: 0,
  returned: false,
  holder: null,
  holderId: null,
  note: null,
  ...over,
});

const BUSY_ID = '00000000-0000-4000-8000-000000000011';
const ENDING_ID = '00000000-0000-4000-8000-000000000012';
const REFUSED_ID = '00000000-0000-4000-8000-000000000013';

const EXPORT = item('shop-41', 'Export the invoices as CSV', 'IMPLEMENTING', {
  holder: 'worker-1',
  holderId: BUSY_ID,
});
const ROUND = item('shop-44', 'Round the totals', 'VERIFYING', {
  holder: 'worker-1',
  holderId: BUSY_ID,
});
const MAIL = item('mail-7', 'Send each reminder only once', 'IMPLEMENTING', {
  holder: 'worker-2',
  holderId: ENDING_ID,
});

/** With an agent that is no worker, as from before there were any. */
const TOTALS = item('shop-46', 'Show the totals of a year', 'IMPLEMENTING', {
  holder: 'developer',
  holderId: '00000000-0000-4000-8000-000000000021',
});

const worker = (over: Partial<PlatformWorker>): PlatformWorker => ({
  id: BUSY_ID,
  name: 'worker-1',
  harness: 'CLAUDE',
  state: 'WORKING',
  runState: 'RUNNING',
  activity: 'BUSY',
  node: 'atlas',
  createdAt: '2026-12-27T15:02:00Z',
  createdBy: null,
  endingAt: null,
  endingBy: null,
  heldBecause: null,
  leftOver: null,
  startRefusal: null,
  lastActivityAt: '2026-12-27T18:29:00Z',
  memoryMb: null,
  memoryTargetMb: null,
  initialMemoryMb: null,
  oomKills: null,
  lastOomMemoryMb: null,
  lastOomAt: null,
  memoryGrantMb: null,
  memoryGrantItem: null,
  waitsForQuota: null,
  transitionTarget: null,
  transitionStatus: null,
  openItems: [],
  ...over,
});

export const BUSY = worker({ openItems: [EXPORT, ROUND] });
export const IDLE = worker({ activity: 'IDLE' });
/** Stopped at the weekly limit of its provider (qits-5726). */
export const AT_LIMIT = worker({
  activity: 'IDLE',
  waitsForQuota: {
    since: '2026-12-27T18:05:00Z',
    until: '2026-12-29T20:00:00Z',
    window: 'WEEKLY',
  },
  openItems: [EXPORT, ROUND],
});
export const ENDING = worker({
  id: ENDING_ID,
  name: 'worker-2',
  harness: 'AGY',
  state: 'ENDING',
  activity: 'IDLE',
  createdBy: 'dana.weber',
  endingAt: '2026-12-27T18:20:00Z',
  endingBy: 'dana.weber',
  heldBecause: 'mail-relay has 2 commits that never reached the git host.',
  openItems: [MAIL],
});
/** What the service says of a worker that was ended by force and left work behind. */
export const LEFT_OVER =
  'uncommitted changes in /workspace/base/mail-relay; 2 unpushed commit(s) in ' +
  '/workspace/worktrees/mail-7/mail-relay on ticket/mail-7. ' +
  "The workspace's directory stays on the node atlas for a week.";
export const REFUSED = worker({
  id: REFUSED_ID,
  name: 'worker-3',
  state: 'STARTED',
  runState: 'QUEUED',
  activity: null,
  node: null,
  startRefusal: 'The harness is not signed in on atlas.',
  lastActivityAt: null,
});

export const WORKER_LISTS = {
  several: { enabled: true, workers: [BUSY, ENDING, REFUSED] },
  busy: { enabled: true, workers: [BUSY] },
  atLimit: { enabled: true, workers: [AT_LIMIT] },
  transitioning: {
    enabled: true,
    workers: [
      { ...BUSY, state: 'ENDING', transitionTarget: 'AGY' as const, transitionStatus: 'ENDING' },
    ],
  },
  spawning: {
    enabled: true,
    workers: [
      { ...BUSY, state: 'ENDING', transitionTarget: 'AGY' as const, transitionStatus: 'SPAWNING' },
    ],
  },
  none: { enabled: true, workers: [] },
  /** No worker can be made on this platform. */
  switchedOff: { enabled: false, workers: [] },
} satisfies Record<string, PlatformWorkers>;

export type WorkerListCase = keyof typeof WORKER_LISTS;

const limit = (over: Partial<WorkQueueQuota>): WorkQueueQuota => ({
  harness: 'CLAUDE',
  group: null,
  counts: true,
  window: 'WEEKLY',
  usedPercent: 44.9,
  resetsAt: '2026-12-29T20:00:00Z',
  reportedAt: '2026-12-27T18:28:00Z',
  heldUntil: null,
  heldBecause: null,
  ...over,
});

/** Why Claude Code gets nothing: its weekly limit is used up. */
export const WEEKLY_USED =
  'it has used 100% of its weekly limit, so it gets no new work until 2026-12-29T20:00:00Z';
const FIVE_HOURS_USED =
  'it has used 62% of its 5-hour limit, so it gets no new work until 2026-12-27T19:16:00Z';

/** The limits by name (qits-5726). */
export const QUOTAS = {
  used: limit({}),
  usedUp: limit({
    usedPercent: 100,
    heldUntil: '2026-12-29T20:00:00Z',
    heldBecause: WEEKLY_USED,
  }),
  /** Its reset was ten seconds ago. */
  passed: limit({ window: 'FIVE_HOUR', usedPercent: 80, resetsAt: '2026-12-27T18:30:00Z' }),
  gemini: limit({
    harness: 'AGY',
    group: 'gemini',
    window: 'FIVE_HOUR',
    usedPercent: 62,
    resetsAt: '2026-12-27T21:10:00Z',
    heldUntil: '2026-12-27T19:16:00Z',
    heldBecause: FIVE_HOURS_USED,
  }),
  /** Of the models that Antigravity's workers do not use. */
  others: limit({ harness: 'AGY', group: '3p', counts: false, usedPercent: 100, resetsAt: null }),
} satisfies Record<string, WorkQueueQuota>;

const off: WorkQueue = {
  mode: 'OFF',
  passedAt: null,
  open: 0,
  settings: {
    workersPerWorkspace: 1,
    changedBy: null,
    changedAt: null,
    perWorker: 10,
    newWorkerAt: 5,
    startAt: 'REPORTED',
    harnesses: ['CLAUDE'],
  },
  note: null,
  items: [],
  workers: [],
  nextWorker: { harness: null, itemsLeft: 0, passedOver: [], reason: null },
  quotas: [],
  next: [],
  waiting: 0,
  heldUp: [],
  actions: [],
};

const on: WorkQueue = {
  ...off,
  mode: 'ON',
  passedAt: '2026-12-27T18:30:00Z',
  open: 4,
  note: 'The next worker comes when 5 items or fewer are in work and enough wait.',
  settings: {
    ...off.settings,
    changedBy: 'dana.weber',
    changedAt: '2026-12-27T14:58:00Z',
  },
  items: [EXPORT, ROUND, MAIL, TOTALS],
  workers: [
    {
      id: BUSY_ID,
      name: 'worker-1',
      harness: 'CLAUDE',
      state: 'WORKING',
      open: 2,
      had: 10,
      note: 'it has had its 10 items',
      waitsFor: 'the release of shop-41',
      waitsSince: '2026-12-27T17:55:00Z',
      transitionTarget: null,
      transitionStatus: null,
    },
    {
      id: ENDING_ID,
      name: 'worker-2',
      harness: 'AGY',
      state: 'ENDING',
      open: 1,
      had: 4,
      note: 'it is ending',
      waitsFor: null,
      waitsSince: null,
      transitionTarget: null,
      transitionStatus: null,
    },
  ],
  nextWorker: { harness: 'CLAUDE', itemsLeft: 0, passedOver: [], reason: null },
  next: [
    item('shop-39', 'The basket forgets its last line', 'IMPLEMENTING', {
      returned: true,
      note: 'work on it has begun, and an agent held it last, so a worker goes on with it',
    }),
    item('mail-12', 'Name the sender in the subject', 'REPORTED'),
  ],
  waiting: 2,
  heldUp: [item('shop-50', 'Sort the invoices', 'REPORTED', { note: 'it has a refinement room' })],
  actions: [
    {
      at: '2026-12-27T18:12:30Z',
      text: 'mail-7 (Send each reminder only once) is assigned to worker-2.',
    },
  ],
};

export const WORK_QUEUES = {
  /** Nobody has set anything: the defaults. */
  off,
  on,
  trial: {
    ...on,
    mode: 'DRY',
    actions: [
      {
        at: '2026-12-27T18:30:00Z',
        text: 'mail-12 (Name the sender in the subject) is assigned to worker-1.',
      },
      {
        at: '2026-12-27T18:30:00Z',
        text: 'worker-4 is created: 4 items are in work, and no worker has a free place.',
      },
    ],
  },
  /** Several harnesses take turns, and one of them is not signed in (qits-5618). */
  turns: {
    ...on,
    settings: { ...on.settings, newWorkerAt: 1, harnesses: ['CLAUDE', 'KIMI', 'AGY'] },
    nextWorker: {
      harness: 'AGY',
      itemsLeft: 3,
      passedOver: [{ harness: 'KIMI', reason: 'it is not signed in' }],
      reason: null,
    },
  },
  /** Both providers' limits hold their harness back. */
  held: {
    ...on,
    settings: { ...on.settings, harnesses: ['CLAUDE', 'AGY'] },
    workers: [
      {
        ...on.workers[0],
        note: null,
        waitsFor: 'the reset of the weekly limit at 2026-12-29 20:00 UTC',
        waitsSince: '2026-12-27T18:05:00Z',
      },
    ],
    nextWorker: {
      harness: null,
      itemsLeft: 0,
      passedOver: [
        { harness: 'CLAUDE', reason: WEEKLY_USED },
        { harness: 'AGY', reason: FIVE_HOURS_USED },
      ],
      reason: `None of the harnesses chosen for workers can be used. Claude Code: ${WEEKLY_USED}; Antigravity: ${FIVE_HOURS_USED}`,
    },
    quotas: [QUOTAS.usedUp, QUOTAS.passed, QUOTAS.gemini, QUOTAS.others],
  },
  /** Off, with one limit that is known. */
  offWithQuota: { ...off, quotas: [QUOTAS.usedUp] },
  /** Just turned on: no pass yet. */
  noPass: { ...off, mode: 'ON', settings: on.settings },
  /** On, and there is nothing to do; more wait than one answer lists in `more`. */
  idle: { ...on, open: 0, items: [], workers: [], next: [], waiting: 0, heldUp: [], actions: [] },
  more: {
    ...on,
    waiting: 61,
    note: 'No node has room for another workspace: the capacity is used up',
  },
} satisfies Record<string, WorkQueue>;

export type WorkQueueCase = keyof typeof WORK_QUEUES;

/** The queue as qits-projects answered it before qits-5618, without anything about a harness or a quota. */
export function withoutHarnesses(queue: WorkQueue): WorkQueue {
  const { nextWorker: _next, quotas: _quotas, settings, ...rest } = queue;
  const { harnesses: _harnesses, ...numbers } = settings;
  return { ...rest, settings: numbers } as unknown as WorkQueue;
}

/** The queue as qits-projects answered it before qits-5720, without the quotas. */
export function withoutQuotas(queue: WorkQueue): WorkQueue {
  const { quotas: _quotas, ...rest } = queue;
  return rest as WorkQueue;
}

/** What the harnesses last reported: Kimi Code is signed out, and nobody probed Antigravity. */
export const HARNESS_REPORTS: AgentCapabilityCatalogueDto = {
  harnesses: (
    [
      ['CLAUDE', 'Claude Code', true, false],
      ['KIMI', 'Kimi Code', false, false],
      ['AGY', 'Antigravity', false, true],
    ] as const
  ).map(([harness, displayName, authenticated, shipped]) => ({
    harness,
    displayName,
    authenticated,
    shipped,
    imageVersion: '',
    harnessVersion: '',
    models: [],
    modelsEnumerated: false,
    effortSupported: false,
    effortLevels: [],
    authDetail: '',
    probeFailed: false,
    probeDetail: '',
    reportedBy: '',
    reportedAt: null,
    otherImageVersions: [],
  })),
};
