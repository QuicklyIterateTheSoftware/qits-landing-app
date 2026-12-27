/**
 * The qits-system events that can change what qits-system answers for `TARGET_LIST`: a login check
 * follows a runner's hello on each connection; a runner's connection coming up or dropping
 * refreshes `connected`; a rename changes the name the nodes menu joins a target to its use by.
 *
 * Not the leases: `TargetLeaseChanged` tells only of those that ended (qits-5566), so what they move
 * (`used`, `releaseMemory`, the queued count, a target's leases) is read by the clock,
 * {@link TARGETS_POLL_MS}.
 */
export const TARGET_EVENTS = [
  'TargetLoginChanged',
  'TargetConnectionChanged',
  'TargetRenamed',
] as const;

/**
 * How often what the leases move is read again while it is on show (qits-5566): as often as the use
 * of the nodes (`USAGE_POLL_MS`).
 */
export const TARGETS_POLL_MS = 5_000;
