import { payloadOf, type WithPayload } from '$core/events/refresh-on';
import type { WorkEntry } from './work.consumes';

/**
 * The issues a person still has to answer, oldest first: `entries` holds every work item. The
 * Desk page lists them (`app-open-issues`, qits-1819) and the banner's desk icon counts them
 * (qits-2976), from the same read, so the two always agree.
 */
export function openIssues<T extends Pick<WorkEntry, 'archetype' | 'status'>>(
  entries: readonly T[],
): readonly T[] {
  return entries.filter((entry) => entry.archetype === 'ISSUE' && entry.status === 'OPEN');
}

/**
 * Whether a work event (`EntityCreated`, `EntityTransitioned`) names an issue, of any project: what
 * the open issues are read again after. One that does not say an archetype counts, one read too many
 * rather than a change missed.
 */
export function mayNameIssue(event: WithPayload): boolean {
  const payload = payloadOf(event);
  const entities = payload?.['entities'];
  const named: readonly unknown[] = Array.isArray(entities) ? entities : [payload];
  return named.some((one) => {
    const archetype = (one as { archetype?: unknown } | undefined)?.archetype;
    return archetype === undefined || archetype === 'ISSUE';
  });
}

/** Whether a resource's last read failed, the first one or one after it. */
export function readFailed(read: { status(): string; reloadError(): unknown }): boolean {
  return read.status() === 'error' || read.reloadError() !== undefined;
}

/** The desk icon's accessible name: `Desk`, then the open issues, when any, or that their read failed. */
export function deskLabel(openIssueCount: number, failed = false): string {
  if (failed) return 'Desk, open issues unknown';
  if (openIssueCount <= 0) return 'Desk';
  return `Desk, ${openIssueCount} open ${openIssueCount === 1 ? 'issue' : 'issues'}`;
}
