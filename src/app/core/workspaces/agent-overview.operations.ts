import { qitsOperation } from '@qits/angular';
import { listWork } from '../../api/projects';
import { listProjectReleaseRequests } from '../../api/release';
import { LIST_AGENT_RELEASE_REQUESTS, LIST_AGENT_WORK } from './agent-overview.consumes';

/**
 * The reads of an agent's Overview tab (qits-5254), the lists the `qits` CLI shows above an agent's
 * terminal; `agent-overview.operations.pact.spec.ts` binds both.
 */

/**
 * Every item assigned to an agent, in every project, closed ones too (`listWork?assigneeId=<agent
 * id>`, qits-5428); without a `limit` the answer is whole. By the id, never the name: another agent
 * may have the same one.
 */
export const AGENT_WORK = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'listWork',
  method: 'GET',
  call: listWork,
  consumes: LIST_AGENT_WORK,
});

/**
 * Every release request an agent takes part in (`listProjectReleaseRequests?state=all&agent=`): it
 * opened or joined it, or added a branch. Always with a `limit`: a long-running agent takes part in
 * more than a thousand, megabytes of them. The open ones come first, then the newest ended ones.
 */
export const AGENT_RELEASE_REQUESTS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listProjectReleaseRequests',
  method: 'GET',
  call: listProjectReleaseRequests,
  consumes: LIST_AGENT_RELEASE_REQUESTS,
});
