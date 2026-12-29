import { qitsOperation } from '@qits/angular';
import { listPlacesOfReleaseRequests } from '../../api/release';
import { LIST_RELEASE_REQUEST_PLACES } from './release-places.consumes';

/**
 * Where the named requests stand and run (`listPlacesOfReleaseRequests`, qits-5566, qits-5892), in the
 * queue of the projects that `project` names (those the list was read with), or of all, at
 * most 200: what a list reads again when the live stream names them, without the list.
 * `release-places.operations.pact.spec.ts` binds it.
 */
export const RELEASE_REQUEST_PLACES = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listPlacesOfReleaseRequests',
  method: 'GET',
  call: listPlacesOfReleaseRequests,
  consumes: LIST_RELEASE_REQUEST_PLACES,
});
