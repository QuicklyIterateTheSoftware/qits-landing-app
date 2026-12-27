import { releaseGoldenMasters as masters } from '../../../testing/golden-masters';
import type { ReleaseUsageAnswer, UsageStep } from './usage.consumes';
import { average, coresText, peak, shownSteps, usageByNode, waitText } from './usage';

const recorded = () =>
  masters.body<ReleaseUsageAnswer>(
    'a failed release request with its measured use',
    'getReleaseRequestUsage',
  );
const T0 = Date.parse('2026-01-01T12:00:00Z');
const iso = (seconds: number) => new Date(T0 + 1000 * seconds).toISOString();

/** The recorded container from `start` on: a recording's instants are all the same. */
function container(start: number, changes: object = {}) {
  const [recordedOne] = recorded().containers;
  const points = recordedOne.points.map((point, i) => ({
    ...point,
    at: iso(start + 30 * (i + 1)),
  }));
  return { ...recordedOne, points, ...changes };
}
const usage = (...containers: ReturnType<typeof container>[]) =>
  usageByNode({ ...recorded(), containers });

describe('release usage', () => {
  it('sets the request against the rest of its node', () => {
    const [node] = usage(container(0));
    expect(node).toMatchObject({ name: 'lab', cores: 12, others: ['csa-rr-0'] });
    expect(node.cpu).toEqual([0, 30, 60].map((s) => ({ x: T0 + 1000 * s, values: [1, 11] })));
    expect(node.disk.map((point) => point.values)).toEqual([0, 1, 2].map(() => [1e6, 2e6]));
    expect(node.writtenBytes).toBe(60e6);
    expect(average(node.cpu, 1)).toBe(11);
    expect(peak(node.memory, 0)).toBe(1.06e9);
  });

  it('adds a node’s containers up, with a gap between them', () => {
    const nodes = usage(container(0), container(300), container(600, { targetName: 'other' }));
    expect(nodes.map((node) => node.name)).toEqual(['lab', 'other']);
    expect(nodes[0].disk.map((point) => point.values?.[0] ?? null)).toEqual([
      1e6,
      1e6,
      1e6,
      null,
      1e6,
      1e6,
      1e6,
    ]);
    expect(nodes.map((node) => node.writtenBytes)).toEqual([120e6, 60e6]);
    expect(average(nodes[0].cpu, 0)).toBe(1);
  });

  it('shows where the writes were, never below zero', () => {
    const one = { ...container(0).points[0], seconds: 10 };
    const points = [50e6, 40e6, 250e6].map((writtenBytes, i) => ({
      ...one,
      at: iso(10 * (i + 1)),
      writtenBytes,
      nodeWrittenBytes: 300e6 * (i + 1),
    }));
    const [node] = usage(container(0, { points }));
    expect(node.disk.map((point) => point.values)).toEqual([
      [5e6, 25e6],
      [5e6, 25e6],
      [0, 30e6],
      [20e6, 10e6],
    ]);
    expect(node.writtenBytes).toBe(250e6);
  });

  it('shows the request alone where the node cannot tell', () => {
    const { points } = container(0);
    const [node] = usage(
      container(0, {
        points: points.map((p) => ({ ...p, nodeWrittenBytes: null, nodeMemoryBytes: null })),
      }),
    );
    expect([node.restOfDisk, node.restOfMemory]).toEqual([false, false]);
    expect(node.disk.at(-1)?.values).toEqual([1e6]);
    expect(node.memory.at(-1)?.values).toEqual([1.06e9]);
    expect(node.cpu.at(-1)?.values).toEqual([1, 11]);
  });

  it('lists the steps that took long, failed or fell short', () => {
    const [step] = recorded().steps;
    const of = (changes: Partial<UsageStep>): UsageStep =>
      ({ ...step, state: 'SUCCEEDED', shortage: null, seconds: 2, ...changes }) as UsageStep;
    const long = of({ seconds: 5 });
    const failed = of({ state: 'FAILED' });
    expect(shownSteps([of({}), long, failed])).toEqual([long, failed]);
  });

  it('writes cores and waits', () => {
    expect([0.44, 1, 9.96, 23.6].map(coresText)).toEqual([
      '0.4 cores',
      '1 core',
      '10 cores',
      '24 cores',
    ]);
    expect(waitText({ waitCpu: 0.1, waitDisk: 0.41, waitMemory: 0 })).toBe('41% for disk');
    expect(waitText({ waitCpu: 0.01, waitDisk: 0, waitMemory: 0 })).toBe('–');
  });
});
