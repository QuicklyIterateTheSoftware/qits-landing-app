/**
 * The outbound API calls a repository's contracts guard excludes (qits-3877), as its
 * `@contracts/<application>` bundle publishes them, and the rows the contracts pages draw from them:
 *
 * - `excluded-calls.json`, the guard's report: each excluded call site, library or exempt library,
 *   with why, where and how often it is called (`asExcludedReport`);
 * - the `excluded` block of `contracts.json`: how many call sites the guard excludes, and which
 *   providers' operations the contract mirror leaves out (`asExcludedSummary`; `"*"` is a whole
 *   provider).
 *
 * Both files are published, not API answers, so their shape is checked here. A bundle without
 * either (an older release) excludes nothing.
 */

/** The report's file in a contracts site's version. */
export const EXCLUDED_CALLS_FILE = 'excluded-calls.json';

/** The bundle's summary in a contracts site's version. */
export const CONTRACTS_FILE = 'contracts.json';

/** The operation a mirror exclusion names for every operation of its provider. */
export const ALL_OPERATIONS = '*';

/** One excluded call site, library or exempt library, as the guard reports it. */
export interface ExcludedEntry {
  /** `call-site`, `library` or `library-exempt`; another kind is shown as it is. */
  readonly kind: string;
  /** The call site's or the library's name (`internal/probe.Ping`). */
  readonly name: string;
  readonly reason: string;
  /** Each place it is called from, `file:line`. */
  readonly where: readonly string[];
  /** How many calls the guard found. */
  readonly count: number;
  /** The exclusion no longer matches any call: it can go. */
  readonly stale: boolean;
}

/** A bundle's `excluded-calls.json`. */
export interface ExcludedReport {
  readonly repository: string | null;
  /** The guard that wrote it: `go` or `java`; null when it names none. */
  readonly guard: string | null;
  readonly excluded: readonly ExcludedEntry[];
}

/** One provider operation the contract mirror leaves out. */
export interface MirrorExclusion {
  readonly provider: string;
  /** The operationId; {@link ALL_OPERATIONS} for every operation of the provider. */
  readonly operation: string;
  readonly reason: string;
}

/** The `excluded` block of a bundle's `contracts.json`; zero and none when it has none. */
export interface ExcludedSummary {
  readonly callSites: number;
  readonly mirror: readonly MirrorExclusion[];
}

/** What a bundle without an `excluded` block excludes: nothing. */
export const NOTHING_EXCLUDED: ExcludedSummary = { callSites: 0, mirror: [] };

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

/**
 * `value` as an excluded-calls report when it has the report's shape (an `excluded` list), else
 * null. An entry without a name is dropped; a missing reason reads as empty, a missing `where` as
 * none, a missing or negative count as zero, a missing `stale` as false.
 */
export function asExcludedReport(value: unknown): ExcludedReport | null {
  if (!isObject(value) || !Array.isArray(value['excluded'])) return null;
  const excluded = value['excluded'].filter(isObject).flatMap((entry): ExcludedEntry[] => {
    const name = text(entry['name']);
    if (!name) return [];
    const where = Array.isArray(entry['where'])
      ? entry['where'].filter((w): w is string => typeof w === 'string' && !!w)
      : [];
    return [
      {
        kind: text(entry['kind']),
        name,
        reason: text(entry['reason']),
        where,
        count: count(entry['count']),
        stale: entry['stale'] === true,
      },
    ];
  });
  return {
    repository: text(value['repository']) || null,
    guard: text(value['guard']) || null,
    excluded,
  };
}

/**
 * The `excluded` block of a `contracts.json` (`value` the whole file), when it is an object; else
 * null (not a summary at all). A file without the block, or with one of the wrong shape, excludes
 * nothing; a mirror row without a provider or an operation is dropped.
 */
export function asExcludedSummary(value: unknown): ExcludedSummary | null {
  if (!isObject(value)) return null;
  const block = value['excluded'];
  if (!isObject(block)) return NOTHING_EXCLUDED;
  const mirror = Array.isArray(block['mirror'])
    ? block['mirror'].filter(isObject).flatMap((row): MirrorExclusion[] => {
        const provider = text(row['provider']);
        const operation = text(row['operation']);
        return provider && operation ? [{ provider, operation, reason: text(row['reason']) }] : [];
      })
    : [];
  return { callSites: count(block['callSites']), mirror };
}

/**
 * How many outbound calls the bundle excludes, as the Excluded calls tab counts them: the call
 * sites the guard excludes and the provider operations the mirror leaves out.
 */
export const excludedCount = (summary: ExcludedSummary): number =>
  summary.callSites + summary.mirror.length;

/** What each kind of report entry is called. */
const KIND_LABELS: Readonly<Record<string, string>> = {
  'call-site': 'Call site',
  library: 'Library',
  'library-exempt': 'Exempt library',
};

/** One row of the excluded calls table. */
export interface ExcludedRow {
  /** Unique in the table: the kind and the name. */
  readonly key: string;
  readonly kind: string;
  readonly kindLabel: string;
  readonly name: string;
  readonly where: readonly string[];
  readonly reason: string;
  readonly count: number;
  readonly stale: boolean;
}

/** The report's entries as rows: in the report's order, the stale ones after the rest. */
export function excludedRows(report: ExcludedReport): readonly ExcludedRow[] {
  const rows = report.excluded.map((entry): ExcludedRow => ({
    key: `${entry.kind}:${entry.name}`,
    kind: entry.kind,
    kindLabel: KIND_LABELS[entry.kind] ?? (entry.kind || 'Excluded'),
    name: entry.name,
    where: entry.where,
    reason: entry.reason,
    count: entry.count,
    stale: entry.stale,
  }));
  return [...rows.filter((r) => !r.stale), ...rows.filter((r) => r.stale)];
}

/** One operation of a provider the mirror leaves out. */
export interface MirrorRow {
  /** The operationId as published (`*` for all). */
  readonly operation: string;
  /** What the page says: the operationId, or "all operations". */
  readonly label: string;
  /** Every operation of the provider. */
  readonly all: boolean;
  readonly reason: string;
}

/** One provider's operations the mirror leaves out. */
export interface MirrorGroup {
  readonly provider: string;
  readonly rows: readonly MirrorRow[];
}

/**
 * The mirror's exclusions grouped by provider, providers by name; in each, "all operations" first,
 * then the operations by name.
 */
export function mirrorGroups(mirror: readonly MirrorExclusion[]): readonly MirrorGroup[] {
  const groups = new Map<string, MirrorRow[]>();
  for (const { provider, operation, reason } of mirror) {
    const all = operation === ALL_OPERATIONS;
    const row: MirrorRow = { operation, label: all ? 'all operations' : operation, all, reason };
    groups.set(provider, [...(groups.get(provider) ?? []), row]);
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([provider, rows]) => ({
      provider,
      rows: [...rows].sort(
        (a, b) => Number(b.all) - Number(a.all) || a.operation.localeCompare(b.operation),
      ),
    }));
}

/** What the guard is called: `go` → "Go guard", `java` → "Java guard". */
export function guardLabel(guard: string | null): string | null {
  if (!guard) return null;
  const known: Readonly<Record<string, string>> = { go: 'Go', java: 'Java' };
  return `${known[guard] ?? guard} guard`;
}
