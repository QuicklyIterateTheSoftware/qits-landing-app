import { qitsOperation } from '@qits/angular';
import { getReleaseRequestSizeReport } from '../../api/release';
import { GET_SIZE_REPORT } from './size-report.consumes';

/**
 * A release request's build output sizes (qits-6145), for its Reports tab.
 * `size-report.operations.pact.spec.ts` binds it.
 */
export const SIZE_REPORT = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestSizeReport',
  method: 'GET',
  call: getReleaseRequestSizeReport,
  consumes: GET_SIZE_REPORT,
});
