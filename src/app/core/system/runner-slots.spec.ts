import { nodeSlots, runnerSlots, type NodeSlots } from './runner-slots';
import type { SlotCounts, Target } from './targets';

describe('runner slots', () => {
  /** A connected target with these slots. */
  const target = (
    slotsTotal: number,
    used: SlotCounts,
    reserved: SlotCounts,
    connected = true,
  ): Target => ({ connected, slotsTotal, used, reserved });

  /** A node's types as `label used/reserved`. */
  const column = (slots: NodeSlots) =>
    slots.types.map((row) => `${row.label} ${row.used}/${row.reserved}`);

  it('gives one node every slot type, its use over them and its total', () => {
    const slots = nodeSlots(target(8, { workspace: 1 }, { workspace: 2, desk: 2 }));
    expect(column(slots)).toEqual(['workspaces 1/2', 'desk 0/2']);
    expect([slots.used, slots.total]).toEqual([1, 8]);
  });

  it('counts a type without a count (null) as 0', () => {
    const slots = nodeSlots(target(4, { workspace: 1, desk: null }, { workspace: null }));
    expect(column(slots)).toEqual(['workspaces 1/0', 'desk 0/0']);
    expect(slots.used).toBe(1);
  });

  it('shows a type above its reservation as it is', () => {
    const slots = nodeSlots(target(4, { workspace: 3, desk: 1 }, { workspace: 1 }));
    expect(column(slots)).toEqual(['workspaces 3/1', 'desk 1/0']);
    expect(slots.used).toBe(4);
  });

  it('counts the slots of connected targets only', () => {
    const line = runnerSlots([
      target(6, { desk: 1 }, { workspace: 2, desk: 1 }, false),
      target(8, { workspace: 1 }, { workspace: 2, desk: 2 }),
      target(2, { desk: 1 }, {}),
    ]);
    expect(line).toEqual({ runners: 2, used: 2, total: 10 });
  });

  it('counts nothing while no target is connected', () => {
    expect(runnerSlots([target(6, { workspace: 1 }, {}, false)])).toEqual({
      runners: 0,
      used: 0,
      total: 0,
    });
  });
});
