import {
  busiestCpu,
  bytesLabel,
  cpuPercent,
  fleetReleaseUse,
  percentOf,
  releaseUse,
  usageTone,
} from './target-usage';
import type { TargetUsage } from './targets.consumes';

const GIB = 1024 ** 3;

/** A node as qits-system lists it. */
const node = (name: string, busyPercent: number | null, online = true): TargetUsage => ({
  name,
  online,
  connectionState: online ? 'CONNECTED' : 'DISCONNECTED',
  cpu: { busyPercent, cores: 8 },
  memory: { usedBytes: 4 * GIB, totalBytes: 16 * GIB },
  storage: { usedBytes: 100 * GIB, totalBytes: 400 * GIB },
  releaseMemory: null,
  leases: { running: 1, queued: 0 },
  sampledAt: '2026-12-15T10:00:00Z',
});

describe('target usage', () => {
  it('shows the busiest online node only', () => {
    expect(busiestCpu([node('a', 20.4), node('b', 61.6), node('c', 95, false)])).toBe(62);
    expect(busiestCpu([node('a', null)])).toBeNull();
    expect(busiestCpu([])).toBeNull();
  });

  it('works out shares, bytes and tones', () => {
    expect(percentOf(4, 16)).toBe(25);
    expect(percentOf(4, 0)).toBeNull();
    expect(percentOf(undefined, 16)).toBeNull();
    expect(percentOf(20, 16)).toBe(100);
    expect(cpuPercent(node('a', 33.6))).toBe(34);
    expect(bytesLabel(12 * GIB)).toBe('12.0 GiB');
    expect(bytesLabel(512 * 1024 ** 2)).toBe('512.0 MiB');
    expect(bytesLabel(undefined)).toBe('–');
    expect(usageTone(null)).toBe('calm');
    expect(usageTone(69)).toBe('calm');
    expect(usageTone(70)).toBe('warning');
    expect(usageTone(90)).toBe('danger');
  });

  /** A node offering `total` MB of release memory, `used` of it leased. */
  const offering = (
    name: string,
    release: { total: number; used: number } | null,
    online = true,
  ): TargetUsage => ({ ...node(name, 10, online), releaseMemory: release });

  it('reads a node’s release memory, none while it offers 0 MB or nothing', () => {
    expect(releaseUse(offering('a', { total: 8000, used: 4000 }))).toEqual({
      used: 4000,
      total: 8000,
    });
    expect(releaseUse(offering('a', { total: 8000, used: 0 }))).toEqual({ used: 0, total: 8000 });
    expect(releaseUse(offering('a', { total: 0, used: 0 }))).toBeNull();
    expect(releaseUse(offering('a', null))).toBeNull();
  });

  it('sums the release memory of the online nodes offering more than 0 MB', () => {
    expect(
      fleetReleaseUse([
        offering('a', { total: 8000, used: 4000 }),
        offering('b', { total: 4000, used: 1000 }),
        offering('c', { total: 0, used: 0 }),
        offering('d', null),
        // An offline node is left out.
        offering('e', { total: 8000, used: 2000 }, false),
      ]),
    ).toEqual({ used: 5000, total: 12000 });
  });

  it('has no fleet release memory while no online node offers any', () => {
    expect(
      fleetReleaseUse([
        offering('a', null),
        offering('b', { total: 0, used: 0 }),
        offering('c', { total: 8000, used: 4000 }, false),
      ]),
    ).toBeNull();
    expect(fleetReleaseUse([])).toBeNull();
  });
});
