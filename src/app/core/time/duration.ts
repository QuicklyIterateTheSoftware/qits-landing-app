/** Milliseconds since the epoch of `iso`; none for a missing or unreadable one. */
function at(iso: string | null | undefined): number | undefined {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(ms) ? undefined : ms;
}

/** A duration: `0s`, `45s`, `2m 5s`, `1h 3m`. */
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** A duration in seconds: `0s`, `45s`, `2m 5s`, `1h 3m`; `–` when missing or non-finite. */
export function formatSeconds(seconds: number | null | undefined): string {
  return typeof seconds === 'number' && Number.isFinite(seconds)
    ? formatDuration(seconds * 1000)
    : '–';
}

/** How long from `from` to `to`; `–` when either is missing or unreadable. */
export function durationBetween(
  from: string | null | undefined,
  to: string | null | undefined,
): string {
  const start = at(from);
  const end = at(to);
  return start === undefined || end === undefined ? '–' : formatDuration(end - start);
}

/** A day: past it, an elapsed time reads as when the step started instead (see {@link elapsedSince}). */
const DAY_MS = 86_400_000;

/**
 * How long something has been running: `2m 5s`; `–` when its start is unreadable. Past a day the
 * count says nothing a person can use (and changes with every look), so it is `undefined`, and the
 * page says when it started instead.
 */
export function elapsedSince(
  iso: string | null | undefined,
  nowMs = Date.now(),
): string | undefined {
  const start = at(iso);
  if (start === undefined) return '–';
  const ms = nowMs - start;
  return ms > DAY_MS ? undefined : formatDuration(ms);
}
