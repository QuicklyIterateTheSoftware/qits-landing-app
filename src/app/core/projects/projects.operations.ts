import { qitsOperation } from '@qits/angular';
import { getProject, listProjects } from '../../api/projects';
import { listReleaseRequests } from '../../api/release';
import { GET_PROJECT, LIST_PROJECT_RELEASE_REQUESTS, LIST_PROJECTS } from './projects.consumes';

/**
 * qits-projects' project reads declared as operations (qits-2145), for the shell, the project
 * pages and the release request pages, which read through `qitsResource` (qits-2146);
 * `projects.operations.pact.spec.ts` binds each with the same provider, operationId and
 * `consumes`.
 */

/**
 * Every project (`listProjects`): the picker's cards, and the list `SelectedProject` finds the
 * URL's project in.
 */
export const PROJECT_LIST = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listProjects',
  method: 'GET',
  call: listProjects,
  consumes: LIST_PROJECTS,
});

/** One project by its slug (`getProject`): the name a project's page and its Setup page show. */
export const PROJECT_DETAIL = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'getProject',
  method: 'GET',
  call: getProject,
  consumes: GET_PROJECT,
});

/**
 * The release requests of the projects that `project` names, or of all, in one queue
 * (`listReleaseRequests`, qits-5892), as `ProjectReleaseRequests`
 * holds them for the shell: the sidebar's Release Requests line and the agents' waits on a request.
 */
export const PROJECT_RELEASE_REQUESTS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listReleaseRequests',
  method: 'GET',
  call: listReleaseRequests,
  consumes: LIST_PROJECT_RELEASE_REQUESTS,
});
