/**
 * Shared time and recurring-schedule helpers (maintenance windows, work-need dates).
 * Pure, so plain specs read them without a component.
 */

/** The days a recurring schedule can start on, in week order. */
export const WEEK_DAYS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
] as const;

/** A day a recurring schedule can start on. */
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
 * `(whole day)` when start and end are equal.
 */
export function scheduleWindow(schedule: {
  readonly start?: string | null;
  readonly end?: string | null;
  readonly zone?: string | null;
}): string {
  const start = schedule.start ?? '';
  const end = schedule.end ?? '';
  const over =
    start && end ? (end === start ? ' (whole day)' : end < start ? ' (next day)' : '') : '';
  return `${start}–${end}${over} ${schedule.zone ?? ''}`.trim();
}

/** The ISO instant of a `datetime-local` value in the browser's time; undefined when unreadable. */
export function instantOf(local: string): string | undefined {
  if (!local.trim()) return undefined;
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** The browser's own IANA zone, which a schedule form starts from (UTC when unknown). */
export function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Whether a schedule draft can be sent: both times `HH:mm` and a zone named. */
export const scheduleValid = (draft: {
  readonly start: string;
  readonly end: string;
  readonly zone: string;
}): boolean => HH_MM.test(draft.start) && HH_MM.test(draft.end) && draft.zone.trim() !== '';
