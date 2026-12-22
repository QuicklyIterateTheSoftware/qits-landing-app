import type { ListLeasesResponses } from '../../api/system';
import type { Consumed } from '@qits/angular';

/**
 * What the app reads of qits-system's leases (qits-2351): `TARGET_LEASES` (`leases.operations.ts`)
 * declares it as `consumes`, so nothing else can be read, and its pact spec binds the same list.
 *
 * `TARGET_LEASES`: one target's leases, for its card's Leases table on the Targets page: each
 * lease by id, its slot type, who holds it (the owner app and its ref), its state and why. For a
 * RELEASE lease (qits-3532) also its work key (`rel-<slug>-rr-<n>`), the MB of release memory it
 * holds, and when it was asked for and granted (its age); and its `role`, which tells the target's
 * release preparer (`PREPARER`, qits-4253) from a request's own lease.
 */
export const LIST_TARGET_LEASES = [
  '[].id',
  '[].slotType',
  '[].ownerApp',
  '[].ownerRef',
  '[].state',
  '[].detail',
  '[].workKey',
  '[].releaseMemory',
  '[].role',
  '[].requestedAt',
  '[].grantedAt',
] as const;

/** One lease, cut to what the card reads. */
export type TargetLease = Consumed<ListLeasesResponses[200], typeof LIST_TARGET_LEASES>[number];
