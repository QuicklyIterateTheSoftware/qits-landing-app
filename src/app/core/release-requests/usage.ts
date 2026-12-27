import type { AreaPoint } from '$ui/components/area-chart/area-chart';
import type { ReleaseUsageAnswer, UsageContainer, UsageStep } from './usage.consumes';

/** What a request used on one node: its containers there, one after another, on one time axis. */
export interface NodeUsage {
  readonly name: string | null;
  readonly cores: number;
  readonly memoryBytes: number | null;
  readonly diskEstimated: boolean;
  /** The other requests that ran there meanwhile. */
  readonly others: readonly string[];
  /** Each point's values: this request, then the rest of the node where it is known. */
  readonly cpu: readonly AreaPoint[];
  /** Writes in bytes a second. */
  readonly disk: readonly AreaPoint[];
  readonly memory: readonly AreaPoint[];
  /** What this request alone wrote there in all. */
  readonly writtenBytes: number;
  /** Whether the writes of the rest of the node are known. */
  readonly restOfDisk: boolean;
  /** Whether the memory of the rest of the node is known. */
  readonly restOfMemory: boolean;
}

/** `own` and what the node had beyond it; `own` alone where the node's is not known. */
const beside = (own: number, node: number | null, known: boolean): number[] =>
  known ? [own, Math.max(0, (node ?? own) - own)] : [own];

/** The nodes a request ran on, in the order it came to them. */
export function usageByNode(answer: ReleaseUsageAnswer): NodeUsage[] {
  const groups = new Map<string, UsageContainer[]>();
  for (const container of answer.containers) {
    if (!container.points.length) continue;
    const key = `${container.targetName} ${container.cores}`;
    groups.set(key, [...(groups.get(key) ?? []), container]);
  }
  return [...groups.values()].map((containers) => {
    const points = containers.flatMap((container) => container.points);
    const restOfDisk = points.every((point) => point.nodeWrittenBytes !== null);
    const restOfMemory = points.every((point) => point.nodeMemoryBytes !== null);
    const cpu: AreaPoint[] = [];
    const disk: AreaPoint[] = [];
    const memory: AreaPoint[] = [];
    let writtenBytes = 0;
    for (const container of containers) {
      if (cpu.length) for (const line of [cpu, disk, memory]) line.push({ x: 0, values: null });
      // Each point has the total so far of its container: the difference is what its seconds wrote.
      let [before, nodeBefore] = [0, 0];
      container.points.forEach((point, i) => {
        const x = Date.parse(point.at);
        const use = beside(point.cores, point.nodeCores, true);
        const held = beside(point.memoryBytes, point.nodeMemoryBytes, restOfMemory);
        const written = Math.max(before, point.writtenBytes ?? 0);
        const nodeWritten = Math.max(nodeBefore, point.nodeWrittenBytes ?? 0);
        const perSecond = (bytes: number) => (point.seconds > 0 ? bytes / point.seconds : 0);
        const rate = beside(
          perSecond(written - before),
          perSecond(nodeWritten - nodeBefore),
          restOfDisk,
        );
        writtenBytes += written - before;
        [before, nodeBefore] = [written, nodeWritten];
        // A point is of the seconds before it, so the areas start with those.
        const starts = i === 0 ? [x - 1000 * point.seconds, x] : [x];
        for (const at of starts) {
          cpu.push({ x: at, values: use });
          disk.push({ x: at, values: rate });
          memory.push({ x: at, values: held });
        }
      });
    }
    return {
      name: containers[0].targetName,
      cores: containers[0].cores,
      memoryBytes: containers[0].nodeMemoryBytes,
      diskEstimated: containers.some((container) => container.diskEstimated),
      others: [...new Set(containers.flatMap((container) => container.others))].sort(),
      cpu,
      disk,
      memory,
      writtenBytes,
      restOfDisk,
      restOfMemory,
    };
  });
}

/** The mean of a series over time, each value held since the point before it. */
export function average(points: readonly AreaPoint[], series: number): number {
  let [sum, millis] = [0, 0];
  points.forEach((point, i) => {
    const before = points[i - 1];
    if (!point.values || !before?.values) return;
    sum += point.values[series] * (point.x - before.x);
    millis += point.x - before.x;
  });
  return millis ? sum / millis : 0;
}

/** The highest value of a series. */
export const peak = (points: readonly AreaPoint[], series: number): number =>
  Math.max(0, ...points.map((point) => point.values?.[series] ?? 0));

/** `0.4 cores`, `12 cores`: one decimal below ten. */
export function coresText(cores: number): string {
  const rounded = cores < 10 ? Number(cores.toFixed(1)) : Math.round(cores);
  return `${rounded} ${rounded === 1 ? 'core' : 'cores'}`;
}

/** The steps worth a row, in the order they started: those of 5 s and more, that failed or fell short. */
export const shownSteps = (steps: readonly UsageStep[]): UsageStep[] =>
  steps.filter((step) => step.seconds >= 5 || step.state === 'FAILED' || !!step.shortage);

/** What a step waited for most, from 5 % of its time: `41% for CPU`; none below that. */
export function waitText(step: Pick<UsageStep, 'waitCpu' | 'waitDisk' | 'waitMemory'>): string {
  const [share, name] = (
    [
      [step.waitCpu, 'CPU'],
      [step.waitDisk, 'disk'],
      [step.waitMemory, 'memory'],
    ] as const
  ).reduce((most, one) => (one[0] > most[0] ? one : most));
  return share >= 0.05 ? `${Math.round(100 * share)}% for ${name}` : '–';
}
