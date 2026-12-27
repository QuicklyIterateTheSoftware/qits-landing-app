import type { Consumed } from '@qits/angular';
import type { GetReleaseRequestUsageResponses } from '../../api/release';

/**
 * `RELEASE_USAGE` (`getReleaseRequestUsage`, qits-5539): what a release request used of its node over
 * time and by step, beside what everything else there used. A node's writes and memory are null
 * where they are not known.
 */
export const GET_RELEASE_USAGE = [
  'totals.seconds',
  'totals.cpuSeconds',
  'totals.writtenBytes',
  'totals.peakMemoryBytes',
  'containers[].targetName',
  'containers[].cores',
  'containers[].nodeMemoryBytes',
  'containers[].diskEstimated',
  'containers[].others',
  'containers[].points[].at',
  'containers[].points[].seconds',
  'containers[].points[].cores',
  'containers[].points[].nodeCores',
  'containers[].points[].writtenBytes',
  'containers[].points[].nodeWrittenBytes',
  'containers[].points[].memoryBytes',
  'containers[].points[].nodeMemoryBytes',
  'steps[].stepRunId',
  'steps[].step',
  'steps[].worktree',
  'steps[].state',
  'steps[].attempt',
  'steps[].startedAt',
  'steps[].seconds',
  'steps[].cores',
  'steps[].otherCores',
  'steps[].writtenBytes',
  'steps[].waitCpu',
  'steps[].waitDisk',
  'steps[].waitMemory',
  'steps[].shared',
  'steps[].shortage',
] as const;

/** What a request used. */
export type ReleaseUsageAnswer = Consumed<
  GetReleaseRequestUsageResponses[200],
  typeof GET_RELEASE_USAGE
>;

/** One container of the request, with its points. */
export type UsageContainer = NonNullable<ReleaseUsageAnswer['containers']>[number];

/** What one step used. */
export type UsageStep = NonNullable<ReleaseUsageAnswer['steps']>[number];
