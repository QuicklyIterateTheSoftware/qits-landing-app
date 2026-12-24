import { releaseGoldenMasters } from '../../../testing/golden-masters';
import { IDLE_PREPARER, BUSY_PREPARER } from '../../../testing/preparer-states';
import {
  aboutPreparerOf,
  preparerCommand,
  preparerLast,
  preparerMemory,
  preparerState,
  preparerWithoutStep,
} from './preparers';
import type { ReleasePreparer, ReleasePreparers } from './preparers.consumes';

const recorded = (state: string) =>
  releaseGoldenMasters.body<ReleasePreparers>(state, 'getReleasePreparers').preparers ?? [];
const [idle, gone] = recorded(IDLE_PREPARER);
const [busy] = recorded(BUSY_PREPARER);
const NOW = Date.parse('2026-01-01T00:05:00Z');

describe('a preparer’s memory', () => {
  it('calls only one idle that runs, holds and awaits nothing and has no step', () => {
    expect(preparerMemory(idle)).toBe('idle, limit 128 MB');
    expect(preparerMemory({ ...idle, commands: busy.commands })).toBe('none held, limit 128 MB');
    expect(preparerMemory(gone)).toBe('none held');
  });

  it('says what it holds, waits for and is limited to', () => {
    expect(preparerMemory(busy)).toBe('1000 MB held, waits for 2000 MB, limit 1000 MB');
    expect(preparerMemory({ ...idle, memoryHeldMb: 320, memoryLimitMb: null })).toBe('320 MB held');
    expect(preparerMemory({ ...idle, memoryAskedMb: 640 })).toBe(
      'none held, waits for 640 MB, limit 128 MB',
    );
  });
});

describe('what a preparer does', () => {
  it('names memory without a step, as an image push holds it unlisted', () => {
    expect(preparerWithoutStep(idle)).toBe('nothing');
    expect(preparerWithoutStep({ ...idle, memoryHeldMb: 320 })).toMatch(/holds memory/);
    expect(preparerWithoutStep({ ...idle, memoryAskedMb: 320 })).toMatch(/waits for memory/);
  });

  it('says how long a step runs, or why it waits', () => {
    const [running, waiting] = busy.commands ?? [];
    const late = { ...running, startedAt: '2026-01-01T00:04:59Z' };
    expect(preparerCommand(late, NOW)).toBe('checkout · csa-rr-2 · running 1s');
    expect(preparerCommand({ ...running, startedAt: null }, NOW)).toBe(
      'checkout · csa-rr-2 · running',
    );
    expect(preparerCommand(running, Date.parse('2026-02-01T00:00:00Z'))).toBe(
      'checkout · csa-rr-2 · running since 1 Jan 2026 00:00:00Z',
    );
    expect(preparerCommand(waiting, NOW)).toBe(
      'checkout · csa-rr-3 · waits: its container waits for 2000 MB of release memory',
    );
    expect(preparerCommand({ ...waiting, detail: null }, NOW)).toBe(
      'checkout · csa-rr-3 · waits for its turn',
    );
  });

  it('says how the last step ended, or that none is known', () => {
    expect(preparerLast(idle, NOW)).toBe('checkout · csa-rr-3 · 5m ago, took 0s');
    const failed: ReleasePreparer = {
      ...idle,
      lastCommand: { ...idle.lastCommand!, state: 'FAILED', startedAt: null },
    };
    expect(preparerLast(failed, NOW)).toBe('checkout · csa-rr-3 · failed 5m ago');
    expect(preparerLast(gone, NOW)).toBe('none among the platform’s newest steps');
  });

  it('says its lease’s state', () => {
    expect(preparerState('RUNNING').label).toBe('Running');
    expect(preparerState('QUEUED')).toEqual({ label: 'Queued', tone: 'waiting' });
  });
});

describe('aboutPreparerOf', () => {
  const event = (name: string, payload: object) => ({ name, payload: JSON.stringify(payload) });

  it('follows the target’s leases and the steps on it, and no other target’s', () => {
    for (const name of [
      'TargetLeaseChanged',
      'ReleaseRequestStepChanged',
      'shadow.ReleaseRequestStepChanged',
    ]) {
      expect(aboutPreparerOf(event(name, { targetId: 'id-1', targetName: 'lab' }), 'lab')).toBe(
        true,
      );
      expect(aboutPreparerOf(event(name, { targetId: 'id-2', targetName: 'ws' }), 'lab')).toBe(
        false,
      );
      expect(aboutPreparerOf(event(name, {}), 'lab')).toBe(false);
      // Its publisher does not know the name: it may be this target's.
      expect(aboutPreparerOf(event(name, { targetId: 'id-1' }), 'lab')).toBe(true);
    }
    expect(aboutPreparerOf(event('TargetLoginChanged', { targetName: 'lab' }), 'lab')).toBe(false);
  });
});
