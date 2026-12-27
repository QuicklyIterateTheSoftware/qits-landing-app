import { QitsApiError } from '@qits/angular';
import { BUSY, ENDING, REFUSED, WORK_QUEUES } from '../../../testing/workers';
import { WORK_QUEUE_SET } from './workers.operations';
import { changedSincePass, mayForce, passIsOld, workersRefusal, workerState } from './workers';

describe('workerState', () => {
  it.each([
    [BUSY, 'working'],
    [{ ...BUSY, activity: 'WAITING' }, 'waiting'],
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
    const failure = new QitsApiError(400, { message: 'open must be from 1 to 50' }, WORK_QUEUE_SET);
    expect(workersRefusal('settings', failure)).toEqual({
      text: 'The settings were not saved.',
      detail: 'open must be from 1 to 50',
    });
  });
});
