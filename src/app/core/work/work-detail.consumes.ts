import type {
  GetWorkResponses,
  ListWorkCommentsResponses,
  ListWorkDossierAssetsResponses,
  ListWorkDossierResponses,
} from '../../api/projects';
import type { Consumed } from '@qits/angular';

/**
 * What `WorkDetailStore` reads from qits-projects for one work item's page (epic qits-112). The
 * store passes each list to `consume(...)`, so it cannot read any other field, and its pact spec
 * passes the same lists as `consumes`. To read another field, add it here.
 */

/**
 * `getWork`, by qualified id: the item's own fields the detail views show. A ticket: its type,
 * impetus, assignee and whether it is blocked. A task: its repository, by name (null while qits-githost
 * cannot be read), and when it was started and
 * implemented. Every archetype: its description (Markdown), and the idea inspiring it
 * (epic qits-888) by its logical id (`inspiredByQualifiedId`, qits-3611, which the link names; the
 * answer omits it when no idea inspires the item, so it binds only in "a project with ideas", whose
 * recorded item names one).
 * An epic or a ticket: who holds it, by type and id (qits-5034); a qits-projects from before the
 * ids answers neither member, and the recordings of it bind neither (`heldBy`).
 * A ticket: the error issue it was made from (`errorIssue`, qits-2538: a qits-observability
 * fingerprint; bound in "a ticket made from an error issue" only, the one recording holding it).
 * Every archetype but an issue: what it needs (epic qits-1899), each need's item (its qualified
 * id, title and archetype), the status it needs, where it stands now and whether it is met, and how
 * many are not (`unmetNeeds`): the page's "needs" badge and its Needs panel. From qits-5194 on also
 * each need's kind and state, why it can no longer be met, and a branch's or a date's own members
 * (bound in `RELEASE_NEEDS_STATE`). Its tags, for
 * Reserve for a person (qits-3087).
 * An epic's or a ticket's given-up branches (`givenUpBranches`, qits-5025; the answer omits it when
 * there are none, so it binds only in "a ticket with a given-up branch").
 */
export const GET_WORK = [
  'qualifiedId',
  'archetype',
  'description',
  'ticketType',
  'impetus',
  'assignee',
  'assigneeType',
  'assigneeId',
  'blocked',
  'blockSource',
  'blockReason',
  'repositoryName',
  'implementingAt',
  'implementedAt',
  'inspiredByQualifiedId',
  'errorIssue',
  'needs[].qualifiedId',
  'needs[].title',
  'needs[].archetype',
  'needs[].status',
  'needs[].currentStatus',
  'needs[].met',
  'needs[].kind',
  'needs[].state',
  'needs[].reason',
  'needs[].project',
  'needs[].repository',
  'needs[].branch',
  'needs[].at',
  'unmetNeeds',
  'tags',
  'givenUpBranches[].repository',
  'givenUpBranches[].branch',
  'givenUpBranches[].commit',
  'givenUpBranches[].keptRef',
  'givenUpBranches[].reason',
  'givenUpBranches[].by',
  'givenUpBranches[].at',
] as const;

/**
 * {@link GET_WORK} as it binds a feature's or a task's answer: they are never blocked, so their
 * answer has no `blocked`, `blockSource`, or `blockReason`, and the views read them of an epic or
 * ticket only.
 */
const BLOCK_PATHS = new Set<string>(['blocked', 'blockSource', 'blockReason']);
export const GET_WORK_UNBLOCKABLE = GET_WORK.filter((path) => !BLOCK_PATHS.has(path));

/** `getWork`, by qualified id, for an agent's row and page: what the agent's item still needs. */
export const GET_ITEM_NEEDS = [
  'qualifiedId',
  'needs[].qualifiedId',
  'needs[].status',
  'needs[].currentStatus',
  'needs[].met',
  'needs[].kind',
  'needs[].state',
  'needs[].project',
  'needs[].repository',
  'needs[].branch',
  'needs[].at',
] as const;

/** The item, cut to its needs. */
export type ItemNeeds = Consumed<GetWorkResponses[200], typeof GET_ITEM_NEEDS>;

/** The item, cut to what the store reads. */
export type EntityDetail = Consumed<GetWorkResponses[200], typeof GET_WORK>;

/**
 * `getWork`, by qualified id, for the Schedule tab (`WorkDetailStore.loadCriteria`): an epic's or
 * a ticket's acceptance criteria (one line of Markdown each) and ticket type, which the list of the
 * project's work does not carry. Scheduling is refused without criteria for epics and improvement
 * tickets (optional for bug and maintenance tickets, qits-6152), so the tab shows them beside each
 * item.
 */
export const GET_WORK_CRITERIA = ['acceptanceCriteria', 'ticketType'] as const;

/**
 * `listWorkComments`, by qualified id: the thread, oldest first. The body is Markdown.
 * `authorAgentOf` names the work item whose agent wrote the comment (blank for a person's); the
 * thread shows "`<authorAgentOf>`'s agent" in its place. `authorName` is a person's name;
 * without one the thread shows `author`, an id (qits-5153). `editable` says whether the caller may
 * edit it (only its author may).
 */
export const LIST_WORK_COMMENTS = [
  'entries[].comment.id',
  'entries[].comment.author',
  'entries[].comment.authorName',
  'entries[].comment.authorAgentOf',
  'entries[].comment.body',
  'entries[].comment.createdAt',
  'entries[].comment.editable',
] as const;

/** One comment, cut to what the store reads. */
/** An item's thread, as `WORK_COMMENTS` answers it. */
export type WorkThread = Consumed<ListWorkCommentsResponses[200], typeof LIST_WORK_COMMENTS>;

export type CommentEntry = NonNullable<
  NonNullable<
    Consumed<ListWorkCommentsResponses[200], typeof LIST_WORK_COMMENTS>['entries']
  >[number]['comment']
>;

/**
 * `addWorkComment` and `editWorkComment`, by qualified id: the comment as the write left it. The
 * store puts it in the thread in place of a second read: a new one at the end, an edited one in its
 * place. The same fields as {@link LIST_WORK_COMMENTS}, so it draws the same.
 */
export const WORK_COMMENT = [
  'comment.id',
  'comment.author',
  'comment.authorName',
  'comment.authorAgentOf',
  'comment.body',
  'comment.createdAt',
  'comment.editable',
] as const;

/**
 * `listWorkDossier`, by qualified id: an epic's or a ticket's dossier, each page's title and
 * Markdown body; for a ticket's dossier editing (qits-3087), each page's slug (its address) and
 * version (what a rewrite is checked against).
 */
export const LIST_DOSSIER_PAGES = [
  'pages[].id',
  'pages[].title',
  'pages[].body',
  'pages[].slug',
  'pages[].version',
] as const;

/** One dossier page, cut to what the store reads (the epic's and the ticket's are alike). */
/** A dossier's pages, as `WORK_DOSSIER` answers them. */
export type DossierPages = Consumed<ListWorkDossierResponses[200], typeof LIST_DOSSIER_PAGES>;

export type DossierPage = NonNullable<
  Consumed<ListWorkDossierResponses[200], typeof LIST_DOSSIER_PAGES>['pages']
>[number];

/**
 * `listWorkDossierAssets`, by qualified id: the figures an epic's or a ticket's pages inline, by
 * their id (the browser loads each from `/work/{qualifiedId}/attachments/{id}/content`, and finds
 * the id in the address a page names it with: `figureAddress`) and their label. Not their `url`:
 * stored pages keep older spellings than the one listed (qits-5256, qits-5883).
 */
export const LIST_WORK_DOSSIER_ASSETS = ['assets[].id', 'assets[].label'] as const;

/** One figure, cut to what the store reads. */
export type DossierAsset = NonNullable<
  Consumed<ListWorkDossierAssetsResponses[200], typeof LIST_WORK_DOSSIER_ASSETS>['assets']
>[number];
