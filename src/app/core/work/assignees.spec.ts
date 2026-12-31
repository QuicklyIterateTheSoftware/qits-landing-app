import {
  agentHolderName,
  asAssignee,
  assigneeOf,
  hasAssignee,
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
