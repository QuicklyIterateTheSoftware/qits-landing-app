import { qitsOperation } from '@qits/angular';
import { getReleaseRequestUsage } from '../../api/release';
import { GET_RELEASE_USAGE } from './usage.consumes';

/**
 * What a release request used of its node (qits-5539), for its Reports tab.
 * `usage.operations.pact.spec.ts` binds it.
 */
export const RELEASE_USAGE = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestUsage',
  method: 'GET',
  call: getReleaseRequestUsage,
  consumes: GET_RELEASE_USAGE,
});
