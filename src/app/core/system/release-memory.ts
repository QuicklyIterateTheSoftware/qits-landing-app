import type { ChipTone } from '$ui/components/chip/chip';
import type { TargetLease } from './leases.consumes';
import type { TargetRow } from './targets.consumes';

/**
 * A target's release memory (qits-3532, on qits-system's RELEASE slot type of qits-3371): the MB it
 * offers to RELEASE leases, counted in memory rather than in slots. Pure functions for its card.
 */

/** The largest release memory qits-system can store: its `int32`. */
export const RELEASE_MEMORY_MAX = 2_147_483_647;

/** `1 lease` or `3 leases`. */
const leases = (count: number): string => (count === 1 ? '1 lease' : `${count} leases`);

/**
 * The release row of a target's card, one line: `4000 / 8000 MB leased · 4000 MB free`, then the
 * queued RELEASE leases when the count is known (`· 2 leases wait for release memory`). A queued
 * lease has no target until it is granted, so the count is the platform's (`getTargetCapacity`).
 * `none` while the target offers no release memory (`releaseMemory` null, absent, or 0 MB).
 */
export function releaseMemoryLine(row: Pick<TargetRow, 'releaseMemory'>, queued?: number): string {
  const memory = row.releaseMemory;
  const total = memory?.total ?? 0;
  if (!memory || total <= 0) return 'none';
  const used = memory.used ?? 0;
  const free = memory.free ?? Math.max(total - used, 0);
  const waiting =
    typeof queued === 'number' && queued > 0
      ? ` · ${leases(queued)} wait${queued === 1 ? 's' : ''} for release memory`
      : '';
  return `${used} / ${total} MB leased · ${free} MB free${waiting}`;
}

/** Whether the target offers release memory at all (more than 0 MB). */
export const offersReleaseMemory = (row: Partial<Pick<TargetRow, 'releaseMemory'>>): boolean =>
  (row.releaseMemory?.total ?? 0) > 0;

/**
 * Release memory typed into a form, in MB: undefined for an empty field (the target offers none),
 * the number when it is a whole number from 0 to qits-system's limit, else `false` (the form says
 * so and sends nothing).
 */
export function releaseMemoryMb(value: string): number | undefined | false {
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  if (!/^\d+$/.test(trimmed)) return false;
  const mb = Number(trimmed);
  return mb <= RELEASE_MEMORY_MAX ? mb : false;
}

/** Whether typed release memory can be sent: empty (none) or a whole number in range. */
export const releaseMemoryValid = (value: string): boolean => releaseMemoryMb(value) !== false;

/** The release memory a target's Edit opens with: its MB, or empty while it offers none. */
export const releaseMemoryDraft = (row: Partial<Pick<TargetRow, 'releaseMemory'>>): string =>
  offersReleaseMemory(row) ? `${row.releaseMemory?.total}` : '';

/**
 * The release memory a Save sends: the typed MB when it differs from what the Edit opened with,
 * null when the field was emptied or set to 0 (the target offers none, as `PATCH releaseMemory:
 * null` says), undefined when nothing changed or the field is wrong (the form says so).
 */
export function releaseMemoryChange(opened: string, typed: string): number | null | undefined {
  const mb = offered(releaseMemoryMb(typed));
  if (mb === false) return undefined;
  if (mb === offered(releaseMemoryMb(opened))) return undefined;
  return mb ?? null;
}

/** 0 MB offers none, as an empty field does (qits-system reads 0 as none). */
const offered = (mb: number | undefined | false): number | undefined | false =>
  mb === 0 ? undefined : mb;

/** Whether a lease is the target's release preparer (qits-4253), which the card shows by itself. */
export const isPreparerLease = (lease: Pick<TargetLease, 'role'>): boolean =>
  lease.role === 'PREPARER';

/** A target's RELEASE leases but its preparer's, in the server's order. */
export const releaseLeases = (all: readonly TargetLease[]): TargetLease[] =>
  all.filter((lease) => lease.slotType === 'RELEASE' && !isPreparerLease(lease));

/** A target's other leases (WORKSPACE, IMAGE_BUILD, ADHOC), in the server's order. */
export const slotLeases = (all: readonly TargetLease[]): TargetLease[] =>
  all.filter((lease) => lease.slotType !== 'RELEASE');

/** How a release lease's state reads, and its chip's tone. */
export interface ReleaseLeaseState {
  readonly label: string;
  readonly tone: ChipTone;
}

/**
 * A release lease's state, said for a person: QUEUED waits for release memory, GRANTED and RUNNING
 * hold it, ENDING gives it back, EXITED, FAILED and ENDED have given it back.
 */
export function releaseLeaseState(state: string | null | undefined): ReleaseLeaseState {
  switch (state) {
    case 'QUEUED':
      return { label: 'Queued · waits for release memory', tone: 'waiting' };
    case 'GRANTED':
      return { label: 'Granted', tone: 'ok' };
    case 'RUNNING':
      return { label: 'Running', tone: 'ok' };
    case 'ENDING':
      return { label: 'Ending', tone: 'neutral' };
    case 'FAILED':
      return { label: 'Failed', tone: 'failed' };
    case 'EXITED':
      return { label: 'Exited', tone: 'neutral' };
    case 'ENDED':
      return { label: 'Ended', tone: 'neutral' };
    default:
      return { label: state || 'Unknown', tone: 'neutral' };
  }
}

/** The MB a release lease holds: `4000 MB`; 0 is a checkout or dependency step, which takes none. */
export function releaseLeaseMemory(lease: Pick<TargetLease, 'releaseMemory'>): string {
  const mb = lease.releaseMemory;
  if (typeof mb !== 'number') return '—';
  return mb === 0 ? '0 MB (takes none)' : `${mb} MB`;
}

/**
 * When a release lease's age counts from: its grant, or its request while it is queued (or the
 * service sent no grant).
 */
export const releaseLeaseSince = (
  lease: Pick<TargetLease, 'state' | 'requestedAt' | 'grantedAt'>,
): string | undefined =>
  lease.state === 'QUEUED' ? lease.requestedAt : (lease.grantedAt ?? lease.requestedAt);
