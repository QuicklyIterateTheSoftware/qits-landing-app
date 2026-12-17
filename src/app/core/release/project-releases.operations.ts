import { qitsOperation } from '@qits/angular';
import { listProjectLastReleases } from '../../api/release';
import { LIST_PROJECT_RELEASES } from './project-releases.consumes';

/**
 * Each repository's last release request in one project (`listProjectLastReleases`, qits-4011):
 * its open request, else its last released one, for the Components page (qits-3653). One request a
 * repository, not the project's whole history. `project-releases.operations.pact.spec.ts` binds it
 * with the same provider, operationId and `consumes`.
 */
export const PROJECT_RELEASES = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listProjectLastReleases',
  method: 'GET',
  call: listProjectLastReleases,
  consumes: LIST_PROJECT_RELEASES,
});
