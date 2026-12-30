import { nodesGoldenMaster } from '../../../testing/golden-masters';
import { busiestCpu, useBars, useTone } from './node-use';
import type { NodeResourcesEntry } from './nodes.consumes';

/** laptop is current, platform's values are 2 minutes old, spare has none. */
const [laptop, platform, spare] = nodesGoldenMaster<NodeResourcesEntry[]>(
  'the resources of nodes, asked by an agent of the platform',
  'listNodeResources',
);

const withCpu = (entry: NodeResourcesEntry, busyPercent: number | null): NodeResourcesEntry => ({
  ...entry,
  cpu: { cores: 4, busyPercent },
});

describe('useBars', () => {
  it('draws the CPU, the memory, the fullest file system and the memory for containers', () => {
    const [cpu, memory, storage, containers] = useBars(laptop);
    expect(cpu).toMatchObject({ label: 'CPU', percent: 13, text: '12.5% of 4 cores' });
    expect(memory).toMatchObject({ label: 'Memory', percent: 36 });
    expect(memory.text).toMatch(/GiB of .* GiB \(36%\)$/);
    expect(storage.label).toBe('Storage');
    expect(storage.text.startsWith(`${storage.percent}%, `)).toBe(true);
    expect(storage.title).toMatch(/^The fullest file system: \//);
    // 3 GiB of 5.76 GiB are free, so the rest is taken.
    expect(containers).toMatchObject({ label: 'Containers', percent: 48 });
    expect(containers.text).toMatch(/^3.* GiB free of 5\.76 GiB$/);
  });

  it('says what is not known instead of showing 0%', () => {
    expect(useBars(platform)[0]).toMatchObject({ percent: null, text: 'not known, 4 cores' });
    const bare = { ...laptop, memory: null, containerMemory: null, fileSystems: [] };
    expect(
      useBars(bare)
        .slice(1)
        .map(({ percent, text }) => [percent, text]),
    ).toEqual(Array(3).fill([null, 'not known']));
  });

  it('has no bars for a machine that has sent nothing', () => {
    expect(useBars(spare)).toEqual([]);
  });
});

describe('busiestCpu', () => {
  it('takes the highest share of the current values only', () => {
    expect(busiestCpu([laptop, withCpu(laptop, 71.6), withCpu(platform, 99), spare])).toBe(72);
  });

  it('is null while no share is known', () => {
    expect(busiestCpu([withCpu(laptop, null), withCpu(platform, 99), spare])).toBeNull();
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
