import { runnerSlots, type RunnerSlots } from './runner-slots';
import type { ReleaseMemory, Target } from './targets';

describe('runnerSlots', () => {
  /** A connected target with these slots. */
  const target = (
    slotsTotal: number,
    used: Record<string, number>,
    reserved: Record<string, number>,
    connected = true,
    releaseMemory: ReleaseMemory | null = null,
  ): Target => ({ connected, slotsTotal, used, reserved, releaseMemory });

  /** The right column as `label used/reserved`, then `shared used/unreserved`. */
  const column = (line: RunnerSlots) => [
    ...line.types.map((row) => `${row.label} ${row.used}/${row.reserved}`),
    `shared ${line.shared.used}/${line.shared.unreserved}`,
  ];

  it('counts nothing for a target that is not connected, but still lists its active slot types', () => {
    const line = runnerSlots([target(6, { ci: 1 }, { ci: 2, workspace: 2, desk: 1 }, false)]);
    expect([line.runners, line.used, line.total]).toEqual([0, 0, 0]);
    expect(column(line)).toEqual(['workspaces 0/0', 'desk 0/0', 'shared 0/0']);
    expect(line.releaseMemory).toBeNull();
  });

  it('hides deprecated ci slots from types, in-use total and shared pool', () => {
    const line = runnerSlots([
      target(8, { ci: 3, workspace: 1 }, { ci: 4, workspace: 2, desk: 2 }),
      target(2, { ci: 1 }, {}),
    ]);
    expect(column(line)).toEqual(['workspaces 1/2', 'desk 0/2', 'shared 0/6']);
    expect([line.used, line.total]).toEqual([1, 10]);
  });

  it('does not cap use at the reservation, and counts the overflow in shared per target', () => {
    const line = runnerSlots([
      target(6, { workspace: 5 }, { workspace: 6 }),
      target(8, { workspace: 3 }, { workspace: 2 }),
    ]);
    // workspaces: 5 + 3 used of 6 + 2 reserved. Summed, nothing overflows; per target, the second's
    // third workspace slot is shared: 1 used of (6 − 6) + (8 − 2) = 6.
    expect(column(line)).toEqual(['workspaces 8/8', 'shared 1/6']);
    expect([line.used, line.total]).toEqual([8, 14]);
  });

  it('shows a type above its reservation as it is, and names a new type raw', () => {
    const line = runnerSlots([
      target(4, { workspace: 3, gpu: 1 }, { workspace: 1, gpu: 1 }),
      target(2, { workspace: 0 }, { workspace: 1 }, false),
    ]);
    expect(line.runners).toBe(1);
    expect(column(line)).toEqual(['workspaces 3/1', 'gpu 1/1', 'shared 2/2']);
  });

  it("floors a target's shared pool at 0 when it reserves more than it has", () => {
    const line = runnerSlots([
      target(2, { workspace: 1 }, { workspace: 3, desk: 1 }),
      target(4, { workspace: 0 }, { workspace: 1 }),
    ]);
    // First: 2 − 4 is floored to 0, not −2. Second: 4 − 1 = 3.
    expect(line.shared).toEqual({ used: 0, unreserved: 3 });
  });

  it('aggregates release memory across connected targets offering more than 0 MB', () => {
    const line = runnerSlots([
      target(6, {}, {}, true, { total: 8000, used: 4000, free: 4000 }),
      target(6, {}, {}, true, { total: 4000, used: 1000, free: 3000 }),
      target(4, {}, {}, true, { total: 0, used: 0, free: 0 }),
      target(4, {}, {}, true, null),
      // Disconnected target is ignored.
      target(6, {}, {}, false, { total: 8000, used: 2000, free: 6000 }),
    ]);
    expect(line.releaseMemory).toEqual({ total: 12000, used: 5000, free: 7000 });
  });

  it('returns null releaseMemory when no connected target offers any', () => {
    const line = runnerSlots([
      target(6, {}, {}, true, null),
      target(6, {}, {}, true, { total: 0, used: 0, free: 0 }),
      target(6, {}, {}, false, { total: 8000, used: 4000, free: 4000 }),
    ]);
    expect(line.releaseMemory).toBeNull();
  });
});
