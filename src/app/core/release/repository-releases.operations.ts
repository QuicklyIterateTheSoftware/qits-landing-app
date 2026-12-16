import { qitsOperation } from '@qits/angular';
import { listRepositoryReleaseRequests } from '../../api/release';
import { LIST_REPOSITORY_RELEASES } from './repository-releases.consumes';

/**
 * One repository's requests for its last release on the Components page
 * (`listRepositoryReleaseRequests` with no `state`: its open requests plus its last ten finalized
 * ones; qits-3653, qits-4011). Read once per repository rather than the project's whole history
 * (`listProjectReleaseRequests?state=all`, which took seconds on a project with a long one).
 * `repository-releases.operations.pact.spec.ts` binds it with the same provider, operationId and
 * `consumes`.
 */
export const REPOSITORY_RELEASES = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listRepositoryReleaseRequests',
  method: 'GET',
  call: listRepositoryReleaseRequests,
  consumes: LIST_REPOSITORY_RELEASES,
});
