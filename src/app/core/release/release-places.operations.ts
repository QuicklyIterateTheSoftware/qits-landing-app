import { qitsOperation } from '@qits/angular';
import { listReleaseRequestPlaces } from '../../api/release';
import { LIST_RELEASE_REQUEST_PLACES } from './release-places.consumes';

/**
 * Where the named requests of a project stand and run (`listReleaseRequestPlaces`, qits-5566), at
 * most 200: what a list reads again when the live stream names them, without the list.
 * `release-places.operations.pact.spec.ts` binds it.
 */
export const RELEASE_REQUEST_PLACES = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listReleaseRequestPlaces',
  method: 'GET',
  call: listReleaseRequestPlaces,
  consumes: LIST_RELEASE_REQUEST_PLACES,
});
