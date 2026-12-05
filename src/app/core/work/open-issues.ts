import type { WorkEntry } from './work.consumes';

/**
 * The issues a person still has to answer, oldest first: `entries` holds every work item. The
 * Desk page lists them (`app-open-issues`, qits-1819) and the banner's desk icon counts them
 * (qits-2976), from the same read of the project's work, so the two always agree.
 */
export function openIssues<T extends Pick<WorkEntry, 'archetype' | 'status'>>(
  entries: readonly T[],
): readonly T[] {
  return entries.filter((entry) => entry.archetype === 'ISSUE' && entry.status === 'OPEN');
}

/** The open project's desk icon's accessible name: `Desk`, then the open issues, when any. */
export function deskLabel(openIssueCount: number): string {
  if (openIssueCount <= 0) return 'Desk';
  return `Desk, ${openIssueCount} open ${openIssueCount === 1 ? 'issue' : 'issues'}`;
}
