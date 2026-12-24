/**
 * The qits-system events that can change what qits-system answers for `TARGET_LIST`: a lease granted, started or
 * ended moves a target's `used` counts; a login check follows a runner's hello on each connection;
 * a runner's connection coming up or dropping refreshes `connected`; a rename changes the name the
 * nodes menu joins a target to its use by.
 */
export const TARGET_EVENTS = [
  'TargetLeaseChanged',
  'TargetLoginChanged',
  'TargetConnectionChanged',
  'TargetRenamed',
] as const;
