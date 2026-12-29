import { nodesGoldenMaster } from '../../../testing/golden-masters';
import {
  ageLabel,
  busyLine,
  cpuBadge,
  cpuLine,
  cpuWaitLine,
  diskWaitLine,
  fileSystemLine,
  fullest,
  loadLine,
  memoryLine,
  resourcesView,
  staleLabel,
  usedPercent,
  usedShare,
} from './node-resources';
import type { NodeResourcesEntry } from './nodes.consumes';

const [LAPTOP, PLATFORM, SPARE] = nodesGoldenMaster<NodeResourcesEntry[]>(
  'the resources of nodes, asked by an agent of the platform',
  'listNodeResources',
);
const disk = (mountPoint: string, usedBytes: number, availableBytes: number) => ({
  mountPoint,
  usedBytes,
  availableBytes,
  sizeBytes: 1000,
});
const busy = (busyPercent: number | null) => ({ ...LAPTOP, cpu: { cores: 1, busyPercent } });

describe('the resources of a node', () => {
  it.each([
    [0, 'current', 5],
    [55, 'current', 60],
    [56, 'out-of-date', 61],
    [-30, 'current', 5],
  ])('%i s after the answer, values of 5 s are %s', (passed, state, ageSeconds) => {
    expect(resourcesView(LAPTOP, passed)).toEqual({ entry: LAPTOP, state, ageSeconds });
  });

  it('keeps what the service calls out of date or missing', () => {
    expect(resourcesView({ ...PLATFORM, ageSeconds: 10 }, 0).state).toBe('out-of-date');
    expect(resourcesView(SPARE, 500)).toEqual({
      entry: SPARE,
      state: 'missing',
      ageSeconds: null,
    });
  });

  it('says an age, and only of old values that they are out of date', () => {
    expect([0, 59, 60, 3599, 3600, 90_000].map(ageLabel)).toEqual([
      'less than a minute ago',
      'less than a minute ago',
      '1m ago',
      '59m ago',
      '1h ago',
      '1d ago',
    ]);
    expect(staleLabel(resourcesView(LAPTOP, 0))).toBeNull();
    expect(staleLabel(resourcesView(SPARE, 0))).toBeNull();
    expect(staleLabel(resourcesView(PLATFORM, 60))).toBe('Out of date, received 3m ago');
  });

  it('says the CPU: a real 0 is 0%, a missing value is not', () => {
    expect(cpuLine(LAPTOP)).toBe('12.5% of 4 cores');
    expect(cpuLine(busy(0))).toBe('0% of 1 core');
    expect(cpuLine(busy(null))).toBe('not known, 1 core');
    expect(cpuLine(SPARE)).toBe('not known');
  });

  it('says the load, and of what each figure is', () => {
    // The recorded laptop is an LXC whose work waits for its disk; platform's agent is an older one.
    expect(loadLine(LAPTOP)).toBe('23.7 on 12 CPUs, of the host of its container');
    expect(busyLine(LAPTOP)).toBe('17.3% in the last 30 s, of the host of its container');
    expect(diskWaitLine(LAPTOP)).toBe(
      '93.4% of the last 30 s, 71.5% with nothing else going on, of the container alone',
    );
    expect(cpuWaitLine(LAPTOP)).toBe('1.2% of the last 30 s, of the container alone');
    const lines = [loadLine, busyLine, diskWaitLine, cpuWaitLine];
    const unknown = { seconds: null, average: null, busy: null, waiting: null };
    for (const entry of [PLATFORM, SPARE, { ...LAPTOP, load: unknown }]) {
      expect(lines.map((line) => line(entry))).toEqual(lines.map(() => 'not known'));
    }
    const of = 'machine' as const;
    const idle = {
      seconds: 5,
      average: { oneMinute: 0, cpus: null, of },
      busy: { percent: 0, of },
      waiting: { cpuPercent: null, ioPercent: 0, allIoPercent: null, of },
    };
    expect(lines.map((line) => line({ ...LAPTOP, load: idle }))).toEqual([
      '0',
      '0% in the last 5 s',
      '0% of the last 5 s',
      'not known',
    ]);
  });

  it('says the memory', () => {
    expect(memoryLine(LAPTOP)).toBe('2.76 GiB of 7.76 GiB (36%)');
    expect(memoryLine(SPARE)).toBe('not known');
  });

  it('counts how full a file system is as df does, without what is reserved for root', () => {
    // 700 of 1000 are used, and nobody but root can write any more.
    expect(usedShare(disk('/', 700, 0))).toBe('100%');
    expect(usedShare(disk('/', 1, 899))).toBe('1%');
    expect(usedShare(disk('/', 0, 900))).toBe('0%');
    expect(usedPercent(disk('/', 0, 0))).toBeNull();
    expect(usedShare(disk('/', 0, 0))).toBe('not known');
    expect(fileSystemLine(LAPTOP.fileSystems[0])).toBe('42%, 92.0 GiB of 233 GiB');
  });

  it('finds the fullest file system by its share, not by its bytes', () => {
    const fileSystems = [disk('/none', 0, 0), disk('/', 400, 500), disk('/srv', 90, 10)];
    expect(fullest({ ...LAPTOP, fileSystems })?.mountPoint).toBe('/srv');
    expect(fullest({ ...LAPTOP, fileSystems: [disk('/a', 5, 5), disk('/b', 5, 5)] })).toEqual(
      disk('/a', 5, 5),
    );
    expect(fullest(SPARE)).toBeUndefined();
  });

  it('puts the CPU on a card, with its age when it is old and a dash when it is not known', () => {
    expect(cpuBadge(resourcesView(LAPTOP, 0))).toEqual({
      text: '13%',
      age: null,
      title: 'CPU utilization: 12.5%',
    });
    expect(cpuBadge(resourcesView(LAPTOP, 120))).toEqual({
      text: '13%',
      age: '2m ago',
      title: 'CPU utilization: 12.5%. Out of date, received 2m ago',
    });
    const unknown = { text: '–', age: null, title: 'CPU utilization: not known' };
    for (const view of [undefined, resourcesView(PLATFORM, 0), resourcesView(SPARE, 0)]) {
      expect(cpuBadge(view)).toEqual(unknown);
    }
    expect(cpuBadge(resourcesView(busy(0), 0)).text).toBe('0%');
  });
});
