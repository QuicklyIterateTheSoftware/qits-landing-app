import type { TargetEntry } from './targets.consumes';

/** Slot counts by slot type, as qits-system names the types (`workspace`, `desk`, `agent`, …). */
export type SlotCounts = Readonly<Record<string, number | undefined>>;

/** Release memory offered to RELEASE leases, in MB. */
export interface ReleaseMemory {
  readonly total: number;
  readonly used: number;
  readonly free: number;
}

/** One execution target, as this app reads it. */
export interface Target {
  readonly connected: boolean;
  readonly slotsTotal: number;
  /** Slots in use, by type. */
  readonly used: SlotCounts;
  /** Slots reserved for each type: a reservation, not a limit. */
  readonly reserved: SlotCounts;
  /** Release memory offered to RELEASE leases, in MB, or null while it offers none. */
  readonly releaseMemory: ReleaseMemory | null;
}

function releaseMemoryOf(memory: TargetEntry['releaseMemory']): ReleaseMemory | null {
  if (!memory) return null;
  const total = memory.total ?? 0;
  const used = memory.used ?? 0;
  const free = memory.free ?? Math.max(total - used, 0);
  return { total, used, free };
}

/** A target from qits-system's answer (`TARGET_LIST`), in this app's terms. */
export function targetOf(entry: TargetEntry): Target {
  return {
    connected: entry.connected ?? false,
    slotsTotal: entry.slotsTotal ?? 0,
    used: entry.used ?? {},
    reserved: entry.reservations ?? {},
    releaseMemory: releaseMemoryOf(entry.releaseMemory),
  };
}
