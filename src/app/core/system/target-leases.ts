import type { TargetLease } from './leases.consumes';

/** Whether a lease is the target's release preparer (qits-4253), which the card shows by itself. */
export const isPreparerLease = (lease: Pick<TargetLease, 'role'>): boolean =>
  lease.role === 'PREPARER';

/**
 * A target's leases of its slots (WORKSPACE, IMAGE_BUILD, ADHOC), in the server's order. A RELEASE
 * lease is none of them and is not shown: releases run in containers of nodes-control (qits-6002).
 */
export const slotLeases = (all: readonly TargetLease[]): TargetLease[] =>
  all.filter((lease) => lease.slotType !== 'RELEASE');
