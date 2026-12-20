import type { MemoryServiceRow } from './observability.consumes';
import {
  anonBytes,
  barWidth,
  byPressure,
  counted,
  memoryBytes,
  memoryDaysLabel,
  memoryDaysOf,
  pressureLabel,
  pressureOf,
  pressureTone,
  sharePercent,
  versionDays,
} from './memory';

const MiB = 1024 * 1024;

/** A service's figures; nothing hit, no kill, unless given. */
const service = (name: string, figures: Partial<MemoryServiceRow> = {}): MemoryServiceRow => ({
  service: name,
  oomKills: 0,
  limitHits: 0,
  ...figures,
});

describe('memory pressure (qits-3830, judged on peak anon since qits-4289)', () => {
  it('reads an OOM kill as the worst, whatever the peak', () => {
    const row = { workingSetPeakBytes: 10 * MiB, limitBytes: 512 * MiB, oomKills: 1, limitHits: 0 };
    expect(pressureOf(row)).toBe('oom');
    expect(pressureLabel('oom')).toBe('OOM-killed');
    expect(pressureTone('oom')).toBe('failed');
  });

  it('reads a peak anon at the limit, or a hit limit with anon near it, as at the limit', () => {
    expect(pressureOf({ workingSetPeakBytes: 256 * MiB, limitBytes: 256 * MiB })).toBe('limit');
    expect(
      pressureOf({ workingSetPeakBytes: 240 * MiB, limitBytes: 256 * MiB, limitHits: 3 }),
    ).toBe('limit');
    expect(pressureLabel('limit')).toBe('at limit');
    expect(pressureTone('limit')).toBe('waiting');
  });

  it('reads a peak anon at 90% of the limit or more as near it, below as headroom', () => {
    expect(pressureOf({ workingSetPeakBytes: 231 * MiB, limitBytes: 256 * MiB })).toBe('near');
    expect(pressureOf({ workingSetPeakBytes: 200 * MiB, limitBytes: 256 * MiB })).toBe('ok');
    expect(pressureLabel('ok')).toBe('');
    expect(pressureTone('ok')).toBe('ok');
  });

  it('does not read a cgroup peak at the limit, nor cache reclaim hits, as pressure', () => {
    // qits-githost-goservice on 2026-12-20: the page cache fills its 256 MiB, the process uses 16.
    const cached = {
      peakBytes: 256 * MiB,
      workingSetPeakBytes: 16 * MiB,
      limitBytes: 256 * MiB,
      limitHits: 1_490_000,
    };
    expect(pressureOf(cached)).toBe('ok');
    expect(sharePercent(cached)).toBe('6%');
    expect(barWidth(cached)).toBe(6.3);
  });

  it('reads a cgroup peak without anon memory as unknown, never as headroom', () => {
    const old = { peakBytes: 200 * MiB, workingSetPeakBytes: null as unknown as number };
    expect(pressureOf({ ...old, limitBytes: 256 * MiB })).toBe('unknown');
    expect(pressureLabel('unknown')).toBe('anon unknown');
    expect(pressureTone('unknown')).toBe('neutral');
    expect(sharePercent({ ...old, limitBytes: 256 * MiB })).toBe('');
    expect(barWidth({ ...old, limitBytes: 256 * MiB })).toBe(0);
    expect(anonBytes(old)).toBe('unknown');
    expect(anonBytes({ workingSetPeakBytes: 16 * MiB })).toBe('16.0 MiB');
  });

  it('reads no limit as unlimited, and no peak at all as not measured', () => {
    expect(pressureOf({ peakBytes: 50_000_000, limitBytes: null as unknown as number })).toBe(
      'unlimited',
    );
    expect(pressureOf({ workingSetPeakBytes: 50_000_000 })).toBe('unlimited');
    expect(pressureOf({ limitBytes: 256 * MiB })).toBe('unmeasured');
    expect(pressureLabel('unlimited')).toBe('no limit');
    expect(pressureTone('unmeasured')).toBe('neutral');
  });

  it('orders the services worst first, then by share of the limit, then by peak and name', () => {
    const rows = byPressure([
      service('roomy', { workingSetPeakBytes: 100 * MiB, limitBytes: 512 * MiB }),
      service('unlimited-big', { workingSetPeakBytes: 900 * MiB }),
      service('unlimited-small', { workingSetPeakBytes: 90 * MiB }),
      service('tight', { workingSetPeakBytes: 240 * MiB, limitBytes: 256 * MiB }),
      service('killed', { workingSetPeakBytes: 100 * MiB, limitBytes: 512 * MiB, oomKills: 2 }),
      service('squeezed', { workingSetPeakBytes: 256 * MiB, limitBytes: 256 * MiB, limitHits: 9 }),
      service('half', { workingSetPeakBytes: 256 * MiB, limitBytes: 512 * MiB }),
      service('cached', {
        peakBytes: 256 * MiB,
        workingSetPeakBytes: 16 * MiB,
        limitBytes: 256 * MiB,
        limitHits: 99,
      }),
      service('old', { peakBytes: 256 * MiB, limitBytes: 256 * MiB }),
    ]);
    expect(rows.map((row) => row.service)).toEqual([
      'killed',
      'squeezed',
      'tight',
      'half',
      'roomy',
      'cached',
      'old',
      'unlimited-big',
      'unlimited-small',
    ]);
  });
});

describe('memory figures (qits-3830)', () => {
  it('shows bytes in binary units, and a dash for none', () => {
    expect(memoryBytes(256 * MiB)).toBe('256 MiB');
    expect(memoryBytes(null)).toBe('—');
    expect(memoryBytes(undefined)).toBe('—');
  });

  it('shows the share of the limit, and caps the bar at the full track', () => {
    expect(sharePercent({ workingSetPeakBytes: 260_000_000, limitBytes: 268_435_456 })).toBe('97%');
    expect(sharePercent({ workingSetPeakBytes: 260_000_000 })).toBe('');
    expect(sharePercent({ peakBytes: 260_000_000, limitBytes: 268_435_456 })).toBe('');
    expect(barWidth({ workingSetPeakBytes: 128 * MiB, limitBytes: 256 * MiB })).toBe(50);
    expect(barWidth({ workingSetPeakBytes: 300 * MiB, limitBytes: 256 * MiB })).toBe(100);
    expect(barWidth({ workingSetPeakBytes: 300 * MiB })).toBe(0);
  });

  it('counts with the right noun', () => {
    expect(counted(1, 'OOM kill', 'OOM kills')).toBe('1 OOM kill');
    expect(counted(7, 'limit hit', 'limit hits')).toBe('7 limit hits');
    expect(counted(undefined, 'limit hit', 'limit hits')).toBe('0 limit hits');
  });

  it('shows the days a version ran, one day once', () => {
    expect(versionDays({ firstDay: '2025-12-30', lastDay: '2025-12-31' })).toBe(
      '2025-12-30 – 2025-12-31',
    );
    expect(versionDays({ firstDay: '2026-01-01', lastDay: '2026-01-01' })).toBe('2026-01-01');
  });

  it('offers the windows, the default for anything else', () => {
    expect(memoryDaysOf('7')).toBe(7);
    expect(memoryDaysOf('3')).toBe(10);
    expect(memoryDaysOf(null)).toBe(10);
    expect(memoryDaysLabel(1)).toBe('Today');
    expect(memoryDaysLabel(35)).toBe('35 days');
  });
});
