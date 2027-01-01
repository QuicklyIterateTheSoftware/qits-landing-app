import { REFINER_AGENT } from '$core/named-agents/named-agents';
import {
  agentHolderName,
  asAssignee,
  assigneeOf,
  hasAssignee,
  hasInProgressAssignee,
  isRefinerAssignee,
  REFINER_ASSIGNEE,
  sameAssignee,
  statedAssignee,
  type Assignee,
} from './assignees';

const dana: Assignee = { type: 'USER', id: 'u-1', name: 'dana.weber' };

describe('assignees (qits-5034)', () => {
  it('reads who holds an item, with or without an id', () => {
    expect(assigneeOf({ assignee: 'dana.weber', assigneeType: 'USER', assigneeId: 'u-1' })).toEqual(
      dana,
    );
    expect(assigneeOf({ assignee: 'nora', assigneeType: null, assigneeId: null })).toEqual({
      name: 'nora',
    });
    expect(assigneeOf({ assignee: null, assigneeType: null })).toBeNull();
    expect(assigneeOf(undefined)).toBeNull();
  });

  it('tells whether anyone holds an item, by name or by type and id (qits-6079)', () => {
    expect(hasAssignee({ assignee: 'dana.weber' })).toBe(true);
    expect(hasAssignee({ assignee: null, assigneeType: 'AGENT', assigneeId: 'a-1' })).toBe(true);
    expect(hasAssignee({ assignee: '   ', assigneeType: null, assigneeId: null })).toBe(false);
    expect(hasAssignee({ assignee: null, assigneeType: 'USER', assigneeId: null })).toBe(false);
    expect(hasAssignee(null)).toBe(false);
    expect(hasAssignee(undefined)).toBe(false);
  });

  it('recognises the Refiner named agent and excludes it from in-progress assignees (qits-6152)', () => {
    expect(REFINER_ASSIGNEE).toBe('refiner');
    expect(REFINER_ASSIGNEE).toBe(REFINER_AGENT);

    const nameOnly = { assignee: 'refiner', assigneeType: null, assigneeId: null };
    const spaced = { assignee: '  Refiner  ', assigneeType: null, assigneeId: null };
    const agentRow = { assignee: 'REFINER', assigneeType: 'AGENT' as const, assigneeId: 'a-ref' };
    const userRow = { assignee: 'refiner', assigneeType: 'USER' as const, assigneeId: 'u-ref' };
    const otherAgent = { assignee: 'red-fox', assigneeType: 'AGENT' as const, assigneeId: 'a-1' };
    const idOnlyAgent = { assignee: null, assigneeType: 'AGENT' as const, assigneeId: 'a-2' };

    expect(isRefinerAssignee(nameOnly)).toBe(true);
    expect(isRefinerAssignee(spaced)).toBe(true);
    expect(isRefinerAssignee(agentRow)).toBe(true);
    expect(isRefinerAssignee({ assignee: 'refiner' })).toBe(true);
    expect(isRefinerAssignee(userRow)).toBe(false);
    expect(isRefinerAssignee(otherAgent)).toBe(false);
    expect(isRefinerAssignee(idOnlyAgent)).toBe(false);
    expect(isRefinerAssignee({ assignee: 'ui-builder' })).toBe(false);
    expect(isRefinerAssignee({ assignee: null })).toBe(false);
    expect(isRefinerAssignee(null)).toBe(false);
    expect(isRefinerAssignee(undefined)).toBe(false);

    // `assigneeOf` and `hasAssignee` still see `refiner` (visible on detail & filterable on Refinement).
    expect(assigneeOf(nameOnly)).toEqual({ name: 'refiner' });
    expect(assigneeOf(agentRow)).toEqual({ name: 'REFINER', type: 'AGENT', id: 'a-ref' });
    expect(hasAssignee(nameOnly)).toBe(true);
    expect(hasAssignee(agentRow)).toBe(true);

    // `hasInProgressAssignee` excludes `refiner`, while keeping users (even named refiner) and other agents.
    expect(hasInProgressAssignee(nameOnly)).toBe(false);
    expect(hasInProgressAssignee(spaced)).toBe(false);
    expect(hasInProgressAssignee(agentRow)).toBe(false);
    expect(hasInProgressAssignee(userRow)).toBe(true);
    expect(hasInProgressAssignee(otherAgent)).toBe(true);
    expect(hasInProgressAssignee(idOnlyAgent)).toBe(true);
    expect(hasInProgressAssignee({ assignee: 'dana.weber' })).toBe(true);
    expect(hasInProgressAssignee({ assignee: null })).toBe(false);
    expect(hasInProgressAssignee(null)).toBe(false);
    expect(hasInProgressAssignee(undefined)).toBe(false);
  });

  it('tells holders apart by id, two without one by name', () => {
    expect(sameAssignee(null, null)).toBe(true);
    expect(sameAssignee(dana, null)).toBe(false);
    expect(sameAssignee(dana, { ...dana, name: 'dana.w' })).toBe(true);
    expect(sameAssignee(dana, { ...dana, id: 'u-2' })).toBe(false);
    expect(sameAssignee(dana, { name: 'dana.weber' })).toBe(false);
    expect(sameAssignee({ name: 'nora' }, { name: 'nora' })).toBe(true);
  });

  it('states the type with the id, or the name', () => {
    expect(statedAssignee(dana)).toEqual({ assigneeType: 'USER', assigneeId: 'u-1' });
    expect(statedAssignee({ name: 'nora' })).toEqual({ assignee: 'nora' });
  });

  it('calls an agent by its name, a dispatched one by its item', () => {
    expect(agentHolderName({ name: 'scout', entityId: 'qits-12' })).toBe('scout');
    expect(agentHolderName({ name: null, entityId: 'qits-12' })).toBe('qits-12');
    expect(asAssignee('AGENT', { id: 'a-1', name: agentHolderName({}) })).toBeNull();
  });
});
