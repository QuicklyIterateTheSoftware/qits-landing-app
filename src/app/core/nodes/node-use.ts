import { formatBytes } from '$core/artifacts/artifact-listings';
import {
  cpuLine,
  fileSystemLine,
  fullest,
  inContainer,
  memoryLine,
  steadyCpu,
  usedPercent,
  type NodeResourcesView,
} from './node-resources';
import type { NodeResourcesEntry } from './nodes.consumes';

/**
 * How busy the machines are, as the top bar's menu draws it (qits-3963, qits-5959): bars and one ring,
 * from what each node's agent last measured (`NODE_RESOURCES`). The words are those of the Nodes pages.
 */

/** How full a bar reads: calm below 70 %, a warning up to 90 %, danger above. */
export type UseTone = 'calm' | 'warning' | 'danger';

export function useTone(percent: number | null): UseTone {
  if (percent === null || percent < 70) return 'calm';
  return percent < 90 ? 'warning' : 'danger';
}

/** A share as a whole percent, 0..100; null when it is not known. */
const whole = (percent: number | null | undefined): number | null =>
  percent === null || percent === undefined
    ? null
    : Math.min(100, Math.max(0, Math.round(percent)));

const shareOf = (used: number, total: number): number | null =>
  total > 0 ? whole((100 * used) / total) : null;

/** One bar of a machine's row. */
export interface UseBar {
  readonly label: 'CPU' | 'Memory' | 'Storage' | 'Containers';
  /** Null while it is not known: the bar is empty then, and the text says so. */
  readonly percent: number | null;
  readonly text: string;
  /** What the text leaves open, as its tooltip. */
  readonly title: string | null;
  /** The fields that it is drawn from. */
  readonly fields: readonly ('cpu' | 'load' | 'memory' | 'fileSystems' | 'containerMemory')[];
}

/**
 * A machine's bars: its CPU over the last 30 s (`steadyCpu`), its memory, its fullest file system, and how much of the memory that
 * containers may use is taken, which decides whether another one still fits. None for a machine
 * whose agent has sent nothing.
 */
export function useBars(entry: NodeResourcesEntry): readonly UseBar[] {
  if (entry.state === 'missing') return [];
  const { memory, containerMemory } = entry;
  const cpu = steadyCpu(entry);
  const disk = fullest(entry);
  const full = disk ? usedPercent(disk) : null;
  return [
    {
      label: 'CPU',
      percent: whole(cpu.percent),
      text: cpuLine(entry, cpu.percent),
      title: cpu.title,
      fields: ['cpu', 'load'],
    },
    {
      label: 'Memory',
      percent: memory ? shareOf(memory.usedBytes, memory.totalBytes) : null,
      text: memoryLine(entry),
      title:
        memory && inContainer(entry)
          ? 'This machine is a container: its own memory, not that of its host'
          : null,
      fields: ['memory', 'load'],
    },
    {
      label: 'Storage',
      // Rounded up, as its text is.
      percent: full === null ? null : whole(Math.ceil(full)),
      text: disk ? fileSystemLine(disk) : 'not known',
      title: disk ? `The fullest file system: ${disk.mountPoint}` : null,
      fields: ['fileSystems'],
    },
    {
      label: 'Containers',
      percent: containerMemory
        ? shareOf(
            containerMemory.usableBytes - containerMemory.freeBytes,
            containerMemory.usableBytes,
          )
        : null,
      text: containerMemory
        ? `${formatBytes(containerMemory.freeBytes)} free of ${formatBytes(containerMemory.usableBytes)}`
        : 'not known',
      title: 'The memory that a new container could still get',
      fields: ['containerMemory'],
    },
  ];
}

/**
 * The CPU share of the busiest machine, as the icon's ring shows it; null when none is known. A
 * machine whose values are out of date does not count: nobody knows how busy it is now.
 */
export function busiestCpu(nodes: readonly NodeResourcesView[]): number | null {
  const shares = nodes
    .filter(({ state }) => state === 'current')
    .map(({ entry }) => whole(steadyCpu(entry).percent))
    .filter((share) => share !== null);
  return shares.length ? Math.max(...shares) : null;
}
