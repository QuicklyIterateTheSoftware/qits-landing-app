import type { TargetUsage } from './targets.consumes';

/**
 * How often the nodes menu reads the use again while it is on show (qits-5566): each runner sends
 * its node's figures every 5 s. They are measurements, so qits-system tells of them by no event.
 */
export const USAGE_POLL_MS = 5_000;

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
