import type { SlotType } from './target-rows';
import type { TargetEntry } from './targets.consumes';

/** Slot counts by slot type, as qits-system names the types (`workspace`, `desk`); null is none. */
export type SlotCounts = Readonly<Partial<Record<SlotType, number | null>>>;

/** One execution target, as this app reads it. */
export interface Target {
  /** The target's name, which the nodes menu joins its use by. */
  readonly name?: string;
  readonly connected: boolean;
  readonly slotsTotal: number;
  /** Slots in use, by type. */
  readonly used: SlotCounts;
  /** Slots reserved for each type: a reservation, not a limit. */
  readonly reserved: SlotCounts;
}

/** A target from qits-system's answer (`TARGET_LIST`), in this app's terms. */
export function targetOf(entry: TargetEntry): Target {
  return {
    name: entry.name,
    connected: entry.connected ?? false,
    slotsTotal: entry.slotsTotal ?? 0,
    used: entry.used ?? {},
    reserved: entry.reservations ?? {},
  };
}
