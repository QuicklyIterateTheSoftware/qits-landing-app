import { releaseRequest } from '../../../testing/release-request';
import type { ListedTest } from './test-report.consumes';
import {
  buildRuns,
  change,
  coverageFigure,
  filterTests,
  suiteTotals,
  testFigures,
  testRows,
  testTime,
} from './test-report';

const test = (position: number, name: string, over: Partial<ListedTest> = {}): ListedTest => ({
  position,
  suite: 'clock',
  name,
  status: 'passed',
  durationMs: 10,
  message: '',
  ...over,
});

describe('test report', () => {
  it('names tests of one suite and name by their position in the report, not in the list', () => {
    const rows = testRows([
      test(5, 'ticks', { status: 'failed' }),
      test(2, 'ticks'),
      test(3, 'ticks', { suite: 'other' }),
    ]);
    expect(rows.map(({ suite, nth }) => [suite, nth])).toEqual([
      ['clock', 2],
      ['clock', 1],
      ['other', 1],
    ]);
    expect(new Set(rows.map(({ key }) => key)).size).toBe(3);
    expect(testRows(null)).toEqual([]);
  });

  it('searches suite and name in any case, counts errors as failed and keeps the open test', () => {
    const rows = testRows([
      test(1, 'Ticks', { status: 'failed' }),
      test(2, 'reads', { status: 'error', suite: 'api/Zone' }),
      test(3, 'waits', { status: 'skipped' }),
      test(4, 'shows'),
    ]);
    const names = (
      ...asked: Parameters<typeof filterTests> extends [unknown, ...infer R] ? R : never
    ) => filterTests(rows, ...asked).map(({ name }) => name);
    expect(names('all', ' ', undefined)).toEqual(['Ticks', 'reads', 'waits', 'shows']);
    expect(names('failed', '', undefined)).toEqual(['Ticks', 'reads']);
    expect(names('skipped', '', undefined)).toEqual(['waits']);
    expect(names('all', 'ZONE', undefined)).toEqual(['reads']);
    expect(names('passed', 'tick', undefined)).toEqual([]);
    expect(names('failed', 'tick', rows[3].key)).toEqual(['Ticks', 'shows']);
  });

  it('adds up each suite, the failing and then the slow ones first', () => {
    const rows = testRows([
      test(1, 'a', { suite: 'fast' }),
      test(2, 'b', { suite: 'slow', durationMs: 900 }),
      test(3, 'c', { suite: 'broken', status: 'error' }),
      test(4, 'd', { suite: 'broken', status: 'skipped', durationMs: 0 }),
    ]);
    expect(suiteTotals(rows)).toEqual([
      { suite: 'broken', tests: 2, failed: 1, skipped: 1, durationMs: 10 },
      { suite: 'slow', tests: 1, failed: 0, skipped: 0, durationMs: 900 },
      { suite: 'fast', tests: 1, failed: 0, skipped: 0, durationMs: 10 },
    ]);
  });

  it('says a time and a change', () => {
    expect([0, 999, 1250, 125_000].map(testTime)).toEqual(['0 ms', '999 ms', '1.3 s', '2 min 5 s']);
    expect([change(5, 3), change(3, 5), change(3, 3), change(900, 1320, testTime)]).toEqual([
      '+2',
      '−2',
      '±0',
      '−420 ms',
    ]);
  });

  it('compares the figures; only failures and coverage get worse or better', () => {
    const now = { tests: 4, failed: 2, skipped: 1, durationMs: 1320, lines: 40, covered: 31 };
    const before = { tests: 3, failed: 0, skipped: 1, durationMs: 900, lines: 38, covered: 30 };
    expect(testFigures(now, before)).toEqual([
      { label: 'Tests', value: '4', change: '+1', tone: undefined },
      { label: 'Failed', value: '2', change: '+2', tone: 'worse' },
      { label: 'Skipped', value: '1', change: '±0', tone: undefined },
      { label: 'Test time', value: '1.3 s', change: '+420 ms', tone: undefined },
      { label: 'Coverage', value: '77.5%', change: '−1.4 points', tone: 'worse' },
    ]);
    expect(testFigures(before, now)[1].tone).toBe('better');
    expect(testFigures(now, null)[0]).toEqual({ label: 'Tests', value: '4' });
  });

  it('rounds no coverage to all or nothing, and compares only what was measured', () => {
    const measured = (lines: number | null, covered: number | null) => ({
      tests: 1,
      failed: 0,
      skipped: 0,
      durationMs: 1,
      lines,
      covered,
    });
    const value = (lines: number | null, covered: number | null) =>
      coverageFigure(measured(lines, covered), measured(null, null));
    expect(value(null, null)).toEqual({ label: 'Coverage', value: 'Not measured' });
    expect([value(10000, 9999), value(10000, 1), value(5, 5), value(5, 0)]).toEqual([
      { label: 'Coverage', value: '99.9%' },
      { label: 'Coverage', value: '0.1%' },
      { label: 'Coverage', value: '100.0%' },
      { label: 'Coverage', value: '0.0%' },
    ]);
    expect(coverageFigure(measured(10000, 5001), measured(10000, 5000))).toEqual({
      label: 'Coverage',
      value: '50.0%',
      change: '±0.0 points',
      tone: undefined,
    });
  });

  it('knows a running build from one that ended', () => {
    const request = releaseRequest();
    const qa = (state: string) => ({
      pipeline: {
        ...request.pipeline!,
        phases: request.pipeline!.phases.map((phase) =>
          phase.phase === 'QA' ? { ...phase, state } : phase,
        ),
      },
      buildVerdict: null,
    });
    expect(buildRuns(request)).toBe(false);
    expect(buildRuns(qa('RUNNING'))).toBe(true);
    expect(buildRuns(qa('PENDING'))).toBe(false);
  });
});
