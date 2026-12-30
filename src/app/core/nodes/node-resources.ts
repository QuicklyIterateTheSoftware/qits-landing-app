import { formatBytes } from '$core/artifacts/artifact-listings';
import type { FileSystemEntry, NodeResourcesEntry } from './nodes.consumes';

/**
 * How the Nodes pages say what a node's machine has and uses (qits-5331). One rule holds everywhere:
 * a value that is not there is said to be missing, never shown as 0%, and one that is old is shown
 * with its age.
 */

/**
 * How often a page reads the values again while it is visible: as often as the agents send them. No
 * event announces a new value.
 */
export const NODE_RESOURCES_POLL_MS = 15_000;

/** A value older than this is out of date, as nodes-control's own `state` has it. */
export const CURRENT_FOR_SECONDS = 60;

/** One node's values and how old they are now, not when they were read. */
export interface NodeResourcesView {
  readonly entry: NodeResourcesEntry;
  readonly state: NodeResourcesEntry['state'];
  /** Null while the node has no values. */
  readonly ageSeconds: number | null;
}

/**
 * `entry` as it stands `passed` seconds after the answer it came in. The age is the service's own
 * plus that time: the browser's clock may be wrong, so `receivedAt` is never compared with it. What
 * was current in the answer becomes out of date here when no newer answer came.
 */
export function resourcesView(entry: NodeResourcesEntry, passed: number): NodeResourcesView {
  if (entry.state === 'missing' || entry.ageSeconds === null) {
    return { entry, state: 'missing', ageSeconds: null };
  }
  const ageSeconds = entry.ageSeconds + Math.max(0, passed);
  const old = entry.state === 'out-of-date' || ageSeconds > CURRENT_FOR_SECONDS;
  return { entry, state: old ? 'out-of-date' : 'current', ageSeconds };
}

/** An age in words, as the app writes others: `less than a minute ago`, `2m ago`, `3h ago`. */
export function ageLabel(seconds: number): string {
  if (seconds < 60) return 'less than a minute ago';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

/** `Out of date, received 2m ago`; null for values that are current or missing. */
export function staleLabel(view: NodeResourcesView): string | null {
  return view.state === 'out-of-date' && view.ageSeconds !== null
    ? `Out of date, received ${ageLabel(view.ageSeconds)}`
    : null;
}

/** What is said in the place of a value that is not there. */
export const NOT_KNOWN = 'not known';

/** `12.5%`, `0%`; null when the service has no share: its agent has not measured twice yet. */
export function cpuShare(entry: NodeResourcesEntry): string | null {
  const busy = entry.cpu?.busyPercent;
  return busy === null || busy === undefined ? null : `${Number(busy.toFixed(1))}%`;
}

/** `12.5% of 4 cores`, `not known, 4 cores`: of the last few seconds, or of `percent`. */
export function cpuLine(
  entry: NodeResourcesEntry,
  percent: number | null = entry.cpu?.busyPercent ?? null,
): string {
  if (!entry.cpu) return NOT_KNOWN;
  const { cores } = entry.cpu;
  const counted = `${cores} ${cores === 1 ? 'core' : 'cores'}`;
  return percent === null ? `${NOT_KNOWN}, ${counted}` : `${share(percent)} of ${counted}`;
}

/**
 * Of what a figure of the load is, where that is not the machine itself (nodes-71): a node can be a
 * container, such as an LXC, and then its kernel tells some figures only for the container's host.
 */
const WHOSE = {
  machine: '',
  container: ', of the container alone',
  host: ', of the host of its container',
  unknown: ', maybe of the host of a container',
} as const;

const share = (percent: number) => `${Number(percent.toFixed(1))}%`;

/** `23.7 on 12 CPUs, of the host of its container`: Linux's load average of the last minute. */
export function loadLine({ load }: NodeResourcesEntry): string {
  const average = load?.average;
  if (!average) return NOT_KNOWN;
  const { oneMinute, cpus, of } = average;
  const on = cpus === null ? '' : ` on ${cpus} ${cpus === 1 ? 'CPU' : 'CPUs'}`;
  return `${Number(oneMinute.toFixed(1))}${on}${WHOSE[of]}`;
}

/** `17.3% in the last 30 s, of the host of its container`: steadier than {@link cpuLine}. */
export function busyLine({ load }: NodeResourcesEntry): string {
  if (!load?.busy || load.seconds === null) return NOT_KNOWN;
  return `${share(load.busy.percent)} in the last ${load.seconds} s${WHOSE[load.busy.of]}`;
}

/** The CPU share to compare machines by, and what it leaves open. */
export interface SteadyCpu {
  /** From 0 to 100; null when it is not known. */
  readonly percent: number | null;
  /** `The average of the last 30 s, of the host of its container`; null for a momentary share. */
  readonly title: string | null;
}

/**
 * The CPU share over the last 30 s, which one short burst does not move, where the agent sends it
 * (nodes-71); else the share of the last few seconds.
 */
export function steadyCpu({ cpu, load }: NodeResourcesEntry): SteadyCpu {
  if (!load?.busy || load.seconds === null) {
    return { percent: cpu?.busyPercent ?? null, title: null };
  }
  const { percent, of } = load.busy;
  return { percent, title: `The average of the last ${load.seconds} s${WHOSE[of]}` };
}

/**
 * Whether the node is itself a container, such as an LXC: only then a figure of its load is of a
 * `host` or a `container`. Its memory is then what the container may use, not the host's.
 */
export const inContainer = ({ load }: NodeResourcesEntry): boolean =>
  [load?.average?.of, load?.busy?.of, load?.waiting?.of].some(
    (of) => of === 'host' || of === 'container',
  );

/**
 * `93.4% of the last 30 s, 71.5% with nothing else going on, of the container alone`: how long work
 * waited for the disk. It tells a node that waits for its disk from an idle one.
 */
export function diskWaitLine({ load }: NodeResourcesEntry): string {
  const waiting = load?.waiting;
  if (!waiting || waiting.ioPercent === null || load.seconds === null) return NOT_KNOWN;
  const all =
    waiting.allIoPercent === null
      ? ''
      : `, ${share(waiting.allIoPercent)} with nothing else going on`;
  return `${share(waiting.ioPercent)} of the last ${load.seconds} s${all}${WHOSE[waiting.of]}`;
}

/** `1.2% of the last 30 s, of the container alone`: how long work waited for a CPU. */
export function cpuWaitLine({ load }: NodeResourcesEntry): string {
  const waiting = load?.waiting;
  if (!waiting || waiting.cpuPercent === null || load.seconds === null) return NOT_KNOWN;
  return `${share(waiting.cpuPercent)} of the last ${load.seconds} s${WHOSE[waiting.of]}`;
}

/** `2.76 GiB of 7.76 GiB (36%)`. */
export function memoryLine({ memory }: NodeResourcesEntry): string {
  if (!memory) return NOT_KNOWN;
  const { usedBytes, totalBytes } = memory;
  const share = totalBytes > 0 ? ` (${Math.round((100 * usedBytes) / totalBytes)}%)` : '';
  return `${formatBytes(usedBytes)} of ${formatBytes(totalBytes)}${share}`;
}

/**
 * `3.00 GiB free of 5.76 GiB; container limits 1.00 GiB, everything else 1.76 GiB` (nodes-64). A
 * container counts with its limit, whatever it uses; everything else with what it uses.
 */
export function containerMemoryLine({ containerMemory }: NodeResourcesEntry): string {
  if (!containerMemory) return NOT_KNOWN;
  const { freeBytes, usableBytes, limitsBytes, othersBytes } = containerMemory;
  return (
    `${formatBytes(freeBytes)} free of ${formatBytes(usableBytes)}; ` +
    `container limits ${formatBytes(limitsBytes)}, everything else ${formatBytes(othersBytes)}`
  );
}

/**
 * How full a file system is, from 0 to 100, as `df` counts it: used / (used + available). What is
 * reserved for root is in the size but in neither of the two, so used / size would say less than
 * full of a disk that nobody can write to any more. Every storage percentage of the Nodes pages is
 * this one. Null for a file system that has no blocks.
 */
export function usedPercent({ usedBytes, availableBytes }: FileSystemEntry): number | null {
  const usable = usedBytes + availableBytes;
  return usable > 0 ? (100 * usedBytes) / usable : null;
}

/** {@link usedPercent} as text, rounded up as `df` does: `42%`. */
export function usedShare(fileSystem: FileSystemEntry): string {
  const percent = usedPercent(fileSystem);
  return percent === null ? NOT_KNOWN : `${Math.ceil(percent)}%`;
}

/** The file system with the highest used share, the first of equals; undefined when there is none. */
export function fullest(entry: NodeResourcesEntry): FileSystemEntry | undefined {
  let found: FileSystemEntry | undefined;
  for (const each of entry.fileSystems) {
    if (!found || (usedPercent(each) ?? -1) > (usedPercent(found) ?? -1)) found = each;
  }
  return found;
}

/** `42%, 92.0 GiB of 233 GiB`. */
export function fileSystemLine(fileSystem: FileSystemEntry): string {
  const { usedBytes, sizeBytes } = fileSystem;
  return `${usedShare(fileSystem)}, ${formatBytes(usedBytes)} of ${formatBytes(sizeBytes)}`;
}

/** The CPU of a node as its card in the graph shows it. */
export interface CpuBadge {
  /** `13%`, or a dash while it is not known. */
  readonly text: string;
  /** The age of an old value, beside it: `2m ago`. */
  readonly age: string | null;
  /** All of it in words. */
  readonly title: string;
}

export function cpuBadge(view: NodeResourcesView | undefined): CpuBadge {
  const busy = view?.entry.cpu?.busyPercent ?? null;
  if (!view || view.state === 'missing' || busy === null) {
    return { text: '–', age: null, title: 'CPU utilization: not known' };
  }
  const stale = staleLabel(view);
  return {
    text: `${Math.round(busy)}%`,
    age: stale && view.ageSeconds !== null ? ageLabel(view.ageSeconds) : null,
    title: `CPU utilization: ${cpuShare(view.entry)}${stale ? `. ${stale}` : ''}`,
  };
}
