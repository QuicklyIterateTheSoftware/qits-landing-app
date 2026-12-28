import {
  QUOTAS,
  WEEKLY_USED,
  WORK_QUEUES,
  WORKERS_NOW,
  withoutQuotas,
} from '../../../testing/workers';
import { quotaGroups } from './quotas';
import { nextWorkerInWords } from './workers';

const now = WORKERS_NOW.getTime();
const { on } = WORK_QUEUES;

describe('quotaGroups', () => {
  it('says how much is used, when it resets and how old that is', () => {
    const [claude] = quotaGroups({ ...on, quotas: [QUOTAS.used] }, now)!;
    expect(claude).toMatchObject({ name: 'Claude Code', unused: false });
    expect(claude.lines[0]).toMatchObject({
      name: 'Weekly limit',
      used: 44,
      text: '44% used, resets 2026-12-29 20:00 UTC, as of 2026-12-27 18:28 UTC',
      held: false,
      why: '',
    });
  });

  it('shows a limit whose reset has passed as not used since then', () => {
    const passed = { ...QUOTAS.passed, heldUntil: QUOTAS.passed.resetsAt, heldBecause: 'x' };
    expect(quotaGroups({ ...on, quotas: [passed] }, now)![0].lines[0]).toMatchObject({
      name: '5-hour limit',
      used: 0,
      text: 'not used since the reset at 2026-12-27 18:30 UTC',
      held: false,
      why: '',
    });
  });

  it('gives the reason of a hold once: not where the harness is passed over for it', () => {
    const [claude] = quotaGroups({ ...on, quotas: [QUOTAS.usedUp] }, now)!;
    expect(claude.lines[0]).toMatchObject({ held: true, why: WEEKLY_USED });
    const both = quotaGroups(WORK_QUEUES.held, now)!;
    expect(both.flatMap(({ lines }) => lines.map(({ held, why }) => [held, why]))).toEqual([
      [true, ''],
      [false, ''],
      [true, ''],
      [false, ''],
    ]);
    expect(nextWorkerInWords(WORK_QUEUES.held)).toBe(
      'Next worker: none. No chosen harness can be used now.',
    );
  });

  it('names the models of a group, and says which its workers do not use', () => {
    const groups = quotaGroups(WORK_QUEUES.held, now)!;
    expect(groups.map(({ name, unused }) => [name, unused])).toEqual([
      ['Claude Code', false],
      ['Antigravity, Gemini models', false],
      ['Antigravity, other models', true],
    ]);
    expect(groups[2].lines[0].text).toBe('100% used, as of 2026-12-27 18:28 UTC');
  });

  it('has no line for a chosen harness without a value, and nothing for a service from before', () => {
    expect(quotaGroups(on, now)).toEqual([
      { key: 'CLAUDE', name: 'Claude Code', unused: false, lines: [] },
    ]);
    expect(quotaGroups(withoutQuotas(on), now)).toBeUndefined();
  });
});
