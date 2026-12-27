import { recorded } from '@qits/angular/testing/browser';
import type { GetReleaseRequestUsageResponses } from '../../app/api/release';
import { goldenMaster } from './golden-master';

const STATE = 'a failed release request with its measured use';
const T0 = Date.parse('2026-01-01T12:00:00Z');
/** This request's cores and the node's, every 30 s: the node fills up and the request waits. */
const CORES = [1, 6, 9, 9, 7, 3, 2, 2, 5, 6].map((own, i) => [
  own,
  own + [2, 3, 2, 3, 5, 9, 10, 10, 6, 2][i],
]);

/** What the request writes in those 30 s: an install at the start, an image near the end. */
const WRITTEN = [20e6, 240e6, 60e6, 10e6, 5e6, 5e6, 10e6, 200e6, 40e6, 10e6];
/** What the rest of the node writes meanwhile. */
const OTHERS = [30e6, 40e6, 30e6, 90e6, 400e6, 500e6, 450e6, 120e6, 60e6, 30e6];
const sumTo = (values: readonly number[], last: number) =>
  values.slice(0, last + 1).reduce((sum, value) => sum + value, 0);

/**
 * The recorded use of a failed request, drawn out: a recording's instants are all the same and its
 * two points alike, so this has ten of them that differ, registered as the operation it answers.
 */
export async function usageAnswer(): Promise<GetReleaseRequestUsageResponses[200]> {
  const operationId = 'getReleaseRequestUsage';
  const answer = await goldenMaster<GetReleaseRequestUsageResponses[200]>(
    STATE,
    operationId,
    'qits-release',
  );
  const [container] = answer.containers;
  const points = CORES.map(([cores, nodeCores], i) => ({
    ...container.points[0],
    at: new Date(T0 + 30_000 * (i + 1)).toISOString(),
    cores,
    nodeCores,
    writtenBytes: sumTo(WRITTEN, i),
    nodeWrittenBytes: sumTo(WRITTEN, i) + sumTo(OTHERS, i),
    memoryBytes: 1e9 + 3e8 * cores,
    nodeMemoryBytes: 12e9 + 1e9 * nodeCores,
  }));
  const totals = {
    ...answer.totals,
    seconds: 300,
    cpuSeconds: 30 * CORES.reduce((sum, [own]) => sum + own, 0),
    writtenBytes: 600e6,
    peakMemoryBytes: 3.7e9,
  };
  return recorded(
    { ...answer, totals, containers: [{ ...container, points }] },
    { provider: 'qits-release-service', state: STATE, operationId },
  );
}
