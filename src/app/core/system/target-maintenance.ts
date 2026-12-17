import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import type {
  AddTargetMaintenanceScheduleRequest,
  SetTargetMaintenanceRequest,
} from '../../api/system';
import type { MaintenanceSchedule } from './target-maintenance.consumes';
import type { TargetRow } from './targets.consumes';

/**
 * A target's maintenance windows (qits-3705), as its card on the Targets page says them, and the
 * bodies its Start maintenance and Add schedule forms send. Pure, so the plain specs read them
 * without a component.
 */

/** A value the service may send as null where the document says absent. */
const given = (value: string | null | undefined): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined;

/** Whether two instants fall on the same UTC day. */
const sameUtcDay = (a: Date, b: Date): boolean =>
  a.getUTCFullYear() === b.getUTCFullYear() &&
  a.getUTCMonth() === b.getUTCMonth() &&
  a.getUTCDate() === b.getUTCDate();

const pad = (value: number): string => `${value}`.padStart(2, '0');

/**
 * When a window ends, short: `18:00Z` on the day `now` falls on, else the whole instant
 * (`formatInstant`, UTC like every other time on the page); `until cleared` without an end.
 */
export function untilText(iso: string | null | undefined, nowMs = Date.now()): string {
  const at = given(iso);
  if (!at) return 'until cleared';
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return `until ${at}`;
  return sameUtcDay(date, new Date(nowMs))
    ? `until ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}Z`
    : `until ${formatInstant(at)}`;
}

/** Whether a maintenance window holds the target now. */
export const inMaintenance = (row: Pick<TargetRow, 'maintenance'>): boolean =>
  row.maintenance?.active === true;

/**
 * The headline while a window holds the target: `In maintenance until 18:00Z (kernel upgrade)`,
 * or `until cleared` for an ad hoc window without an end. Undefined while none holds it.
 */
export function maintenanceLine(
  row: Pick<TargetRow, 'maintenance'>,
  nowMs = Date.now(),
): string | undefined {
  const maintenance = row.maintenance;
  if (!maintenance?.active) return undefined;
  const reason = given(maintenance.reason);
  return `In maintenance ${untilText(maintenance.until, nowMs)}${reason ? ` (${reason})` : ''}`;
}

/** How each kind of window is said. */
const KINDS: Readonly<Record<string, string>> = {
  AD_HOC: 'Ad hoc',
  SCHEDULED: 'Scheduled',
};

/** What a window does to running leases. */
const LEASES: Readonly<Record<string, string>> = {
  DRAIN: 'running leases finish, no new ones start',
  END: 'running leases were ended',
};

/**
 * The detail under the headline: which kind of window, who started it and when, and what it does
 * to running leases: `Ad hoc · started by an-operator 2h ago · running leases finish, no new
 * ones start`. Undefined while none holds the target.
 */
export function maintenanceDetail(
  row: Pick<TargetRow, 'maintenance'>,
  nowMs = Date.now(),
): string | undefined {
  const maintenance = row.maintenance;
  if (!maintenance?.active) return undefined;
  const parts: string[] = [];
  const kind = maintenance.kind ? KINDS[maintenance.kind] : undefined;
  if (kind) parts.push(kind);
  const by = given(maintenance.startedBy);
  const since = given(maintenance.startedAt);
  if (by || since) {
    parts.push(
      `started${by ? ` by ${by}` : ''}${since ? ` ${formatRelativeTime(since, nowMs)}` : ''}`,
    );
  }
  const leases = maintenance.leases ? LEASES[maintenance.leases] : undefined;
  if (leases) parts.push(leases);
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * An ad hoc window set but not started yet: `Maintenance from 18 Dec 2026 22:00:00Z until
 * cleared (kernel upgrade) · set by an-operator`, with `running leases will be ended` for END.
 * Undefined while there is none, or it is the one holding the target now.
 */
export function upcomingWindowLine(
  row: Pick<TargetRow, 'maintenanceWindow'>,
  nowMs = Date.now(),
): string | undefined {
  const window = row.maintenanceWindow;
  if (!window || window.active) return undefined;
  const starts = given(window.startsAt);
  if (!starts) return undefined;
  const reason = given(window.reason);
  const by = given(window.setBy);
  const ends = window.leases === 'END' ? ' · running leases will be ended' : '';
  return (
    `Maintenance from ${formatInstant(starts)} ${untilText(window.until, nowMs)}` +
    `${reason ? ` (${reason})` : ''}${by ? ` · set by ${by}` : ''}${ends}`
  );
}

/** Whether the target holds an ad hoc window, running or still to start, that End can clear. */
export const holdsAdHocWindow = (row: Pick<TargetRow, 'maintenanceWindow'>): boolean =>
  !!row.maintenanceWindow;

/** The days a schedule can start on, in week order, as qits-system names them. */
export const WEEK_DAYS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
] as const;

/** A day a schedule can start on. */
export type WeekDay = (typeof WEEK_DAYS)[number];

/** `MONDAY` as `Mon`. */
export const shortDay = (day: string): string =>
  day.length >= 3 ? `${day.slice(0, 1).toUpperCase()}${day.slice(1, 3).toLowerCase()}` : day;

/** A schedule's days: `Sat, Sun`, or `Every day` for all seven (or none sent). */
export function scheduleDays(days: readonly string[] | null | undefined): string {
  if (!days || days.length === 0 || days.length === WEEK_DAYS.length) return 'Every day';
  return days.map(shortDay).join(', ');
}

/**
 * A schedule's window: `22:00–06:00 Europe/Berlin`, `(next day)` when it runs over midnight and
 * `(whole day)` when start and end are equal, as qits-system reads them.
 */
export function scheduleWindow(
  schedule: Pick<MaintenanceSchedule, 'start' | 'end' | 'zone'>,
): string {
  const start = schedule.start ?? '';
  const end = schedule.end ?? '';
  const over =
    start && end ? (end === start ? ' (whole day)' : end < start ? ' (next day)' : '') : '';
  return `${start}–${end}${over} ${schedule.zone ?? ''}`.trim();
}

/** When a schedule's next window starts, or `—`. */
export const scheduleNext = (schedule: Pick<MaintenanceSchedule, 'nextStartsAt'>): string =>
  formatInstant(schedule.nextStartsAt);

/** What the Start maintenance form holds while it is open. */
export interface MaintenanceDraft {
  /** A `datetime-local` value in the browser's time, or empty for until cleared. */
  readonly until: string;
  readonly reason: string;
  /** End running leases when it starts (END); unticked they drain (DRAIN). */
  readonly endLeases: boolean;
}

/** An empty Start maintenance form: until cleared, no reason, leases drain. */
export const EMPTY_MAINTENANCE: MaintenanceDraft = { until: '', reason: '', endLeases: false };

/** The ISO instant of a `datetime-local` value in the browser's time; undefined when unreadable. */
export function instantOf(local: string): string | undefined {
  if (!local.trim()) return undefined;
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** Whether the draft's until is empty or a time after `now`. */
export function untilValid(draft: Pick<MaintenanceDraft, 'until'>, nowMs = Date.now()): boolean {
  if (!draft.until.trim()) return true;
  const at = instantOf(draft.until);
  return !!at && new Date(at).getTime() > nowMs;
}

/**
 * What Start maintenance sends: `leases` always (DRAIN unless End running leases is ticked),
 * `until` and `reason` only when given. The window starts now.
 */
export function maintenanceBody(draft: MaintenanceDraft): SetTargetMaintenanceRequest {
  const until = instantOf(draft.until);
  const reason = draft.reason.trim();
  return {
    ...(until ? { until } : {}),
    ...(reason ? { reason } : {}),
    leases: draft.endLeases ? 'END' : 'DRAIN',
  };
}

/** What the Add schedule form holds while it is open. */
export interface ScheduleDraft {
  /** The days ticked; none is every day. */
  readonly days: readonly WeekDay[];
  /** `HH:mm`. */
  readonly start: string;
  /** `HH:mm`. */
  readonly end: string;
  /** An IANA time zone. */
  readonly zone: string;
  readonly reason: string;
}

/** The browser's own IANA zone, which the Add schedule form starts from (UTC when unknown). */
export function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** An empty Add schedule form in `zone`: every day, no times yet. */
export const emptySchedule = (zone: string): ScheduleDraft => ({
  days: [],
  start: '',
  end: '',
  zone,
  reason: '',
});

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Whether the draft can be sent: both times `HH:mm` and a zone named. */
export const scheduleValid = (draft: ScheduleDraft): boolean =>
  HH_MM.test(draft.start) && HH_MM.test(draft.end) && draft.zone.trim() !== '';

/** What Add schedule sends: `days` in week order only when some are ticked, `reason` when given. */
export function scheduleBody(draft: ScheduleDraft): AddTargetMaintenanceScheduleRequest {
  const days = WEEK_DAYS.filter((day) => draft.days.includes(day));
  const reason = draft.reason.trim();
  return {
    ...(days.length ? { days: [...days] } : {}),
    start: draft.start,
    end: draft.end,
    zone: draft.zone.trim(),
    ...(reason ? { reason } : {}),
  };
}
