import { nodeSlots, runnerSlots, slotTypes, type NodeSlots } from './runner-slots';
import type { Target } from './targets';

describe('runner slots', () => {
  /** A connected target with these slots. */
  const target = (
    slotsTotal: number,
    used: Record<string, number>,
    reserved: Record<string, number>,
    connected = true,
  ): Target => ({ connected, slotsTotal, used, reserved });

  /** A node's types as `label used/reserved`. */
  const column = (slots: NodeSlots) =>
    slots.types.map((row) => `${row.label} ${row.used}/${row.reserved}`);

  it('lists the active slot types of every target, known ones first, ci left out', () => {
    expect(
      slotTypes([
        target(6, { ci: 1, gpu: 0 }, { ci: 2, workspace: 2 }),
        target(2, { agent: 1 }, { desk: 1 }, false),
      ]),
    ).toEqual(['workspace', 'desk', 'agent', 'gpu']);
  });

  it('gives one node its types, its use over them and its total', () => {
    const lab = target(8, { ci: 3, workspace: 1 }, { ci: 4, workspace: 2, desk: 2 });
    const slots = nodeSlots(lab, slotTypes([lab, target(2, { agent: 0 }, {})]));
    expect(column(slots)).toEqual(['workspaces 1/2', 'desk 0/2', 'agents 0/0']);
    expect([slots.used, slots.total]).toEqual([1, 8]);
  });

  it('shows a type above its reservation as it is, and names a new type raw', () => {
    const lab = target(4, { workspace: 3, gpu: 1 }, { workspace: 1, gpu: 1 });
    const slots = nodeSlots(lab, slotTypes([lab]));
    expect(column(slots)).toEqual(['workspaces 3/1', 'gpu 1/1']);
    expect(slots.used).toBe(4);
  });

  it('counts the slots of connected targets only', () => {
    const line = runnerSlots([
      target(6, { ci: 1 }, { ci: 2, workspace: 2, desk: 1 }, false),
      target(8, { ci: 3, workspace: 1 }, { ci: 4, workspace: 2, desk: 2 }),
      target(2, { ci: 1, agent: 1 }, {}),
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
