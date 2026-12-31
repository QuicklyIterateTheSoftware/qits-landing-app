import { qitsOperation } from '@qits/angular';
import { listWork } from '../../api/projects';
import { listReleaseRequests } from '../../api/release';
import {
  LIST_AGENT_RELEASE_REQUESTS,
  LIST_AGENT_WORK,
} from '$core/workspaces/agent-overview.consumes';

/**
 * The reads of a person's page (`/people/:userId`), mirroring an agent's Overview tab: the work
 * assigned to the person and the release requests they take part in, across every project;
 * `person.operations.pact.spec.ts` binds both.
 */

/** Every item assigned to a person, in every project, closed ones too (`listWork?assigneeId=`). */
export const PERSON_WORK = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listWork',
  method: 'GET',
  call: listWork,
  consumes: LIST_AGENT_WORK,
});

/**
 * Every release request a person takes part in, in every project
 * (`listReleaseRequests?state=all&participant=`). Always with a `limit`.
 */
export const PERSON_RELEASE_REQUESTS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listReleaseRequests',
  method: 'GET',
  call: listReleaseRequests,
  consumes: LIST_AGENT_RELEASE_REQUESTS,
});
