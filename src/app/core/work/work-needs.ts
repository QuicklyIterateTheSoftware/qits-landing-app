import { formatInstant } from '$core/release-requests/release-request-model';

/**
 * What a work item needs (epic qits-1899, qits-5194), one of four kinds: another item of its project
 * at a status, a release request (of any project, met at FINALIZED), a branch (of any project, met
 * once it is live) or a date. A needed item's need is met once that item is at or past the status
 * along the walk (DROPPED meets only a DROPPED need). qits-projects says of each whether it is
 * `met`, and `unmetNeeds` counts the rest, those that can no longer be met (`IMPOSSIBLE`) too.
 * Ordering is this link and nothing else: none of it is a block or an agent's wait, and nothing here
 * says "waiting".
 */

/** The kinds of needs, in the order the add form offers them. */
export const NEED_KINDS = ['ITEM', 'RELEASE_REQUEST', 'BRANCH', 'DATE'] as const;
export type NeedKindName = (typeof NEED_KINDS)[number];

/** One need as the reads carry it, cut to what the views show. */
export interface NeedView {
  /** What it names; an answer from before qits-5194 has none, and means an item. */
  readonly kind?: NeedKindName;
  /** OPEN, MET, or IMPOSSIBLE: it can no longer be met, and `reason` says why. */
  readonly state?: string;
  readonly reason?: string;
  /** The needed item or release request, by qualified id (`qits-1897`). */
  readonly qualifiedId?: string | null;
  /** The status it must reach. */
  readonly status?: string;
  /** Where it stands now. */
  readonly currentStatus?: string;
  readonly met?: boolean;
  /** A branch: its project's slug, its repository's name and its own name. */
  readonly project?: string;
  readonly repository?: string;
  readonly branch?: string;
  /** A date, an ISO instant. */
  readonly at?: string;
}

/** One need as a write names it: exactly one kind. */
export type NeedDraft =
  | { readonly item: string; readonly status: string }
  | { readonly releaseRequest: string }
  | { readonly project?: string; readonly repository: string; readonly branch: string }
  | { readonly at: string };

/**
 * The statuses a need can name: the walk, then DROPPED. The status select offers them in this
 * order; qits-projects refuses any other word.
 */
export const NEED_STATUSES = [
  'REPORTED',
  'REFINED',
  'READY_FOR_DEV',
  'IMPLEMENTING',
  'IMPLEMENTED',
  'VERIFYING',
  'VERIFIED',
  'DONE',
  'DROPPED',
] as const;

export const needKind = (need: NeedView): NeedKindName => need.kind ?? 'ITEM';

/** Whether the need can no longer be met. It still counts as not met. */
export const isImpossible = (need: NeedView): boolean => need.state === 'IMPOSSIBLE';

/**
 * What the need names, in one word or two: `qits-1897`, `qits-ci-service-rr-12`,
 * `ticket/nodes-12 in nodes/nodes-app` or `25 Dec 2026 11:34:00Z`. It is unique within an item.
 */
export function needName(need: NeedView): string {
  switch (needKind(need)) {
    case 'BRANCH':
      return `${need.branch ?? '?'} in ${need.project ?? '?'}/${need.repository ?? '?'}`;
    case 'DATE':
      return formatInstant(need.at);
    default:
      return need.qualifiedId ?? '?';
  }
}

/** The need as a write names it; undefined when the read does not say what it names. */
export function needDraft(need: NeedView): NeedDraft | undefined {
  const { qualifiedId, status, project, repository, branch, at } = need;
  switch (needKind(need)) {
    case 'RELEASE_REQUEST':
      return qualifiedId ? { releaseRequest: qualifiedId } : undefined;
    case 'BRANCH':
      return project && repository && branch ? { project, repository, branch } : undefined;
    case 'DATE':
      return at ? { at } : undefined;
    default:
      return qualifiedId && status ? { item: qualifiedId, status } : undefined;
  }
}

/** The needs that are not met yet, in their order. */
export function unmetNeeds(needs: readonly NeedView[] | null | undefined): readonly NeedView[] {
  return (needs ?? []).filter((need) => need.met === false);
}

/**
 * How many needs are not met: the read's own `unmetNeeds` when it carries one, else the count of
 * the needs marked unmet.
 */
export function unmetCount(
  needs: readonly NeedView[] | null | undefined,
  unmet: number | null | undefined,
): number {
  return typeof unmet === 'number' ? unmet : unmetNeeds(needs).length;
}

/**
 * A need in one line: `qits-1897 at VERIFIED (now REFINED)`; without a current status, no "now".
 * A date is only the date, and a need that can no longer be met says why.
 */
export function needLine(need: NeedView): string {
  const what = needName(need);
  if (needKind(need) === 'DATE') return what;
  if (isImpossible(need)) {
    return `${what} at ${need.status ?? '?'} (can no longer be met: ${need.reason ?? '?'})`;
  }
  const now = need.currentStatus ? ` (now ${need.currentStatus})` : '';
  return `${what} at ${need.status ?? '?'}${now}`;
}

/** Whether an item has a need not met yet: its "needs" badge then shows. */
export function hasUnmetNeeds(entry: {
  readonly needs?: readonly NeedView[] | null;
  readonly unmetNeeds?: number | null;
}): boolean {
  return unmetCount(entry.needs, entry.unmetNeeds) > 0;
}
