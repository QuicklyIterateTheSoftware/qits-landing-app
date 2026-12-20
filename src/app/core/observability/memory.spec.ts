import type { MemoryServiceRow } from './observability.consumes';
import {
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

describe('memory pressure (qits-3830)', () => {
  it('reads an OOM kill as the worst, whatever the peak', () => {
    const row = { peakBytes: 10 * MiB, limitBytes: 512 * MiB, oomKills: 1, limitHits: 0 };
    expect(pressureOf(row)).toBe('oom');
    expect(pressureLabel('oom')).toBe('OOM-killed');
    expect(pressureTone('oom')).toBe('failed');
  });

  it('reads a hit limit, or a peak at it, as at the limit', () => {
    expect(pressureOf({ peakBytes: 100 * MiB, limitBytes: 256 * MiB, limitHits: 3 })).toBe('limit');
    expect(pressureOf({ peakBytes: 256 * MiB, limitBytes: 256 * MiB, limitHits: 0 })).toBe('limit');
    expect(pressureLabel('limit')).toBe('at limit');
    expect(pressureTone('limit')).toBe('waiting');
  });

  it('reads a peak at 90% of the limit or more as near it, below as headroom', () => {
    expect(pressureOf({ peakBytes: 231 * MiB, limitBytes: 256 * MiB })).toBe('near');
    expect(pressureOf({ peakBytes: 200 * MiB, limitBytes: 256 * MiB })).toBe('ok');
    expect(pressureLabel('ok')).toBe('');
    expect(pressureTone('ok')).toBe('ok');
  });

  it('reads no limit as unlimited, and no peak as not measured', () => {
    expect(pressureOf({ peakBytes: 50_000_000, limitBytes: null as unknown as number })).toBe(
      'unlimited',
    );
    expect(pressureOf({ peakBytes: null as unknown as number, limitBytes: 256 * MiB })).toBe(
      'unmeasured',
    );
    expect(pressureLabel('unlimited')).toBe('no limit');
    expect(pressureTone('unmeasured')).toBe('neutral');
  });

  it('orders the services worst first, then by share of the limit, then by peak and name', () => {
    const rows = byPressure([
      service('roomy', { peakBytes: 100 * MiB, limitBytes: 512 * MiB }),
      service('unlimited-big', { peakBytes: 900 * MiB }),
      service('unlimited-small', { peakBytes: 90 * MiB }),
      service('tight', { peakBytes: 240 * MiB, limitBytes: 256 * MiB }),
      service('killed', { peakBytes: 100 * MiB, limitBytes: 512 * MiB, oomKills: 2 }),
      service('squeezed', { peakBytes: 256 * MiB, limitBytes: 256 * MiB, limitHits: 9 }),
      service('half', { peakBytes: 256 * MiB, limitBytes: 512 * MiB }),
    ]);
    expect(rows.map((row) => row.service)).toEqual([
      'killed',
      'squeezed',
      'tight',
      'half',
      'roomy',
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
    expect(sharePercent({ peakBytes: 260_000_000, limitBytes: 268_435_456 })).toBe('97%');
    expect(sharePercent({ peakBytes: 260_000_000 })).toBe('');
    expect(barWidth({ peakBytes: 128 * MiB, limitBytes: 256 * MiB })).toBe(50);
    expect(barWidth({ peakBytes: 300 * MiB, limitBytes: 256 * MiB })).toBe(100);
    expect(barWidth({ peakBytes: 300 * MiB })).toBe(0);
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
