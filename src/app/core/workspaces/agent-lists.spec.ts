import { notRemoved, projectOfAgent } from './agent-lists';

describe('notRemoved and projectOfAgent', () => {
  it('leaves out the removed agents, keeping the order', () => {
    const agents = [{ state: 'ACTIVE' }, { state: 'REMOVED' }, { state: 'OBSOLETE' }, {}];
    expect(notRemoved(agents)).toEqual([{ state: 'ACTIVE' }, { state: 'OBSOLETE' }, {}]);
    expect(notRemoved(undefined)).toEqual([]);
  });

  it('says an agent’s project: its own, else its repository’s, else its item’s', () => {
    const dispatched = {
      projectSlug: null,
      repositoryProjectSlug: 'billing',
      entityId: 'billing-3',
    };
    expect(projectOfAgent({ ...dispatched, projectSlug: 'qits' })).toBe('qits');
    expect(projectOfAgent(dispatched)).toBe('billing');
    expect(projectOfAgent({ entityId: 'two-words-12' })).toBe('two-words');
    expect(projectOfAgent({ entityId: null })).toBeUndefined();
  });
});
