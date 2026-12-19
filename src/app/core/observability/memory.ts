import { formatBytes } from '$core/artifacts/artifact-listings';
import type { ChipTone } from '$ui/components/chip/chip';
import type { MemoryServiceRow, MemoryVersionRow } from './observability.consumes';

/**
 * What the Memory page (qits-3830) makes of qits-observability's daily memory table: how close a
 * service or one of its versions came to its limit, how that reads, and the order of the rows.
 */

/** The windows the Memory page offers, in UTC days; 10 is the default (the door's own). */
export const MEMORY_DAYS = [1, 7, 10, 35] as const;

/** The default window, in days. */
export const DEFAULT_MEMORY_DAYS = 10;

/** A window's label. */
export function memoryDaysLabel(days: number): string {
  return days === 1 ? 'Today' : `${days} days`;
}

/** `value` as one of the offered windows, else the default. */
export function memoryDaysOf(value: string | null | undefined): number {
  const days = Number(value);
  return (MEMORY_DAYS as readonly number[]).includes(days) ? days : DEFAULT_MEMORY_DAYS;
}

/** The share of the limit a peak at or above which counts as near it. */
export const NEAR_LIMIT = 0.9;

/**
 * How close memory came to its limit, worst first: OOM-killed, at the limit (it was hit, or the
 * peak reached it), near it, with headroom, with no limit (or none read), or not measured.
 */
export type MemoryPressure = 'oom' | 'limit' | 'near' | 'ok' | 'unlimited' | 'unmeasured';

/** What `pressureOf` reads: a service's or a version's figures. */
type MemoryFigures = Pick<MemoryVersionRow, 'peakBytes' | 'limitBytes' | 'oomKills' | 'limitHits'>;

/** A byte figure the table may answer null: a positive number, else null. */
function bytes(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/** The peak's share of the limit (0.97 is 97%), or null with either unknown. */
export function limitShare(row: MemoryFigures): number | null {
  const peak = bytes(row.peakBytes);
  const limit = bytes(row.limitBytes);
  return peak === null || limit === null ? null : peak / limit;
}

/** How close `row` came to its limit. */
export function pressureOf(row: MemoryFigures): MemoryPressure {
  if ((row.oomKills ?? 0) > 0) return 'oom';
  const share = limitShare(row);
  if ((row.limitHits ?? 0) > 0 || (share !== null && share >= 1)) return 'limit';
  if (share !== null && share >= NEAR_LIMIT) return 'near';
  if (share !== null) return 'ok';
  return bytes(row.peakBytes) === null ? 'unmeasured' : 'unlimited';
}

/** A pressure's chip label; empty for headroom, which shows no chip. */
export function pressureLabel(pressure: MemoryPressure): string {
  switch (pressure) {
    case 'oom':
      return 'OOM-killed';
    case 'limit':
      return 'at limit';
    case 'near':
      return 'near limit';
    case 'unlimited':
      return 'no limit';
    case 'unmeasured':
      return 'not measured';
    default:
      return '';
  }
}

/** A pressure's chip tone. */
export function pressureTone(pressure: MemoryPressure): ChipTone {
  switch (pressure) {
    case 'oom':
      return 'failed';
    case 'limit':
    case 'near':
      return 'waiting';
    case 'ok':
      return 'ok';
    default:
      return 'neutral';
  }
}

/** The fill of a pressure's bar, written out in full so Tailwind finds it. */
export function pressureBar(pressure: MemoryPressure): string {
  switch (pressure) {
    case 'oom':
      return 'bg-danger';
    case 'limit':
    case 'near':
      return 'bg-warning';
    default:
      return 'bg-success';
  }
}

const RANK: Readonly<Record<MemoryPressure, number>> = {
  oom: 0,
  limit: 1,
  near: 2,
  ok: 3,
  unlimited: 4,
  unmeasured: 5,
};

/**
 * The services worst first: by pressure, then by the larger share of the limit, then by the larger
 * peak, then by name.
 */
export function byPressure(services: readonly MemoryServiceRow[]): MemoryServiceRow[] {
  return [...services].sort(
    (a, b) =>
      RANK[pressureOf(a)] - RANK[pressureOf(b)] ||
      (limitShare(b) ?? -1) - (limitShare(a) ?? -1) ||
      (bytes(b.peakBytes) ?? 0) - (bytes(a.peakBytes) ?? 0) ||
      (a.service ?? '').localeCompare(b.service ?? ''),
  );
}

/** A byte figure as the page shows it: `256 MiB`, or `—` when none was read. */
export function memoryBytes(value: number | null | undefined): string {
  return bytes(value) === null ? '—' : formatBytes(value);
}

/** The peak's share of the limit as a whole percentage (`97%`), or empty. */
export function sharePercent(row: MemoryFigures): string {
  const share = limitShare(row);
  return share === null ? '' : `${Math.round(share * 100)}%`;
}

/** The bar's width in percent of the track: the share, capped at the full track. */
export function barWidth(row: MemoryFigures): number {
  const share = limitShare(row);
  return share === null ? 0 : Math.min(100, Math.round(share * 1000) / 10);
}

/** `n` with its noun, `1 OOM kill`, `7 limit hits`. */
export function counted(n: number | null | undefined, one: string, many: string): string {
  const count = n ?? 0;
  return `${count} ${count === 1 ? one : many}`;
}

/** The days a version ran, `2025-12-30 – 2025-12-31`, or the one day. */
export function versionDays(version: Pick<MemoryVersionRow, 'firstDay' | 'lastDay'>): string {
  const first = version.firstDay ?? '';
  const last = version.lastDay ?? '';
  if (!first || first === last) return last || first;
  return last ? `${first} – ${last}` : first;
}
