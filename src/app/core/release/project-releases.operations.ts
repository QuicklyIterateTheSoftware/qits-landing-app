import { qitsOperation } from '@qits/angular';
import { listProjectReleaseRequests } from '../../api/release';
import { LIST_PROJECT_RELEASES } from './project-releases.consumes';

/**
 * Every request of one project (`listProjectReleaseRequests?state=all`, qits-3653), for each
 * repository's last release on the Components page. `project-releases.operations.pact.spec.ts`
 * binds it with the same provider, operationId and `consumes`.
 */
export const PROJECT_RELEASES = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listProjectReleaseRequests',
  method: 'GET',
  call: listProjectReleaseRequests,
  consumes: LIST_PROJECT_RELEASES,
});
