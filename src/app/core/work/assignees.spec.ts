import {
  agentHolderName,
  asAssignee,
  assigneeOf,
  sameAssignee,
  statedAssignee,
  takesAssigneeId,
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

  it('knows a service from before the ids by the missing member', () => {
    expect(takesAssigneeId({ assignee: null, assigneeType: null })).toBe(true);
    expect(takesAssigneeId({ assignee: 'dana.weber' })).toBe(false);
    expect(takesAssigneeId(undefined)).toBe(false);
  });

  it('tells holders apart by id, by name before the ids', () => {
    expect(sameAssignee(null, null, true)).toBe(true);
    expect(sameAssignee(dana, null, true)).toBe(false);
    expect(sameAssignee(dana, { ...dana, name: 'dana.w' }, true)).toBe(true);
    expect(sameAssignee(dana, { ...dana, id: 'u-2' }, true)).toBe(false);
    expect(sameAssignee(dana, { name: 'dana.weber' }, true)).toBe(false);
    expect(sameAssignee(dana, { name: 'dana.weber' }, false)).toBe(true);
    expect(sameAssignee({ name: 'nora' }, { name: 'nora' }, true)).toBe(true);
  });

  it('states the type with the id, or the name', () => {
    expect(statedAssignee(dana, true)).toEqual({ assigneeType: 'USER', assigneeId: 'u-1' });
    expect(statedAssignee(dana, false)).toEqual({ assignee: 'dana.weber' });
    expect(statedAssignee({ name: 'nora' }, true)).toEqual({ assignee: 'nora' });
  });

  it('calls an agent by its name, a dispatched one by its item', () => {
    expect(agentHolderName({ name: 'scout', entityId: 'qits-12' })).toBe('scout');
    expect(agentHolderName({ name: null, entityId: 'qits-12' })).toBe('qits-12');
    expect(asAssignee('AGENT', { id: 'a-1', name: agentHolderName({}) })).toBeNull();
  });
});
