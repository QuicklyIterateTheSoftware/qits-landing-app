import { qitsOperation } from '@qits/angular';
import { listMirrorRepositories } from '../../api/artifacts';
import { LIST_REPOSITORIES } from './repositories.consumes';

/**
 * qits-artifacts' mirror cache roots (qits-2471, qits-4207) declared as an operation, read by the
 * Mirror section's Caches page through its own `qitsResource`; `repositories.operations.pact.spec.ts`
 * binds it.
 *
 * `REPOSITORY_LIST`: `GET /artifacts/api/mirror/repositories`, `{ repositories: [...] }` by name:
 * the npm, go and maven caches and one OCI namespace per upstream. A running artifacts service
 * re-seeds its package caches at boot, so `repositories: []` is rare; a database fault is a 5xx,
 * never an empty list.
 */
export const REPOSITORY_LIST = qitsOperation({
  provider: 'qits-artifacts-goservice',
  operationId: 'listMirrorRepositories',
  method: 'GET',
  call: listMirrorRepositories,
  consumes: LIST_REPOSITORIES,
});
