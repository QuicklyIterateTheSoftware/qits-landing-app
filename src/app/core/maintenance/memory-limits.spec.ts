import { maintenanceGoldenMaster } from '../../../testing/golden-masters';
import type { MemoryLimitDecision, MemoryLimits } from './maintenance.consumes';
import {
  byApplication,
  decisionLabel,
  decisionTone,
  decisionWhy,
  headroomClass,
  headroomLabel,
  headroomPercent,
  memoryFigure,
} from './memory-limits';

/** "memory-limit decisions for three deployed applications": a KEEP at a floor, a NO_LIMIT, a RAISE_OOM. */
const THREE = 'memory-limit decisions for three deployed applications';

const recorded = (): MemoryLimits =>
  maintenanceGoldenMaster<MemoryLimits>(THREE, 'getMemoryLimits');

/** The recorded decision of `application`. */
const of = (application: string): MemoryLimitDecision => {
  const decision = (recorded().decisions ?? []).find((d) => d.application === application);
  if (!decision) throw new Error(`no recorded decision of ${application}`);
  return decision;
};

describe('memory-limits', () => {
  it('says each recorded decision in a few words, coloured by how it stands', () => {
    const oom = of('contract-service');
    expect(decisionLabel(oom)).toBe('Raise to 384m');
    expect(decisionTone(oom.reason)).toBe('failed');
    const kept = of('contract-database-private');
    expect(decisionLabel(kept)).toBe('Keep 512m');
    expect(decisionTone(kept.reason)).toBe('ok');
    const none = of('contract-database');
    expect(decisionLabel(none)).toBe('No limit declared');
    expect(decisionTone(none.reason)).toBe('neutral');
  });

  it('says every other reason', () => {
    const at = (reason: MemoryLimitDecision['reason'], proposed: string | null = null) =>
      decisionLabel({ reason, proposed, current: '256m' });
    expect(at('RAISE_SQUEEZED', '384m')).toBe('Raise to 384m');
    expect(at('RAISE_PEAK', '384m')).toBe('Raise to 384m');
    expect(at('RAISE_FLOOR', '512m')).toBe('Raise to 512m');
    expect(at('LOWER', '128m')).toBe('Lower to 128m');
    expect(at('HELD_GATE')).toBe('Held at 256m');
    expect(at('HELD_BUDGET')).toBe('Held at 256m');
    expect(at('NO_HISTORY')).toBe('No history yet');
    expect(at('DISABLED')).toBe('Opted out');
    expect(
      ['RAISE_SQUEEZED', 'HELD_GATE', 'HELD_BUDGET', 'LOWER', 'DISABLED'].map((r) =>
        decisionTone(r as MemoryLimitDecision['reason']),
      ),
    ).toEqual(['waiting', 'waiting', 'waiting', 'ok', 'neutral']);
  });

  it('explains a decision by the rule’s sentence, a held one by what holds it', () => {
    expect(decisionWhy(of('contract-service'))).toBe(
      'OOM-killed at 256m within 2025-12-23..2026-01-01: a peak at the limit +10% asks for 384m',
    );
    expect(
      decisionWhy({
        reason: 'HELD_GATE',
        heldBecause: 'waiting for 24 h of 2026.1220.94307',
        explanation: 'the 10-day peak asks for 384m',
      }),
    ).toBe('held because waiting for 24 h of 2026.1220.94307');
    // A held decision naming nothing falls back to the rule's sentence.
    expect(decisionWhy({ reason: 'HELD_BUDGET', heldBecause: null, explanation: 'x' })).toBe('x');
  });

  it('gives the headroom as limit − working set, and its share of the limit', () => {
    const oom = of('contract-service');
    // 256 MiB limit, 240 MiB working set: 16 MiB, 6% of the limit, tight.
    expect(memoryFigure(oom.workingSetPeakBytes)).toBe('240 MiB');
    expect(headroomPercent(oom)).toBe(6);
    expect(headroomLabel(oom)).toBe('16.0 MiB (6%)');
    expect(headroomClass(oom)).toBe('text-warning-strong');
    const kept = of('contract-database-private');
    expect(headroomLabel(kept)).toBe('412 MiB (80%)');
    expect(headroomClass(kept)).toBe('text-fg');
    // No limit declared: no peak, no headroom.
    const none = of('contract-database');
    expect(memoryFigure(none.workingSetPeakBytes)).toBe('—');
    expect(headroomLabel(none)).toBe('—');
    // A working set above the limit is drawn below zero.
    const over = { headroomBytes: -16 * 1024 * 1024, currentBytes: 256 * 1024 * 1024 };
    expect(headroomLabel(over)).toBe('−16.0 MiB (−6%)');
    expect(headroomClass(over)).toBe('text-danger-strong');
  });

  it('orders the decisions by application', () => {
    expect(byApplication(recorded().decisions ?? []).map((d) => d.application)).toEqual([
      'contract-database',
      'contract-database-private',
      'contract-service',
    ]);
  });
});
