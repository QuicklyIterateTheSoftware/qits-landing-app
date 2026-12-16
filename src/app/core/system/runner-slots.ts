import type { Target } from './targets';

/** One slot type's row: the slots it uses, and the slots reserved for it. */
export interface SlotTypeRow {
  /** The slot type as the answer names it. */
  readonly type: string;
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
  /** One row per active slot type: workspaces, desk, agents, then any other by name. */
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

/** Deprecated slot types hidden from the UI (qits-3829), even while qits-system still sends them. */
const HIDDEN_TYPES: ReadonlySet<string> = new Set(['ci']);

/** The labels for the slot types known today; any other type shows its raw name. */
const LABELS: Readonly<Record<string, string>> = {
  workspace: 'workspaces',
  ws: 'workspaces',
  desk: 'desk',
  agent: 'agents',
};

/** Where the known types go; any other type follows them, by name. */
const ORDER = ['workspace', 'ws', 'desk', 'agent'];
const rank = (type: string) => (ORDER.includes(type) ? ORDER.indexOf(type) : ORDER.length);

/**
 * The active slot types: every key of `used` and `reserved` on any target, so a new type shows by
 * itself, after the known ones. Deprecated types (`ci`, qits-3829) are left out.
 */
export function slotTypes(targets: readonly Target[]): string[] {
  const seen = new Set<string>();
  for (const target of targets) {
    for (const counts of [target.used, target.reserved]) {
      for (const type of Object.keys(counts)) {
        if (!HIDDEN_TYPES.has(type)) seen.add(type);
      }
    }
  }
  return [...seen].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/**
 * One node's slots over `types` (`slotTypes` of every target, so each row lists the same types):
 * each type's use (uncapped) and reservation, the use over those types, and its slot count. A
 * reservation is not a limit, so `workspaces 3/1` is valid while shared slots are free.
 */
export function nodeSlots(target: Target, types: readonly string[]): NodeSlots {
  const rows = types.map((type) => ({
    type,
    label: LABELS[type] ?? type,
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
 * many there are, and their slots in use (over the active types, `nodeSlots`) of their total.
 */
export function runnerSlots(targets: readonly Target[]): RunnerSlots {
  const types = slotTypes(targets);
  const connected = targets.filter((target) => target.connected).map((t) => nodeSlots(t, types));
  return {
    runners: connected.length,
    used: connected.reduce((all, node) => all + node.used, 0),
    total: connected.reduce((all, node) => all + node.total, 0),
  };
}
