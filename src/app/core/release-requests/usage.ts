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
  /** Written so far, over all the containers. */
  readonly disk: readonly AreaPoint[];
  readonly memory: readonly AreaPoint[];
  /** Whether the rest of the node is known. */
  readonly restOfDisk: boolean;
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
    // A container counts from its own start, so what the earlier ones wrote is added.
    let [written, nodeWritten] = [0, 0];
    for (const container of containers) {
      if (cpu.length) for (const line of [cpu, disk, memory]) line.push({ x: 0, values: null });
      container.points.forEach((point, i) => {
        const x = Date.parse(point.at);
        const use = beside(point.cores, point.nodeCores, true);
        const held = beside(point.memoryBytes, point.nodeMemoryBytes, restOfMemory);
        if (i === 0) {
          // A point is of the seconds before it, so the areas start with those.
          const start = x - 1000 * point.seconds;
          cpu.push({ x: start, values: use });
          disk.push({ x: start, values: beside(written, nodeWritten, restOfDisk) });
          memory.push({ x: start, values: held });
        }
        cpu.push({ x, values: use });
        const own = written + (point.writtenBytes ?? 0);
        disk.push({
          x,
          values: beside(own, nodeWritten + (point.nodeWrittenBytes ?? 0), restOfDisk),
        });
        memory.push({ x, values: held });
      });
      const last = container.points[container.points.length - 1];
      written += last.writtenBytes ?? 0;
      nodeWritten += last.nodeWrittenBytes ?? 0;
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

/** The last value of a series: the total of a running sum. */
export const total = (points: readonly AreaPoint[], series: number): number =>
  points.filter((point) => point.values).at(-1)?.values?.[series] ?? 0;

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
