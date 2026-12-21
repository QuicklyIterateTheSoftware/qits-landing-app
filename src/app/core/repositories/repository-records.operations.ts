import { qitsOperation } from '@qits/angular';
import { listProjectRepositoryRecords } from '../../api/githost';
import {
  LIST_PROJECT_REPOSITORIES,
  PROJECT_CARD,
  PROJECT_WRAPPER,
  REPOSITORY_NAMES,
  REPOSITORY_PAGE,
  UNDECLARED_REPOSITORIES,
} from './repository-records.consumes';

/**
 * The githost's reads of a project's repository rows (qits-3387, epic qits-3368), for the pages
 * that read through `qitsResource` (qits-2143, qits-2146). They were qits-projects'
 * `listProjectRepositories`, the docs reader's the last to move (qits-3753), so the app reads a
 * project's repositories from the githost alone; the githost's `listProjectRepositoryRecords`
 * answers the same shape and takes the project's id (or slug) as `project`. `repository-records.operations.pact.spec.ts`
 * binds each with the same provider, operationId and `consumes`. The writes stay on qits-projects
 * (`repositories.operations.ts`) until qits-3388.
 *
 * Until qits-3388 the githost follows qits-projects' rows with up to a minute of lag, so a list
 * that reads again after a domain event reads once more after that lag (`rereadAfterFollowLag`).
 */

/**
 * The project's repositories, as far as the Agents page reads them (`PROJECT_WRAPPER`): which one
 * is the wrapper, and its main branch (whose commits read the list again), and each repository's id.
 */
export const LIST_PROJECT_WRAPPER = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'listProjectRepositoryRecords',
  method: 'GET',
  call: listProjectRepositoryRecords,
  consumes: PROJECT_WRAPPER,
});

/**
 * The project's repositories, as far as a project card reads them (`PROJECT_CARD`): what
 * `LIST_PROJECT_WRAPPER` reads, and whether each one is archived. The card counts the live ones and
 * sums their lines per language; the archived ones' lines make one row of their own.
 */
export const PROJECT_CARD_REPOSITORIES = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'listProjectRepositoryRecords',
  method: 'GET',
  call: listProjectRepositoryRecords,
  consumes: PROJECT_CARD,
});

/**
 * The project's repositories whole (`LIST_PROJECT_REPOSITORIES`): the Repositories page's cards
 * and tree, and the UI builder's scope (each repository's component).
 */
export const PROJECT_REPOSITORIES = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'listProjectRepositoryRecords',
  method: 'GET',
  call: listProjectRepositoryRecords,
  consumes: LIST_PROJECT_REPOSITORIES,
});

/**
 * The project's repositories, as far as the Docs pages and the docs reader read them
 * (`REPOSITORY_NAMES`, qits-2336, qits-3753): each one's name, and the wrapper and its main branch.
 */
export const PROJECT_REPOSITORY_NAMES = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'listProjectRepositoryRecords',
  method: 'GET',
  call: listProjectRepositoryRecords,
  consumes: REPOSITORY_NAMES,
});

/**
 * The project's repositories, as far as a repository's page reads them (`REPOSITORY_PAGE`,
 * qits-2478): each one's name and archetype, and the wrapper and its main branch.
 */
export const PROJECT_REPOSITORY_PAGE = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'listProjectRepositoryRecords',
  method: 'GET',
  call: listProjectRepositoryRecords,
  consumes: REPOSITORY_PAGE,
});

/**
 * The project's repositories, as Setup reads them for the ones its wrapper does not name
 * (`UNDECLARED_REPOSITORIES`, qits-3087).
 */
export const SETUP_REPOSITORIES = qitsOperation({
  provider: 'qits-githost-goservice',
  operationId: 'listProjectRepositoryRecords',
  method: 'GET',
  call: listProjectRepositoryRecords,
  consumes: UNDECLARED_REPOSITORIES,
});
