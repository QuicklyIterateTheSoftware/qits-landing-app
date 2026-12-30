import { formatBytes } from '$core/artifacts/artifact-listings';
import { cpuLine, fileSystemLine, fullest, memoryLine, usedPercent } from './node-resources';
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
  /** The field that it is drawn from. */
  readonly field: 'cpu' | 'memory' | 'fileSystems' | 'containerMemory';
}

/**
 * A machine's bars: its CPU, its memory, its fullest file system, and how much of the memory that
 * containers may use is taken, which decides whether another one still fits. None for a machine
 * whose agent has sent nothing.
 */
export function useBars(entry: NodeResourcesEntry): readonly UseBar[] {
  if (entry.state === 'missing') return [];
  const { cpu, memory, containerMemory } = entry;
  const disk = fullest(entry);
  const full = disk ? usedPercent(disk) : null;
  return [
    {
      label: 'CPU',
      percent: whole(cpu?.busyPercent),
      text: cpuLine(entry),
      title: null,
      field: 'cpu',
    },
    {
      label: 'Memory',
      percent: memory ? shareOf(memory.usedBytes, memory.totalBytes) : null,
      text: memoryLine(entry),
      title: null,
      field: 'memory',
    },
    {
      label: 'Storage',
      // Rounded up, as its text is.
      percent: full === null ? null : whole(Math.ceil(full)),
      text: disk ? fileSystemLine(disk) : 'not known',
      title: disk ? `The fullest file system: ${disk.mountPoint}` : null,
      field: 'fileSystems',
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
      field: 'containerMemory',
    },
  ];
}

/**
 * The CPU share of the busiest machine, as the icon's ring shows it; null when none is known. A
 * machine whose values are out of date does not count: nobody knows how busy it is now.
 */
export function busiestCpu(nodes: readonly NodeResourcesEntry[]): number | null {
  const shares = nodes
    .filter(({ state }) => state === 'current')
    .map(({ cpu }) => whole(cpu?.busyPercent))
    .filter((share) => share !== null);
  return shares.length ? Math.max(...shares) : null;
}
