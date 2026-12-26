import type { ListProjectWorkData } from '../../api/projects';

/** A filter of qits-projects' work list door (`listProjectWork`'s query). */
export type WorkQuery = NonNullable<ListProjectWorkData['query']>;

/**
 * The narrow reads of a project's work list (qits-5108), in place of the whole list (every item,
 * closed ones included: thousands of entries) that every reader made before. Each reader asks for
 * no more than it shows:
 *
 * - {@link ACTIVE_WORK}, {@link VERIFIED_WORK}, {@link DONE_FEATURES}, {@link DONE_TASKS}: the work
 *   pages' work outside the Archive (`SelectedWork`): everything not yet VERIFIED, the Acceptance
 *   list, and the finished pieces an open epic still shows (its epic board's DONE rows and cards,
 *   its tally of verified tasks). The Archive, and a page of an item none of these holds, read the
 *   whole list instead.
 * - {@link OPEN_ISSUES_ONLY}: the Desk's open issues and the desk icon's badge, of all projects.
 * - {@link REFINED_WORK}: a project card's count of work (`countsAsWork`: REFINED, for now).
 */

/** Every item not VERIFIED, DONE or DROPPED: REPORTED to VERIFYING, the issues' statuses too. */
export const ACTIVE_WORK = { active: true } as const satisfies WorkQuery;

/** The VERIFIED items: the Acceptance list, an epic board's Verified column, a tally's verified. */
export const VERIFIED_WORK = { status: 'VERIFIED' } as const satisfies WorkQuery;

/** The DONE features: an open epic's board still draws their rows (`epic-board.ts`). */
export const DONE_FEATURES = { archetype: 'FEATURE', status: 'DONE' } as const satisfies WorkQuery;

/** The DONE tasks: an open epic's board draws them muted, and its tally counts them verified. */
export const DONE_TASKS = { archetype: 'TASK', status: 'DONE' } as const satisfies WorkQuery;

/** The reads that together make the work pages' work outside the Archive (`SelectedWork`). */
export const OPEN_WORK_QUERIES: readonly WorkQuery[] = [
  ACTIVE_WORK,
  VERIFIED_WORK,
  DONE_FEATURES,
  DONE_TASKS,
];

/** The OPEN issues (of all projects, `listWork`), all the Desk lists and the desk icon counts (`openIssues`). */
export const OPEN_ISSUES_ONLY = { archetype: 'ISSUE', status: 'OPEN' } as const satisfies WorkQuery;

/** The REFINED items, of which a project card counts the epics and tickets (`countsAsWork`). */
export const REFINED_WORK = { status: 'REFINED' } as const satisfies WorkQuery;
