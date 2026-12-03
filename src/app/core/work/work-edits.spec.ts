import { goldenMaster } from '../../../testing/golden-masters';
import type { ArchetypeEntry } from './archetypes.consumes';
import {
  blockParams,
  editPageParams,
  editPatch,
  editProblem,
  isReserved,
  legalParents,
  reserveParams,
  reshapeBody,
  reshapeTargets,
} from './work-edits';

/** qits-projects' recorded registry ("the archetype registry"). */
const registry: readonly ArchetypeEntry[] = goldenMaster(
  'the archetype registry',
  'listWorkArchetypes',
).archetypes;
const entry = (archetype: string) => registry.find((e) => e.archetype === archetype)!;

const before = {
  title: 'Export fails',
  description: 'It answers 500.',
  impetus: 'A customer said so.',
  ticketType: 'BUG',
  assignee: 'dana.weber',
};

describe('work edits (qits-3087)', () => {
  it('sends a block reason trimmed, and leaves a blank note out', () => {
    expect(blockParams('qits-1', true, ' In the way. ').body).toEqual({
      blocked: true,
      reason: 'In the way.',
    });
    expect(blockParams('qits-1', false, '  ').body).toEqual({ blocked: false });
  });

  it('reserves by adding the tag and keeping the others, and unreserves by taking it out', () => {
    expect(reserveParams('qits-1', ['CONDITION'], true).body).toEqual({
      tags: ['CONDITION', 'RESERVED_FOR_HUMAN'],
    });
    expect(reserveParams('qits-1', ['RESERVED_FOR_HUMAN', 'CONDITION'], false).body).toEqual({
      tags: ['CONDITION'],
    });
    expect(isReserved(['RESERVED_FOR_HUMAN'])).toBe(true);
    expect(isReserved(undefined)).toBe(false);
  });

  it('patches only what changed, clearing a blank field with null', () => {
    expect(editPatch('TICKET', before, before)).toEqual({});
    expect(
      editPatch('TICKET', before, { ...before, title: ' Export breaks ', assignee: ' ' }),
    ).toEqual({ title: 'Export breaks', assignee: null });
    expect(
      editPatch('TICKET', before, { ...before, description: '', ticketType: 'IMPROVEMENT' }),
    ).toEqual({ description: null, ticketType: 'IMPROVEMENT' });
  });

  it('never patches a ticket’s fields on a feature, nor an assignee on a task', () => {
    expect(editPatch('FEATURE', before, { ...before, impetus: 'Other.', assignee: '' })).toEqual(
      {},
    );
  });

  it('requires a title, and a ticket’s impetus', () => {
    expect(editProblem('TICKET', { ...before, title: ' ' })).toBe('A title is required.');
    expect(editProblem('TICKET', { ...before, impetus: '' })).toBe('A ticket needs its impetus.');
    expect(editProblem('EPIC', { ...before, impetus: '' })).toBeNull();
  });

  it('restates an item whole, as permitted, and lists what it loses', () => {
    const ticket = goldenMaster('a reported ticket', 'getWork');
    const kept = reshapeBody(ticket, entry('TICKET'), null);
    expect(kept.lost).toEqual([]);
    expect(kept.body).not.toHaveProperty('membership');
    const asTask = reshapeBody(ticket, entry('TASK'), 'epic-1');
    expect(asTask.body['archetype']).toBe('TASK');
    expect(asTask.body['membership']).toEqual({ parent: 'epic-1' });
    expect(asTask.lost).toEqual(expect.arrayContaining(['type', 'impetus']));
    // A task needs its repository, which a ticket does not hold.
    expect(asTask.missing).toEqual(['repository']);
    expect(asTask.body).not.toHaveProperty('ticketType');
  });

  it('gives a ticket a type when the item has none', () => {
    const epic = { archetype: 'EPIC', title: 'Faster builds', status: 'REPORTED' } as const;
    expect(reshapeBody(epic, entry('TICKET'), null).body['ticketType']).toBe('BUG');
  });

  it('offers every archetype but an issue', () => {
    expect(reshapeTargets(registry).map((e) => e.archetype)).not.toContain('ISSUE');
  });

  it('lets only an open, shallower item hold a reshaped item, never one under it', () => {
    const rows = [
      { id: 'e1', qualifiedId: 'qits-1', title: 'Epic', archetype: 'EPIC', status: 'REFINED' },
      { id: 'e2', qualifiedId: 'qits-2', title: 'Done', archetype: 'EPIC', status: 'DONE' },
      { id: 'f1', qualifiedId: 'qits-3', title: 'Feature', archetype: 'FEATURE', parent: 'e1' },
      { id: 'f2', qualifiedId: 'qits-4', title: 'Mine', archetype: 'FEATURE', parent: 'self' },
      { id: 'self', qualifiedId: 'qits-5', title: 'Self', archetype: 'EPIC' },
    ];
    expect(legalParents(rows, registry, entry('TASK'), 'self').map((p) => p.id)).toEqual([
      'e1',
      'f1',
    ]);
    expect(legalParents(rows, registry, entry('FEATURE'), 'self').map((p) => p.id)).toEqual(['e1']);
    expect(legalParents(rows, registry, entry('EPIC'), 'self')).toEqual([]);
  });

  it('rewrites a dossier page with only what changed, always with the version read', () => {
    const page = { title: 'Reproduction', body: 'Old.' };
    expect(editPageParams('qits-1', 'reproduction', page, { ...page, body: 'New.' }, 3)).toEqual({
      path: { qualifiedId: 'qits-1', page: 'reproduction' },
      body: { body: 'New.', version: 3 },
    });
    expect(
      editPageParams('qits-1', 'reproduction', page, { ...page, title: ' Steps ' }, 0).body,
    ).toEqual({ title: 'Steps', version: 0 });
  });
});
