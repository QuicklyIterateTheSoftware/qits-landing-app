import type { Consumed } from '@qits/angular';
import type { ListPlacesOfReleaseRequestsResponses } from '../../api/release';

/**
 * `RELEASE_REQUEST_PLACES` (`listPlacesOfReleaseRequests`, qits-5566, qits-5892): where some of the
 * listed requests stand in the queue and run, the fields the lists show of `queue` and `placement`.
 */
export const LIST_RELEASE_REQUEST_PLACES = [
  'requests[].qualifiedId',
  'requests[].queue.group',
  'requests[].queue.position',
  'requests[].queue.reason',
  'requests[].queue.predictedStartAt',
  'requests[].queue.predictedFinishAt',
  'requests[].placement.node',
  'requests[].placement.memoryMb',
  'requests[].placement.requestedMb',
  'requests[].placement.phase',
  'requests[].placement.step',
  'requests[].placement.since',
  'requests[].placement.wait',
  'requests[].placement.waitNode',
  'requests[].placement.detail',
  'requests[].placement.stepRunId',
  'requests[].placement.tests.run',
  'requests[].placement.tests.failed',
  'requests[].placement.tests.skipped',
  'requests[].placement.tests.expected',
] as const;

/** One request's place. */
export type ReleasePlace = NonNullable<
  Consumed<
    ListPlacesOfReleaseRequestsResponses[200],
    typeof LIST_RELEASE_REQUEST_PLACES
  >['requests']
>[number];
