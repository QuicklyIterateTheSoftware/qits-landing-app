import { QitsApiError } from '@qits/angular';
import { AT_LIMIT, BUSY, ENDING, REFUSED, WORK_QUEUES } from '../../../testing/workers';
import { WORK_QUEUE_SET } from './workers.operations';
import {
  batchesInWords,
  changedSincePass,
  formatWorkerMemoryMb,
  holderInWords,
  inTickets,
  mayForce,
  nextWorkerInWords,
  passIsOld,
  turnsInWords,
  workerMemory,
  workerOomKills,
  workersRefusal,
  workerState,
} from './workers';

describe('workerState', () => {
  it.each([
    [BUSY, 'working'],
    [{ ...BUSY, activity: 'WAITING' }, 'waiting'],
    [AT_LIMIT, 'waits for quota'],
    [{ ...AT_LIMIT, state: 'ENDING' }, 'ending'],
    [{ ...AT_LIMIT, runState: 'STOPPED' }, 'stopped'],
    [{ ...BUSY, activity: 'IDLE' }, 'idle'],
    [{ ...BUSY, activity: 'ENDED' }, 'session ended'],
    [{ ...BUSY, activity: null }, 'running'],
    [{ ...BUSY, runState: 'STOPPED' }, 'stopped'],
    [{ ...BUSY, state: 'STARTED' }, 'starting'],
    [{ ...BUSY, runState: 'QUEUED' }, 'starting'],
    [REFUSED, 'does not start'],
    [{ ...ENDING, runState: 'STOPPED' }, 'ending'],
    [{ ...BUSY, state: 'ENDED' }, 'ended'],
  ])('says it in a word or two (%#)', (worker, label) => {
    expect(workerState(worker).label).toBe(label);
  });
});

describe('batchesInWords', () => {
  it.each([
    [
      10,
      5,
      undefined,
      'When 5 tickets or fewer are in work, a new worker starts with the next 10.',
    ],
    [10, 5, 10, 'When 5 tickets or fewer are in work, a new worker starts with the next 10.'],
    [
      10,
      5,
      20,
      'When 5 tickets or fewer are in work, a new worker starts with the next 10 and takes up to 20 in total.',
    ],
    [2, 1, undefined, 'When 1 ticket or none is in work, a new worker starts with the next 2.'],
    [
      2,
      1,
      6,
      'When 1 ticket or none is in work, a new worker starts with the next 2 and takes up to 6 in total.',
    ],
    [1, 0, undefined, 'When no ticket is in work, a new worker starts with the next one.'],
    [1, 0, 1, 'When no ticket is in work, a new worker starts with the next one.'],
    [
      1,
      0,
      4,
      'When no ticket is in work, a new worker starts with the next one and takes up to 4 in total.',
    ],
  ])(
    'says %i per worker, next at %i, target %s',
    (perWorker, newWorkerAt, targetPerWorker, sentence) => {
      expect(batchesInWords(perWorker, newWorkerAt, targetPerWorker)).toBe(sentence);
    },
  );
});

describe('nextWorkerInWords', () => {
  const next = (
    over: Partial<(typeof WORK_QUEUES.on)['nextWorker']>,
    queue: Partial<Parameters<typeof nextWorkerInWords>[0]> = {},
  ) => ({
    mode: 'ON' as const,
    waiting: 2,
    nextWorker: { harness: 'AGY' as const, itemsLeft: 0, passedOver: [], reason: null, ...over },
    ...queue,
  });

  it.each([
    [next({ itemsLeft: 3 }), 'Next worker: Antigravity, after 3 more tickets are finished.'],
    [next({ itemsLeft: 1 }), 'Next worker: Antigravity, after 1 more ticket is finished.'],
    [next({}, { waiting: 0 }), 'Next worker: Antigravity, as soon as there is a ticket.'],
    [next({}), 'Next worker: Antigravity, within half a minute.'],
    [
      next({ reason: 'No node has room for 10 items' }),
      'Next worker: Antigravity, but not yet. No node has room for 10 tickets.',
    ],
    // A living worker comes first.
    [
      next({
        reason: 'worker-1 has 4 of its 10 items to come, so it takes the next ones first.',
      }),
      'Next worker: Antigravity, but not yet. worker-1 has 4 of its 10 tickets to come, so it takes the next ones first.',
    ],
    [
      next({ harness: null, reason: 'None of the chosen harnesses is signed in.' }),
      'Next worker: none. None of the chosen harnesses is signed in.',
    ],
    [
      next({ harness: null }, { mode: 'OFF' }),
      'Next worker: none by itself, because the queue is off.',
    ],
    // Before the first pass, and from a service that does not know it.
    [next({ harness: null }), ''],
    [{ ...next({}), nextWorker: undefined as never }, ''],
  ])('says which comes and when, or why none does (%#)', (queue, words) => {
    expect(nextWorkerInWords(queue)).toBe(words);
  });

  it('says the order of the turns', () => {
    expect(turnsInWords(['CLAUDE'])).toBe('Every new worker is Claude Code.');
    expect(turnsInWords(['AGY', 'CLAUDE'])).toBe(
      'New workers take turns: Antigravity, then Claude Code, and then from the start.',
    );
  });
});

describe('the words of the services', () => {
  it.each([
    [
      '1 item is in work. The next worker comes when none is.',
      '1 ticket is in work. The next worker comes when none is.',
    ],
    [
      'worker-4 is ended. It has had its 3 items, and none is open.',
      'worker-4 is ended. It has had its 3 tickets, and none is open.',
    ],
    // A title, a path and a name are not the services' words.
    [
      'shop-41 (Sort the items) is assigned to worker-1.',
      'shop-41 (Sort the items) is assigned to worker-1.',
    ],
    [
      'uncommitted changes in /workspace/base/items',
      'uncommitted changes in /workspace/base/items',
    ],
  ])('says tickets (%#)', (text, said) => {
    expect(inTickets(text)).toBe(said);
  });

  it('says who has a ticket', () => {
    expect(
      ['worker-4', 'the new worker', 'developer', 'tok-workspace-agent-x'].map(holderInWords),
    ).toEqual(['worker-4', 'the new worker', 'the agent developer', 'an agent']);
  });
});

describe('mayForce', () => {
  it('offers force where the orderly end was asked for or cannot work', () => {
    expect([BUSY, ENDING, REFUSED, { ...BUSY, runState: 'STOPPED' }].map(mayForce)).toEqual([
      false,
      true,
      true,
      true,
    ]);
  });
});

describe('worker memory and OOM kills', () => {
  it.each([
    [10240, '10 GB'],
    [8192, '8 GB'],
    [4096, '4 GB'],
    [1536, '1.5 GB'],
    [512, '512 MiB'],
  ])('formats %i MiB as %s', (mb, expected) => {
    expect(formatWorkerMemoryMb(mb)).toBe(expected);
  });

  it('shows present memory and pending target when they differ', () => {
    expect(workerMemory({ memoryMb: null, memoryTargetMb: null })).toBe('');
    expect(workerMemory({ memoryMb: 8192, memoryTargetMb: 8192 })).toBe('8 GB');
    expect(workerMemory({ memoryMb: 8192, memoryTargetMb: null })).toBe('8 GB');
    expect(workerMemory({ memoryMb: 8192, memoryTargetMb: 6144 })).toBe('8 GB (target 6 GB)');
    expect(workerMemory({ memoryMb: 4096, memoryTargetMb: 7168 })).toBe('4 GB (target 7 GB)');
  });

  it('shows OOM kills and the limit at the last kill when present', () => {
    expect(workerOomKills({ oomKills: null, lastOomMemoryMb: null })).toBe('');
    expect(workerOomKills({ oomKills: 0, lastOomMemoryMb: 4096 })).toBe('');
    expect(workerOomKills({ oomKills: 1, lastOomMemoryMb: 4096 })).toBe('1 OOM kill at 4 GB');
    expect(workerOomKills({ oomKills: 3, lastOomMemoryMb: 6144 })).toBe('3 OOM kills at 6 GB');
    expect(workerOomKills({ oomKills: 2, lastOomMemoryMb: null })).toBe('2 OOM kills');
  });
});

describe('the age of a pass', () => {
  const at = (instant: string) => Date.parse(instant);
  it('is old after five minutes, and never while the queue is off or has made none', () => {
    const { on, off, noPass } = WORK_QUEUES;
    expect(passIsOld(on, at('2026-12-27T18:35:00Z'))).toBe(false);
    expect(passIsOld(on, at('2026-12-27T18:35:01Z'))).toBe(true);
    expect(passIsOld({ ...on, mode: 'OFF' }, at('2026-12-28T00:00:00Z'))).toBe(false);
    expect([off, noPass].map((each) => passIsOld(each, at('2026-12-28T00:00:00Z')))).toEqual([
      false,
      false,
    ]);
  });

  it('knows settings that no pass has seen', () => {
    const { on } = WORK_QUEUES;
    expect(changedSincePass(on)).toBe(false);
    const settings = { ...on.settings, changedAt: '2026-12-27T18:30:01Z' };
    expect(changedSincePass({ ...on, settings })).toBe(true);
  });
});

describe('workersRefusal', () => {
  it('shows the service’s words for a refusal it does not know', () => {
    const failure = new QitsApiError(
      400,
      { message: 'perWorker must be from 1 to 50' },
      WORK_QUEUE_SET,
    );
    expect(workersRefusal('settings', failure)).toEqual({
      text: 'The settings were not saved.',
      detail: 'perWorker must be from 1 to 50',
    });
  });
});
