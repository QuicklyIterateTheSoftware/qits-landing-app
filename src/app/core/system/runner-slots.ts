import { SLOT_TYPES, type SlotType } from './target-rows';
import type { Target } from './targets';

/** One slot type's row: the slots it uses, and the slots reserved for it. */
export interface SlotTypeRow {
  /** The slot type as the answer names it. */
  readonly type: SlotType;
  readonly label: string;
  /** Slots in use. Not capped: a type may use more than its reservation while shared slots are free. */
  readonly used: number;
  /** Slots reserved for the type: a reservation, not a limit. */
  readonly reserved: number;
}

/** One node's slots, as its row in the nodes menu shows them. */
export interface NodeSlots {
  /** Slots in use on the node, over its active types. */
  readonly used: number;
  /** The node's real slot count (`slotsTotal`). Not a reservation. */
  readonly total: number;
  /** One row per slot type: workspaces, desk, agents. */
  readonly types: readonly SlotTypeRow[];
}

/** What the nodes menu's fleet line shows of the slots. */
export interface RunnerSlots {
  /** How many targets are connected. */
  readonly runners: number;
  /** Slots in use on the connected targets. */
  readonly used: number;
  /** The connected targets' real slot count (`slotsTotal`), summed. Not a reservation. */
  readonly total: number;
}

/** How the node row names each slot type. */
const LABELS: Readonly<Record<SlotType, string>> = {
  workspace: 'workspaces',
  desk: 'desk',
  agent: 'agents',
};

/**
 * One node's slots: each slot type's use (uncapped) and reservation, the use over those types, and
 * its slot count. A reservation is not a limit, so `workspaces 3/1` is valid while shared slots
 * are free.
 */
export function nodeSlots(target: Target): NodeSlots {
  const rows = SLOT_TYPES.map((type) => ({
    type,
    label: LABELS[type],
    used: target.used[type] ?? 0,
    reserved: target.reserved[type] ?? 0,
  }));
  return {
    used: rows.reduce((all, row) => all + row.used, 0),
    total: target.slotsTotal,
    types: rows,
  };
}

/**
 * The fleet line's slot figures from qits-system's targets. Only connected targets count: how
 * many there are, and their slots in use (`nodeSlots`) of their total.
 */
export function runnerSlots(targets: readonly Target[]): RunnerSlots {
  const connected = targets.filter((target) => target.connected).map(nodeSlots);
  return {
    runners: connected.length,
    used: connected.reduce((all, node) => all + node.used, 0),
    total: connected.reduce((all, node) => all + node.total, 0),
  };
}
