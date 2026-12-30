import { nodesGoldenMaster } from '../../../testing/golden-masters';
import { resourcesView } from './node-resources';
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
  load: null,
});
const views = (...entries: NodeResourcesEntry[]) => entries.map((each) => resourcesView(each, 0));

describe('useBars', () => {
  it('draws the CPU, the memory, the fullest file system and the memory for containers', () => {
    const [cpu, memory, storage, containers] = useBars(laptop);
    expect(cpu).toMatchObject({
      label: 'CPU',
      percent: 17,
      text: '17.3% of 4 cores',
      title: 'The average of the last 30 s, of the host of its container',
    });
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

  it('takes the momentary share of an agent that sends no load', () => {
    expect(useBars(withCpu(laptop, 12.5))[0]).toMatchObject({
      percent: 13,
      text: '12.5% of 4 cores',
      title: null,
    });
  });

  it('says of a machine that is a container whose memory it shows, and of no other', () => {
    expect(useBars(laptop)[1].title).toBe(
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
    expect(useBars(machine)[1].title).toBeNull();
    expect(useBars(platform)[1].title).toBeNull();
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
