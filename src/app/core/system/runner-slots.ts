import type { ReleaseMemory, Target } from './targets';

/** One slot type's row: the slots it uses, and the slots reserved for it. Summed over targets. */
export interface SlotTypeRow {
  /** The slot type as the answer names it. */
  readonly type: string;
  readonly label: string;
  /** Slots in use. Not capped: a type may use more than its reservation while shared slots are free. */
  readonly used: number;
  /** Slots reserved for the type: a reservation, not a limit. */
  readonly reserved: number;
}

/** The shared pool: the slots nothing reserves, and how many the types use beyond their reservations. */
export interface SharedPool {
  /** Per target Σ max(0, used − reserved) over the types; summed over the targets. */
  readonly used: number;
  /** The unreserved slots: per target max(0, slotsTotal − Σ reserved); summed over the targets. */
  readonly unreserved: number;
}

/** What the lightning menu's runners and slots line shows. */
export interface RunnerSlots {
  /** How many targets are connected. */
  readonly runners: number;
  /** Slots in use on the connected targets. */
  readonly used: number;
  /** The connected targets' real slot count (`slotsTotal`), summed. Not a reservation. */
  readonly total: number;
  /** One row per active slot type the answer names: workspaces, desk, agents, then any other by name. */
  readonly types: readonly SlotTypeRow[];
  /** The slots nothing reserves, and the types' use beyond their reservations. */
  readonly shared: SharedPool;
  /** Aggregated release memory (MB) across connected targets offering it (`total > 0`), or null. */
  readonly releaseMemory: ReleaseMemory | null;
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
 * The line's figures from qits-system's targets. Only connected targets count. Deprecated slot
 * types (`ci`, qits-3829) are excluded from the rows, in-use total and shared pool. A type's row
 * is its use (uncapped) and its reservation, each summed: a reservation is not a limit, so
 * `workspaces: 3/1` is valid while shared slots are free. The shared pool is counted per target,
 * since each has its own reservations, then summed. The types come from the answer (every active
 * key of `used` and `reserved` on any target), so a new type shows by itself, after the known
 * ones. Connected targets offering release memory (`total > 0`) are summed into `releaseMemory`.
 */
export function runnerSlots(targets: readonly Target[]): RunnerSlots {
  const connected = targets.filter((target) => target.connected);
  const seen = new Set<string>();
  for (const target of targets) {
    for (const counts of [target.used, target.reserved]) {
      for (const type of Object.keys(counts)) {
        if (!HIDDEN_TYPES.has(type)) seen.add(type);
      }
    }
  }
  const types = [...seen].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const sum = (read: (target: Target) => number) =>
    connected.reduce((all, target) => all + read(target), 0);
  const across = (read: (type: string) => number) =>
    types.reduce((all, type) => all + read(type), 0);
  const used = (target: Target, type: string) => target.used[type] ?? 0;
  const reserved = (target: Target, type: string) => target.reserved[type] ?? 0;
  const offering = connected.filter((target) => (target.releaseMemory?.total ?? 0) > 0);
  const releaseMemory: ReleaseMemory | null = offering.length
    ? {
        used: offering.reduce((all, target) => all + (target.releaseMemory?.used ?? 0), 0),
        free: offering.reduce((all, target) => all + (target.releaseMemory?.free ?? 0), 0),
        total: offering.reduce((all, target) => all + (target.releaseMemory?.total ?? 0), 0),
      }
    : null;
  return {
    runners: connected.length,
    used: sum((target) => across((type) => used(target, type))),
    total: sum((target) => target.slotsTotal),
    types: types.map((type) => ({
      type,
      label: LABELS[type] ?? type,
      used: sum((target) => used(target, type)),
      reserved: sum((target) => reserved(target, type)),
    })),
    shared: {
      used: sum((target) =>
        across((type) => Math.max(0, used(target, type) - reserved(target, type))),
      ),
      unreserved: sum((target) =>
        Math.max(0, target.slotsTotal - across((type) => reserved(target, type))),
      ),
    },
    releaseMemory,
  };
}
