import { instantOf, WEEK_DAYS, type WeekDay } from '$core/system/target-maintenance';
import { mib } from './node-allotments';
import type { MaintainedContainer, NodeMaintenanceAnswer } from './nodes.consumes';

/**
 * The maintenance windows of a node (qits-5349, nodes-control's contract §14.13) in words, and the
 * bodies its two forms send. Pure, so the plain specs read them without a component. The days and the
 * times of the forms are those of a target's windows (`core/system/target-maintenance.ts`).
 */

/** What becomes of the containers that run when a window starts. */
export type MaintainedAs = 'keep' | 'stop';

/**
 * A time in the browser's zone, which it names: `2026-12-31 23:00 GMT+1`. The forms take times in that
 * zone, so they are shown in it too (qits-5915).
 */
export function localMinute(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const zone = new Intl.DateTimeFormat('en', { timeZoneName: 'short' })
    .formatToParts(at)
    .find(({ type }) => type === 'timeZoneName')?.value;
  return `${localTime(iso).replace('T', ' ')} ${zone ?? ''}`.trim();
}

/** When a window ends: `until 2026-12-31 22:00 UTC`, or `until somebody ends it`. */
export const windowEnd = (until: string | null): string =>
  until ? `until ${localMinute(until)}` : 'until somebody ends it';

/** A maintenance that holds, in one line: `in maintenance until … (kernel upgrade)`. */
export const maintenanceTitle = (held: { until: string | null; reason: string | null }): string =>
  `in maintenance ${windowEnd(held.until)}${held.reason ? ` (${held.reason})` : ''}`;

/** The client of the service that runs the workspaces and the desk, in any environment. */
const WORKSPACES = /(^|-)qits-workspaces$/;

/**
 * Whether a workspace or the desk is among the containers. A stop would end it for good: its service
 * does not know yet that it starts again (qits-5833). Until then "Stop them" is not offered.
 */
export const holdsWorkspace = (running: readonly MaintainedContainer[]): boolean =>
  running.some(({ consumer }) => WORKSPACES.test(consumer));

/** A container for a person: who requested it, what for, and its memory. */
export const maintainedLabel = ({ consumer, reference, memoryMb }: MaintainedContainer): string =>
  `${[consumer, reference].filter(Boolean).join(', ')} (${mib(memoryMb)})`;

/** What the form of either kind of window holds while it is open. */
export interface MaintenanceDraft {
  /** The window by hand: `datetime-local` values in the browser's time, or empty. */
  readonly startsAt: string;
  readonly until: string;
  /** The recurring one: the days ticked (none: every day), two `HH:mm` and an IANA time zone. */
  readonly days: readonly WeekDay[];
  readonly start: string;
  readonly end: string;
  readonly zone: string;
  readonly reason: string;
  readonly containers: MaintainedAs;
}

/** An empty form: the containers run on. */
export const emptyDraft = (zone: string): MaintenanceDraft => ({
  startsAt: '',
  until: '',
  days: [],
  start: '',
  end: '',
  zone,
  reason: '',
  containers: 'keep',
});

/** An instant as a `datetime-local` field has it, in the browser's time. */
export function localTime(iso: string | null): string {
  if (!iso) return '';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** The form for the present window: a new one replaces all of it, so its values are there already. */
export const draftOf = (
  window: NonNullable<NodeMaintenanceAnswer['window']>,
  zone: string,
): MaintenanceDraft => ({
  ...emptyDraft(zone),
  startsAt: window.holds ? '' : localTime(window.startsAt),
  until: localTime(window.until),
  reason: window.reason ?? '',
  containers: window.containers,
});

/**
 * What to send of the form of a window by hand. The start that it had when the form was opened is left
 * out once it has come: the window has started meanwhile, and keeps its start (qits-5915).
 */
export function startedMeanwhile(
  draft: MaintenanceDraft,
  initial: MaintenanceDraft,
  holds: boolean,
  nowMs = Date.now(),
): MaintenanceDraft {
  const from = instantOf(draft.startsAt);
  const come = !!from && draft.startsAt === initial.startsAt && Date.parse(from) <= nowMs;
  return holds || come ? { ...draft, startsAt: '' } : draft;
}

/** What is wrong with the times of a window by hand; null when they can be sent. */
export function windowProblem(
  { startsAt, until }: Pick<MaintenanceDraft, 'startsAt' | 'until'>,
  nowMs = Date.now(),
): string | null {
  const from = instantOf(startsAt);
  const to = instantOf(until);
  if (from && Date.parse(from) <= nowMs) return 'The start lies in the past.';
  if (to && Date.parse(to) <= nowMs) return 'The end lies in the past.';
  if (from && to && Date.parse(to) <= Date.parse(from)) return 'It ends before it starts.';
  return null;
}

/** What sets the window by hand. What is left out is now, or until somebody ends it. */
export function windowBody(draft: MaintenanceDraft) {
  const startsAt = instantOf(draft.startsAt);
  const until = instantOf(draft.until);
  return {
    ...(startsAt ? { startsAt } : {}),
    ...(until ? { until } : {}),
    ...reasonOf(draft),
    containers: draft.containers,
  };
}

/** What adds a recurring window, the days in the order of the week. */
export function recurringBody(draft: MaintenanceDraft) {
  const days = WEEK_DAYS.filter((day) => draft.days.includes(day));
  return {
    ...(days.length ? { days: [...days] } : {}),
    start: draft.start,
    end: draft.end,
    zone: draft.zone.trim(),
    ...reasonOf(draft),
    containers: draft.containers,
  };
}

const reasonOf = ({ reason }: MaintenanceDraft) => (reason.trim() ? { reason: reason.trim() } : {});
