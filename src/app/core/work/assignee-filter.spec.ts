import { assignedTo, EVERYONE, holderKey, holdersOf, UNASSIGNED } from './assignee-filter';
import type { WorkEntry } from './work.consumes';

const entry = (qualifiedId: string, more: Partial<WorkEntry> = {}) =>
  ({
    qualifiedId,
    title: qualifiedId,
    archetype: 'TICKET',
    status: 'REPORTED',
    ...more,
  }) as WorkEntry;
const dana = { assignee: 'dana', assigneeType: 'USER', assigneeId: 'U-1' } as const;
const fox = { assignee: 'fox', assigneeType: 'AGENT', assigneeId: 'a-1' } as const;

describe('the filter by holder', () => {
  const work = [
    entry('p-1', { archetype: 'EPIC', ...dana }),
    entry('p-2', { archetype: 'FEATURE', parentQualifiedId: 'p-1' }),
    entry('p-3', { archetype: 'TASK', parentQualifiedId: 'p-2' }),
    entry('p-4', fox),
    entry('p-5'),
    entry('p-6', { assignee: ' ' }),
    entry('p-7', { archetype: 'TASK', parentQualifiedId: 'closed' }),
    entry('p-8', { assignee: 'old-helper' }),
  ];
  const kept = (choice: string) => assignedTo(work, choice).map((e) => e.qualifiedId);

  it('takes features and tasks along with their epic', () => {
    expect(kept(holderKey(work[0]))).toEqual(['p-1', 'p-2', 'p-3']);
  });

  it('keeps for Unassigned what nobody holds, and no task of an epic that is not read', () => {
    expect(kept(UNASSIGNED)).toEqual(['p-5', 'p-6']);
    expect(kept(EVERYONE)).toHaveLength(work.length);
  });

  it('tells holders apart by type and id, and one from before the ids by its name', () => {
    expect(kept(holderKey(work[7]))).toEqual(['p-8']);
    expect(holderKey(entry('x', { ...dana, assigneeId: 'u-1' }))).toBe(holderKey(work[0]));
    expect(holderKey(entry('x', { ...fox, assignee: 'dana' }))).not.toBe(holderKey(work[0]));
  });

  it('lists each holder once by name, the gone ones last, without the issues', () => {
    const more = [...work, entry('p-9', fox), entry('p-10', { archetype: 'ISSUE', assignee: 'x' })];
    expect(holdersOf(more, new Set(['p-1'])).map((h) => [h.name, h.orphaned])).toEqual([
      ['fox', false],
      ['old-helper', false],
      ['dana', true],
    ]);
  });
});
