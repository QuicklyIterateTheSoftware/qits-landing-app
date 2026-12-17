import type {
  CreateIdeaResponses,
  GetIdeaResponses,
  ListIdeasResponses,
  ReprioritizeIdeaResponses,
} from '../../api/projects';
import type { Consumed } from '@qits/angular';

/**
 * What the idea pages read from qits-projects' `/ideas` doors (epic qits-888), through the
 * operations in `ideas.operations.ts` (qits-2146). Each operation passes its list to `consume(...)`,
 * so a page cannot read any other field, and its pact spec passes the same list as `consumes`. To
 * read another field, add it here.
 */

/**
 * `listIdeas`, by project: each idea's id, its logical id (`<slug>-i-<n>`, qits-3611: shown, and
 * the link's address; the id where it is null), title, derived status and whether it is
 * archived (the list's chip, and the status filter), its rank (`priority`, null for an idea
 * nobody ranked; qits-1791), which orders the list, and the idea enabling it (`enabledBy`, null
 * for none), which the tree view nests it under (qits-2820). The recorded list holds an idea with
 * an enabler and one without, so the pact binds both shapes. `description` is the detail page's.
 */
export const LIST_IDEAS = [
  'ideas[].id',
  'ideas[].qualifiedId',
  'ideas[].title',
  'ideas[].status',
  'ideas[].archived',
  'ideas[].priority',
  'ideas[].enabledBy',
] as const;

/** One idea of the list, cut to what the pages read. */
export type IdeaEntry = NonNullable<
  Consumed<ListIdeasResponses[200], typeof LIST_IDEAS>['ideas']
>[number];

/**
 * `getIdea`, by id or logical id: the idea's page. Its own fields, its logical id shown (qits-3611);
 * the idea enabling it and the ideas it enables linked by their logical ids; the idea enabling it (`enabledByIdea`: its
 * title for the link, and whether it is archived, for the hint), the ideas it enables, and the work
 * naming it as its inspiration (linked by qualified id to the work item page). A field a recording
 * holds as `null` (`enabledByIdea` of an idea nothing enables) binds nothing below it.
 */
export const GET_IDEA = [
  'id',
  'qualifiedId',
  'title',
  'description',
  'status',
  'archived',
  'archiveReason',
  'enabledBy',
  'enabledByIdea.id',
  'enabledByIdea.qualifiedId',
  'enabledByIdea.title',
  'enabledByIdea.archived',
  'enables[].id',
  'enables[].qualifiedId',
  'enables[].title',
  'enables[].status',
  'enables[].archived',
  'inspired[].id',
  'inspired[].qualifiedId',
  'inspired[].title',
  'inspired[].status',
  'inspired[].archetype',
] as const;

/** The idea's page, cut to what the pages read. */
export type IdeaDetail = Consumed<GetIdeaResponses[200], typeof GET_IDEA>;

/**
 * `createIdea`, `patchIdea`, `archiveIdea`, `unarchiveIdea`: the idea as the write left it. The
 * pages go to it (by its logical id, qits-3611), or read its page again; only what says which idea
 * and where it stands is read.
 */
export const IDEA_WRITTEN = ['id', 'qualifiedId', 'title', 'status', 'archived'] as const;

/** A written idea, cut to what the pages read. */
export type WrittenIdea = Consumed<CreateIdeaResponses[201], typeof IDEA_WRITTEN>;

/**
 * `reprioritizeIdea` (qits-1791): the ideas a drop renumbered (the moved one and every rankable idea
 * above it), each with the priority it now holds, which the Ideas page writes into its list.
 */
export const REPRIORITIZE_IDEA = ['items[].id', 'items[].priority'] as const;

/** A drop's renumbered ideas, cut to what the pages read. */
export type IdeaPriorities = Consumed<ReprioritizeIdeaResponses[200], typeof REPRIORITIZE_IDEA>;

/** A refusal (400, 404, 409): the service's own words, shown as they are. */
export const IDEA_REFUSAL = ['message'] as const;
