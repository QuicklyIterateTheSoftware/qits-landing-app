import { nodesGoldenMaster } from '../../../testing/golden-masters';
import { resourcesView } from './node-resources';
import { busiestCpu, formatBytePair, useBars, useTone } from './node-use';
import type { NodeResourcesEntry } from './nodes.consumes';

/** laptop is current, platform's values are 2 minutes old, spare has none. */
const [laptop, platform, spare] = nodesGoldenMaster<NodeResourcesEntry[]>(
  'the resources of nodes, asked by an agent of the platform',
  'listNodeResources',
);

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

const withCpu = (entry: NodeResourcesEntry, busyPercent: number | null): NodeResourcesEntry => ({
  ...entry,
  cpu: { cores: 4, busyPercent },
  load: null,
});
const views = (...entries: NodeResourcesEntry[]) => entries.map((each) => resourcesView(each, 0));

describe('formatBytePair', () => {
  it('shares the unit when both values use the same one, and keeps both otherwise', () => {
    expect(formatBytePair(1 * GiB, 2 * GiB)).toBe('1.00 / 2.00 GiB');
    expect(formatBytePair(512 * MiB, 1 * GiB)).toBe('512 MiB / 1.00 GiB');
    expect(formatBytePair(0, 1 * GiB)).toBe('0 B / 1.00 GiB');
  });
});

describe('useBars', () => {
  it('draws three bars: CPU, segmented Memory, and Storage (no separate Containers row)', () => {
    const bars = useBars(laptop);
    expect(bars.map(({ label }) => label)).toEqual(['CPU', 'Memory', 'Storage']);

    const [cpu, memory, storage] = bars;
    expect(cpu).toMatchObject({
      label: 'CPU',
      percent: 17,
      text: '17.3% of 4 cores',
      title: 'The average of the last 30 s, of the host of its container',
      fields: ['cpu', 'load'],
    });

    expect(memory).toMatchObject({
      label: 'Memory',
      percent: 36,
      text: '2.76 / 7.76 GiB used · 1.50 GiB free',
      valueText: '2.76 / 7.76 GiB used, 3.00 GiB reserved, 1.50 GiB free',
      fields: ['memory', 'containerMemory', 'load'],
    });
    expect(memory.memory).toBeDefined();
    const seg = memory.memory!;
    expect(seg.overcommitted).toBe(false);
    expect(seg.segments.map((s) => s.key)).toEqual([
      'consumer:qits-release',
      'consumer:qits-workspaces',
      'host',
    ]);
    // qits-release: 2 GiB reserved of 7.76 GiB total, 1 GiB used (50% of its band)
    expect(seg.segments[0]).toMatchObject({
      label: 'Releases',
      kind: 'consumer',
      solidClass: 'bg-accent',
      softClass: 'bg-accent/30',
    });
    expect(seg.segments[0].widthPercent).toBeCloseTo(
      (2 * GiB * 100) / laptop.memory!.totalBytes,
      5,
    );
    expect(seg.segments[0].usedPercent).toBeCloseTo(50, 5);
    // qits-workspaces: 1 GiB reserved, 512 MiB used (50% of its band)
    expect(seg.segments[1]).toMatchObject({
      label: 'Workspaces',
      kind: 'consumer',
      solidClass: 'bg-special',
      softClass: 'bg-special/30',
    });
    expect(seg.segments[1].usedPercent).toBeCloseTo(50, 5);
    // Host: othersBytes
    expect(seg.segments[2]).toMatchObject({
      label: 'Host',
      kind: 'host',
      usedPercent: 100,
      solidClass: 'bg-fg-faint',
    });
    // Reserve: 2 GiB of 7.76 GiB
    expect(seg.reservePercent).toBeCloseTo((2 * GiB * 100) / laptop.memory!.totalBytes, 5);
    // Total filled + reserve stays within 100% (free headroom fills the remainder)
    const occupied = seg.segments.reduce((sum, s) => sum + s.widthPercent, 0) + seg.reservePercent;
    expect(occupied).toBeLessThan(100);
    expect(100 - occupied).toBeCloseTo(
      (laptop.containerMemory!.freeBytes * 100) / laptop.memory!.totalBytes,
      5,
    );
    expect(seg.legend.map((item) => item.text)).toEqual([
      'Releases 1.00 / 2.00 GiB',
      'Workspaces 512 MiB / 1.00 GiB',
      'Host 1.26 GiB',
      'Reserve 2.00 GiB',
    ]);
    // Full tooltip includes container note, allottedBytes when non-null, host, free, and reserve
    expect(memory.title).toContain('Memory: 2.76 GiB of 7.76 GiB (36%)');
    expect(memory.title).toContain(
      'This machine is a container: its own memory, not that of its host',
    );
    expect(memory.title).toContain(
      'qits-release: 1.00 GiB used of 2.00 GiB reserved, allotted 2.30 GiB',
    );
    expect(memory.title).toContain('qits-workspaces: 512 MiB used of 1.00 GiB reserved\n');
    expect(memory.title).toContain('Host & other: 1.26 GiB');
    expect(memory.title).toContain('Free for containers: 1.50 GiB of 5.76 GiB usable');
    expect(memory.title).toContain('Reserved for system: 2.00 GiB');

    expect(storage.label).toBe('Storage');
    expect(storage.text.startsWith(`${storage.percent}%, `)).toBe(true);
    expect(storage.title).toMatch(/^The fullest file system: \//);
  });

  it('renders host-only segmented memory when consumers is empty', () => {
    const [, memory] = useBars(platform);
    expect(memory.text).toBe('2.76 / 7.76 GiB used · 3.00 GiB free');
    expect(memory.memory?.segments.map((s) => s.key)).toEqual(['host']);
    expect(memory.memory?.legend.map((item) => item.text)).toEqual([
      'Host 2.76 GiB',
      'Reserve 2.00 GiB',
    ]);
    expect(memory.title).not.toContain('This machine is a container');
  });

  it('maps qits-deployments and cycles semantic palettes deterministically for other consumers', () => {
    const entry: NodeResourcesEntry = {
      ...platform,
      memory: { totalBytes: 20 * GiB, usedBytes: 8 * GiB, availableBytes: 12 * GiB },
      containerMemory: {
        usableBytes: 18 * GiB,
        limitsBytes: 10 * GiB,
        othersBytes: 2 * GiB,
        freeBytes: 6 * GiB,
        consumers: [
          {
            consumer: 'qits-deployments',
            limitsBytes: 4 * GiB,
            usedBytes: 2 * GiB,
            allottedBytes: null,
          },
          { consumer: 'alpha', limitsBytes: 2 * GiB, usedBytes: 1 * GiB, allottedBytes: null },
          { consumer: 'beta', limitsBytes: 2 * GiB, usedBytes: 1 * GiB, allottedBytes: null },
          { consumer: 'gamma', limitsBytes: 1 * GiB, usedBytes: 512 * MiB, allottedBytes: null },
          { consumer: 'delta', limitsBytes: 1 * GiB, usedBytes: 256 * MiB, allottedBytes: null },
        ],
      },
    };
    const seg = useBars(entry)[1].memory!;
    expect(seg.segments.slice(0, 5).map((s) => [s.label, s.solidClass, s.softClass])).toEqual([
      ['Deployments', 'bg-success', 'bg-success/30'],
      ['alpha', 'bg-warning-fill', 'bg-warning-fill/30'],
      ['beta', 'bg-code-annotation', 'bg-code-annotation/30'],
      ['gamma', 'bg-success', 'bg-success/30'],
      ['delta', 'bg-warning-fill', 'bg-warning-fill/30'],
    ]);
  });

  it('clamps inner consumer used fill to 100% when usedBytes exceeds limitsBytes', () => {
    const entry: NodeResourcesEntry = {
      ...platform,
      memory: { totalBytes: 10 * GiB, usedBytes: 4 * GiB, availableBytes: 6 * GiB },
      containerMemory: {
        usableBytes: 8 * GiB,
        limitsBytes: 2 * GiB,
        othersBytes: 1 * GiB,
        freeBytes: 5 * GiB,
        consumers: [
          {
            consumer: 'qits-release',
            limitsBytes: 2 * GiB,
            usedBytes: 3 * GiB,
            allottedBytes: null,
          },
        ],
      },
    };
    const seg = useBars(entry)[1].memory!;
    expect(seg.segments[0].widthPercent).toBeCloseTo(20, 5);
    expect(seg.segments[0].usedPercent).toBe(100);
  });

  it('scales overcommitted segments into usable memory without overflowing 100%', () => {
    const entry: NodeResourcesEntry = {
      ...platform,
      memory: { totalBytes: 10 * GiB, usedBytes: 7 * GiB, availableBytes: 3 * GiB },
      containerMemory: {
        usableBytes: 8 * GiB,
        limitsBytes: 8 * GiB,
        othersBytes: 2 * GiB,
        freeBytes: 0,
        consumers: [
          {
            consumer: 'qits-release',
            limitsBytes: 6 * GiB,
            usedBytes: 4 * GiB,
            allottedBytes: null,
          },
          {
            consumer: 'qits-workspaces',
            limitsBytes: 2 * GiB,
            usedBytes: 1 * GiB,
            allottedBytes: null,
          },
        ],
      },
    };
    const memory = useBars(entry)[1];
    const seg = memory.memory!;
    expect(seg.overcommitted).toBe(true);
    expect(memory.text).toBe('7.00 / 10.0 GiB used · 0 B free (over)');
    expect(seg.freeSummary).toBe('0 B free (over)');
    // committed = 10 GiB scaled into usable = 8 GiB (80% of 10 GiB total); reserve stays 20%
    expect(seg.reservePercent).toBeCloseTo(20, 5);
    const committedWidth = seg.segments.reduce((sum, s) => sum + s.widthPercent, 0);
    expect(committedWidth).toBeCloseTo(80, 5);
    expect(committedWidth + seg.reservePercent).toBeCloseTo(100, 5);
    expect(seg.segments[0].widthPercent).toBeCloseTo(48, 5);
    expect(seg.segments[1].widthPercent).toBeCloseTo(16, 5);
    expect(seg.segments[2].widthPercent).toBeCloseTo(16, 5);
    expect(memory.title).toContain('Free for containers: 0 B of 8.00 GiB usable (overcommitted)');
  });

  it('handles overcommit when usableBytes is zero by filling 100% with committed segments', () => {
    const entry: NodeResourcesEntry = {
      ...platform,
      memory: { totalBytes: 10 * GiB, usedBytes: 3 * GiB, availableBytes: 7 * GiB },
      containerMemory: {
        usableBytes: 0,
        limitsBytes: 2 * GiB,
        othersBytes: 2 * GiB,
        freeBytes: 0,
        consumers: [
          {
            consumer: 'qits-release',
            limitsBytes: 2 * GiB,
            usedBytes: 1 * GiB,
            allottedBytes: null,
          },
        ],
      },
    };
    const seg = useBars(entry)[1].memory!;
    expect(seg.overcommitted).toBe(true);
    expect(seg.reservePercent).toBe(0);
    expect(seg.segments.map((s) => s.widthPercent)).toEqual([50, 50]);
  });

  it('falls back to a single-fill memory bar when containerMemory is null', () => {
    const noContainerMem: NodeResourcesEntry = { ...laptop, containerMemory: null };
    const [, memory] = useBars(noContainerMem);
    expect(memory).toMatchObject({
      label: 'Memory',
      percent: 36,
      text: '2.76 GiB of 7.76 GiB (36%)',
      title: 'This machine is a container: its own memory, not that of its host',
      fields: ['memory', 'containerMemory', 'load'],
    });
    expect(memory.memory).toBeUndefined();

    const plainHost: NodeResourcesEntry = { ...platform, containerMemory: null };
    expect(useBars(plainHost)[1].title).toBeNull();
  });

  it('says what is not known instead of showing 0%', () => {
    expect(useBars(platform)[0]).toMatchObject({ percent: null, text: 'not known, 4 cores' });
    const bare: NodeResourcesEntry = {
      ...laptop,
      memory: null,
      containerMemory: null,
      fileSystems: [],
    };
    const [, memory, storage] = useBars(bare);
    expect(memory).toMatchObject({ percent: null, text: 'not known', title: null });
    expect(memory.memory).toBeUndefined();
    expect(storage).toMatchObject({ percent: null, text: 'not known', title: null });
  });

  it('takes the momentary share of an agent that sends no load', () => {
    expect(useBars(withCpu(laptop, 12.5))[0]).toMatchObject({
      percent: 13,
      text: '12.5% of 4 cores',
      title: null,
    });
  });

  it('says of a machine that is a container whose memory it shows, and of no other', () => {
    expect(useBars(laptop)[1].title).toContain(
      'This machine is a container: its own memory, not that of its host',
    );
    const { average, busy, waiting } = laptop.load!;
    const machine: NodeResourcesEntry = {
      ...laptop,
      load: {
        seconds: 30,
        average: { ...average!, of: 'machine' },
        busy: { ...busy!, of: 'machine' },
        waiting: { ...waiting!, of: 'machine' },
      },
    };
    expect(useBars(machine)[1].title).not.toContain('This machine is a container');
    expect(useBars(platform)[1].title).not.toContain('This machine is a container');
  });

  it('has no bars for a machine that has sent nothing', () => {
    expect(useBars(spare)).toEqual([]);
  });
});

describe('busiestCpu', () => {
  it('takes the highest share of the current values only', () => {
    expect(busiestCpu(views(laptop, withCpu(laptop, 71.6), withCpu(platform, 99), spare))).toBe(72);
  });

  it('goes by the last 30 s, not by a moment', () => {
    const burst = { ...laptop, cpu: { cores: 4, busyPercent: 97 } };
    expect(busiestCpu(views(burst))).toBe(17);
  });

  it('is null while no share is known', () => {
    expect(busiestCpu(views(withCpu(laptop, null), withCpu(platform, 99), spare))).toBeNull();
    expect(busiestCpu([])).toBeNull();
  });
});

describe('useTone', () => {
  it.each([
    [null, 'calm'],
    [69, 'calm'],
    [70, 'warning'],
    [89, 'warning'],
    [90, 'danger'],
  ] as const)('%s reads %s', (percent, tone) => expect(useTone(percent)).toBe(tone));
});
