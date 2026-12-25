import { payloadOf, type WithPayload } from '$core/events/refresh-on';
import type { TargetUsage } from './targets.consumes';

/**
 * The qits-system event that carries a node's new figures (qits-3963): at most one every 5 s per
 * target, and only when a figure moved. The nodes menu lays its payload over the node's row; it
 * reads nothing again.
 */
export const USAGE_EVENT = 'TargetUsageChanged';

/**
 * The qits-system events after which the nodes menu reads the use again: a lease granted, started,
 * ended or queued moves the lease counts and the release memory, a runner's connection coming up or
 * dropping moves `online`, and a rename (`TargetRenamed`) changes the name everything here goes by.
 */
export const USAGE_REFRESH_EVENTS = [
  'TargetLeaseChanged',
  'TargetConnectionChanged',
  'TargetRenamed',
] as const;

/** A node's figures from a `TargetUsageChanged` payload. */
export interface UsageSample {
  /** The node's name (`targetName`), which every such event carries. */
  readonly name: string;
  readonly cpuBusyPercent: number | undefined;
  readonly cpuCount: number | undefined;
  readonly memoryUsedBytes: number | undefined;
  readonly memoryTotalBytes: number | undefined;
  readonly diskUsedBytes: number | undefined;
  readonly diskTotalBytes: number | undefined;
  readonly sampledAt: string | undefined;
}

const num = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);

/** The figures a `TargetUsageChanged` carries; undefined when it names no target. */
export function usageSampleOf(event: WithPayload): UsageSample | undefined {
  const payload = payloadOf(event);
  const name = payload?.['targetName'];
  if (!payload || typeof name !== 'string') return undefined;
  return {
    name,
    cpuBusyPercent: num(payload['cpuBusyPercent']),
    cpuCount: num(payload['cpuCount']),
    memoryUsedBytes: num(payload['memoryUsedBytes']),
    memoryTotalBytes: num(payload['memoryTotalBytes']),
    diskUsedBytes: num(payload['diskUsedBytes']),
    diskTotalBytes: num(payload['diskTotalBytes']),
    sampledAt: typeof payload['sampledAt'] === 'string' ? payload['sampledAt'] : undefined,
  };
}

/**
 * The node with a newer sample laid over it: its CPU, memory and storage from the event, the rest
 * (online, release memory, leases) as read. An older or equal sample leaves the node as it is.
 */
export function withSample(node: TargetUsage, sample: UsageSample | undefined): TargetUsage {
  if (!sample || sample.name !== node.name) return node;
  if (node.sampledAt && sample.sampledAt && sample.sampledAt <= node.sampledAt) return node;
  return {
    ...node,
    cpu: { busyPercent: sample.cpuBusyPercent ?? null, cores: sample.cpuCount ?? null },
    memory: {
      usedBytes: sample.memoryUsedBytes ?? null,
      totalBytes: sample.memoryTotalBytes ?? null,
    },
    storage: { usedBytes: sample.diskUsedBytes ?? null, totalBytes: sample.diskTotalBytes ?? null },
    sampledAt: sample.sampledAt ?? node.sampledAt,
  };
}

/** `used` of `total` as a whole percent, 0..100; null when either is unknown or total is 0. */
export function percentOf(
  used: number | null | undefined,
  total: number | null | undefined,
): number | null {
  if (used == null || total == null || total <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((100 * used) / total)));
}

/** The CPU share, rounded to a whole percent; null when unknown. */
export function cpuPercent(node: TargetUsage): number | null {
  const busy = node.cpu?.busyPercent;
  return busy == null ? null : Math.min(100, Math.max(0, Math.round(busy)));
}

/** The busiest online node's CPU share, as the icon's ring shows it; null when none is known. */
export function busiestCpu(nodes: readonly TargetUsage[]): number | null {
  let busiest: number | null = null;
  for (const node of nodes) {
    const share = node.online ? cpuPercent(node) : null;
    if (share != null && (busiest == null || share > busiest)) busiest = share;
  }
  return busiest;
}

/** A byte count for a person: GiB from one up, else MiB; one decimal. */
export function bytesLabel(value: number | null | undefined): string {
  if (value == null) return '–';
  const gib = value / 1024 ** 3;
  if (gib >= 1) return `${gib.toFixed(1)} GiB`;
  return `${(value / 1024 ** 2).toFixed(1)} MiB`;
}

/** How full a bar reads: calm below 70 %, a warning up to 90 %, danger above. */
export type UsageTone = 'calm' | 'warning' | 'danger';

export function usageTone(percent: number | null): UsageTone {
  if (percent == null || percent < 70) return 'calm';
  return percent < 90 ? 'warning' : 'danger';
}

/** Release memory in MB: what RELEASE leases hold of what is offered to them. */
export interface ReleaseUse {
  readonly used: number;
  readonly total: number;
}

/** A node's release memory (MB); null while it offers none (`releaseMemory` null or 0 MB). */
export function releaseUse(node: TargetUsage): ReleaseUse | null {
  const total = node.releaseMemory?.total ?? 0;
  return total > 0 ? { used: node.releaseMemory?.used ?? 0, total } : null;
}

/**
 * The release memory of the online nodes that offer any (qits-3829), summed for the nodes menu's
 * fleet line; null while none does.
 */
export function fleetReleaseUse(nodes: readonly TargetUsage[]): ReleaseUse | null {
  const offering = nodes
    .filter((node) => node.online)
    .map(releaseUse)
    .filter((use): use is ReleaseUse => use !== null);
  if (!offering.length) return null;
  return {
    used: offering.reduce((all, use) => all + use.used, 0),
    total: offering.reduce((all, use) => all + use.total, 0),
  };
}
