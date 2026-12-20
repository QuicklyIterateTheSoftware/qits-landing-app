import { metricMetadata } from './metric-metadata';
import { barFraction, barWidth } from './metric-series';
import type { TelemetryMetricPoint } from './observability.consumes';

/**
 * The Metrics page's drill-down pie (qits-4269), as pure functions over a metric's series. A sender
 * declares it in its metric metadata (qits-4268), read through {@link metricMetadata}:
 *
 * - `qits.chart=pie` draws the metric as a pie instead of a bar per series;
 * - `qits.chart.levels=database,table` names the attributes to group by, one level each, in order.
 *
 * Nothing here knows what the attributes mean: any metric that declares these keys gets the same
 * view. A level sums the series per value of its attribute, among the series that match every value
 * chosen above it (the drill, `?drill=<v1>[,<v2>]`), so a slice is exactly the total of the next
 * level's slices. Unlike the bars, a pie sums its series: the sender who asks for one says they add
 * up.
 */

/** The metadata key that asks for a chart, and the value that asks for a pie. */
export const CHART_KEY = 'qits.chart';
export const PIE_CHART = 'pie';
/** The metadata key that names the levels. */
export const LEVELS_KEY = 'qits.chart.levels';
/** The attribute that names the application owning a series' subject (qits-4268). */
export const APPLICATION_ATTRIBUTE = 'application';
/** The application value of a subject no application owns. */
export const NO_APPLICATION = '-';

/** At most this many slices before the rest merge into "other". */
export const MAX_SLICES = 8;
/** A slice under this share of the total merges into "other". */
export const MIN_SHARE = 0.02;
/** The key of the "other" slice: not a plausible attribute value. */
export const OTHER_KEY = '…other…';

/** A metric drawn as a pie: the attributes it drills through, in order. */
export interface PieSpec {
  readonly levels: readonly string[];
}

/** One slice of a level: the series sharing one value of the level's attribute, summed. */
export interface PieGroup {
  /** The attribute's value; empty for the series that do not carry the attribute. */
  readonly key: string;
  /** What the slice is called: the value, or `(no <attribute>)`. */
  readonly label: string;
  /** The sum of its series' values. */
  readonly value: number;
  /** The application its series name, `a, b` for several; empty for none. */
  readonly application: string;
  /** How many series it sums. */
  readonly series: number;
}

/** One step of the trail back up, and the drill it leads to. */
export interface PieCrumb {
  readonly label: string;
  /** The application of the value chosen at this step; empty for none or for the first step. */
  readonly application: string;
  readonly drill: readonly string[];
}

/** A merged slice shown as a bar. */
export interface PieBar extends PieGroup {
  /** The bar's length: the value over the largest merged slice's, as a CSS width. */
  readonly width: string;
}

/** What a pie card shows at its current drill. */
export interface PieView {
  /** The attribute this level groups by. */
  readonly level: string;
  /** How deep it is: 0 for the first level. */
  readonly depth: number;
  /** Whether it is the last level, whose slices lead nowhere. */
  readonly last: boolean;
  /** The attribute of the level below; empty on the last level. */
  readonly next: string;
  /** The drill this view shows, cut to the values that lead somewhere. */
  readonly drill: readonly string[];
  /** The sum of every slice. */
  readonly total: number;
  /** The slices drawn, largest first, the "other" slice last when there is one. */
  readonly slices: readonly PieGroup[];
  /** The slices merged into "other", largest first, as bars. Empty when nothing merged. */
  readonly other: readonly PieBar[];
  /** The trail from the first level to this one; the last crumb is where the view is. */
  readonly crumbs: readonly PieCrumb[];
}

/** Codepoint order, stable across locales. */
function byCodepoint(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** A declared level list, `database, table`: trimmed, empty names and repeats dropped. */
export function parseLevels(raw: string | undefined): string[] {
  const levels: string[] = [];
  for (const part of (raw ?? '').split(',')) {
    const level = part.trim();
    if (level && !levels.includes(level)) levels.push(level);
  }
  return levels;
}

/**
 * Whether the series of one metric ask for a pie, and through which levels: the first series that
 * declares `qits.chart` decides. A pie that names no level is drawn as bars, since there is
 * nothing to group by.
 */
export function pieSpec(points: readonly TelemetryMetricPoint[]): PieSpec | undefined {
  for (const point of points) {
    const metadata = metricMetadata(point);
    const chart = metadata[CHART_KEY];
    if (chart === undefined) continue;
    if (chart.trim() !== PIE_CHART) return undefined;
    const levels = parseLevels(metadata[LEVELS_KEY]);
    return levels.length ? { levels } : undefined;
  }
  return undefined;
}

/** One drill value as the URL carries it: a comma and a per cent sign escaped, nothing else. */
function encodeValue(value: string): string {
  return value.replace(/%/g, '%25').replace(/,/g, '%2C');
}

function decodeValue(value: string): string {
  return value.replace(/%2C/gi, ',').replace(/%25/g, '%');
}

/**
 * The drill of `?drill=`: its values, in order, cut to the levels that have a level below them (the
 * last level leads nowhere). Absent or empty is no drill.
 */
export function parseDrill(raw: string | null | undefined, levels: readonly string[]): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map(decodeValue)
    .slice(0, Math.max(0, levels.length - 1));
}

/** The `?drill=` value of a drill; null (no parameter) for none. */
export function drillParam(drill: readonly string[]): string | null {
  return drill.length ? drill.map(encodeValue).join(',') : null;
}

/**
 * A word in the plural, for the trail's first step ("all databases"): English rules only, enough
 * for attribute names (`table` → `tables`, `class` → `classes`, `policy` → `policies`).
 */
export function plural(word: string): string {
  if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/i.test(word)) return `${word}es`;
  return `${word}s`;
}

/** The application the series name, distinct, `-` and empty left out, joined `a, b`. */
export function applicationOf(points: readonly TelemetryMetricPoint[]): string {
  const names = new Set<string>();
  for (const point of points) {
    const name = point.attributes?.[APPLICATION_ATTRIBUTE]?.trim();
    if (name && name !== NO_APPLICATION) names.add(name);
  }
  return [...names].sort(byCodepoint).join(', ');
}

/** The series matching every value of `drill`, level by level. */
export function drilled(
  points: readonly TelemetryMetricPoint[],
  levels: readonly string[],
  drill: readonly string[],
): TelemetryMetricPoint[] {
  return points.filter((point) =>
    drill.every((value, depth) => (point.attributes?.[levels[depth]] ?? '') === value),
  );
}

/**
 * The series grouped by their value of `level`, each group summed, largest first (ties by value).
 * A value that is not a finite number adds nothing; a negative one is kept in the sum, which the
 * chart then draws as no slice.
 */
export function groupBy(points: readonly TelemetryMetricPoint[], level: string): PieGroup[] {
  const groups = new Map<string, TelemetryMetricPoint[]>();
  for (const point of points) {
    const key = point.attributes?.[level] ?? '';
    const bucket = groups.get(key);
    if (bucket) bucket.push(point);
    else groups.set(key, [point]);
  }
  return [...groups.entries()]
    .map(([key, members]) => ({
      key,
      label: key || `(no ${level})`,
      value: members.reduce(
        (sum, point) => sum + (Number.isFinite(point.value) ? (point.value as number) : 0),
        0,
      ),
      application: applicationOf(members),
      series: members.length,
    }))
    .sort((left, right) => right.value - left.value || byCodepoint(left.key, right.key));
}

/**
 * The groups split into those drawn and those merged into "other": past the largest `max`, or
 * under `minShare` of the total. A single group is never merged alone (an "other" of one hides its
 * name for nothing), so it stays a slice of its own.
 */
export function mergeOther(
  groups: readonly PieGroup[],
  max = MAX_SLICES,
  minShare = MIN_SHARE,
): { shown: PieGroup[]; other: PieGroup[] } {
  const total = groups.reduce((sum, group) => sum + Math.max(0, group.value), 0);
  const shown: PieGroup[] = [];
  const other: PieGroup[] = [];
  groups.forEach((group, index) => {
    const small = total > 0 && group.value / total < minShare;
    (index >= max || small ? other : shown).push(group);
  });
  if (other.length === 1) return { shown: [...shown, ...other], other: [] };
  return { shown, other };
}

/** The "other" slice of `merged`. */
export function otherSlice(merged: readonly PieGroup[]): PieGroup {
  return {
    key: OTHER_KEY,
    label: `other (${merged.length})`,
    value: merged.reduce((sum, group) => sum + group.value, 0),
    application: '',
    series: merged.reduce((sum, group) => sum + group.series, 0),
  };
}

/**
 * The trail to `drill`: "all <first level, plural>", then each chosen value with its application,
 * each leading to the drill up to it.
 */
export function pieCrumbs(
  points: readonly TelemetryMetricPoint[],
  levels: readonly string[],
  drill: readonly string[],
): PieCrumb[] {
  return [
    { label: `all ${plural(levels[0])}`, application: '', drill: [] },
    ...drill.map((value, depth) => {
      const upTo = drill.slice(0, depth + 1);
      return {
        label: value || `(no ${levels[depth]})`,
        application: applicationOf(drilled(points, levels, upTo)),
        drill: upTo,
      };
    }),
  ];
}

/** What one pie card shows at `drill` (already cut by {@link parseDrill}). */
export function pieView(
  points: readonly TelemetryMetricPoint[],
  spec: PieSpec,
  drill: readonly string[],
): PieView {
  const levels = spec.levels;
  const cut = drill.slice(0, Math.max(0, levels.length - 1));
  const depth = cut.length;
  const groups = groupBy(drilled(points, levels, cut), levels[depth]);
  const { shown, other } = mergeOther(groups);
  const largest = Math.max(0, ...other.map((group) => group.value));
  return {
    level: levels[depth],
    depth,
    last: depth === levels.length - 1,
    next: levels[depth + 1] ?? '',
    drill: cut,
    total: groups.reduce((sum, group) => sum + group.value, 0),
    slices: other.length ? [...shown, otherSlice(other)] : shown,
    other: other.map((group) => ({ ...group, width: barWidth(barFraction(group.value, largest)) })),
    crumbs: pieCrumbs(points, levels, cut),
  };
}
