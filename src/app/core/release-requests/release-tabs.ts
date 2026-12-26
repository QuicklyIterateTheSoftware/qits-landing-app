/** A release request page's tabs, in `?tab=`, in order. */
export const RELEASE_TABS = [
  'overview',
  'builds',
  'tests',
  'commits',
  'changes',
  'comments',
  'reports',
] as const;

/** One of the page's tabs. */
export type ReleaseTab = (typeof RELEASE_TABS)[number];

/** A tab as the strip shows it: its key, its label and, where it is known, a count. */
export interface ReleaseTabEntry {
  readonly key: ReleaseTab;
  readonly label: string;
  readonly count?: number;
}

/** The tab a `?tab=` value names; anything else (or nothing) is the overview. */
export function releaseTabOf(value: string | null | undefined): ReleaseTab {
  return RELEASE_TABS.includes(value as ReleaseTab) ? (value as ReleaseTab) : 'overview';
}

/** The tab strip: the commits counted when known, the comments by their unresolved threads. */
export function releaseTabs(counts: {
  readonly commits?: number;
  readonly unresolvedThreads?: number;
}): readonly ReleaseTabEntry[] {
  return [
    { key: 'overview', label: 'Overview' },
    { key: 'builds', label: 'Builds' },
    // The full test report (qits-5226), read only while the tab is open.
    { key: 'tests', label: 'Tests' },
    { key: 'commits', label: 'Commits', count: counts.commits },
    { key: 'changes', label: 'Changes' },
    // Its review threads (qits-3668); only the unresolved ones are counted, none shows no count.
    { key: 'comments', label: 'Comments', count: counts.unresolvedThreads || undefined },
    // Contracts and coverage (qits-5227) and feature parity (qits-3721), read while the tab is open.
    { key: 'reports', label: 'Reports' },
  ];
}
