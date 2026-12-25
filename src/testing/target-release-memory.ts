import type { TargetReleaseMemory } from '../app/api/system';

/**
 * The release memory of a target that offers `total` MB with `used` of it leased, as qits-system
 * sends it: built for two release requests at once, one of them there while any memory is leased.
 */
export function targetReleaseMemory(total: number, used: number): TargetReleaseMemory {
  const provisioned = used > 0 ? 1 : 0;
  const free = Math.max(total - used, 0);
  return {
    total,
    used,
    free,
    requestsAtOnce: 2,
    provisioned,
    requestsFree: free > 0 ? 2 - provisioned : 0,
    queued: 0,
  };
}
