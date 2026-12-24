import { goldenMaster } from '../../../testing/golden-masters';
import type { ArchetypeEntry } from './archetypes.consumes';
import {
  blockParams,
  editPageParams,
  editParams,
  editPatch,
  editProblem,
  isReserved,
  legalParents,
  reserveParams,
  reshapeBody,
  reshapeParams,
  reshapeTargets,
} from './work-edits';
import type { ReshapeSource } from './work-edits.consumes';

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
  assignee: { name: 'dana.weber' },
  assigneeById: false,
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
      editPatch('TICKET', before, { ...before, title: ' Export breaks ', assignee: null }),
    ).toEqual({ title: 'Export breaks', assignee: null });
    expect(
      editPatch('TICKET', before, { ...before, description: '', ticketType: 'IMPROVEMENT' }),
    ).toEqual({ description: null, ticketType: 'IMPROVEMENT' });
  });

  it('never patches a ticket’s fields on a feature, nor an assignee on a task', () => {
    expect(editPatch('FEATURE', before, { ...before, impetus: 'Other.', assignee: null })).toEqual(
      {},
    );
  });

  it('sends a holder by type and id, or by name to a service from before the ids (qits-5034)', () => {
    const dana = { type: 'USER', id: 'u-1', name: 'dana.weber' } as const;
    const agent = { type: 'AGENT', id: 'a-1', name: 'qits-12' } as const;
    const now = { ...before, assignee: dana, assigneeById: true };
    expect(editPatch('TICKET', now, { ...now, assignee: agent })).toEqual({
      assigneeType: 'AGENT',
      assigneeId: 'a-1',
      expectedAssigneeId: 'u-1',
    });
    expect(editPatch('EPIC', now, { ...now, assignee: null })).toEqual({
      assignee: null,
      expectedAssigneeId: 'u-1',
    });
    // The same user under a new name is no change.
    expect(editPatch('TICKET', now, { ...now, assignee: { ...dana, name: 'dana.w' } })).toEqual({});
    // A name from before the ids, given its account.
    const named = { ...now, assignee: { name: 'dana.weber' } };
    expect(editPatch('TICKET', named, { ...named, assignee: dana })).toEqual({
      assigneeType: 'USER',
      assigneeId: 'u-1',
      expectedAssignee: 'dana.weber',
    });
    // Nobody held it when the form was opened.
    expect(editPatch('TICKET', { ...now, assignee: null }, { ...now, assignee: agent })).toEqual({
      assigneeType: 'AGENT',
      assigneeId: 'a-1',
      expectedAssigneeId: null,
    });
    // Other fields alone say nothing about the holder (qits-5133).
    expect(editPatch('TICKET', now, { ...now, title: 'Other' })).toEqual({ title: 'Other' });
    expect(editPatch('TICKET', before, { ...before, assignee: agent })).toEqual({
      assignee: 'qits-12',
    });
    expect(editPatch('TICKET', before, { ...before, assignee: dana })).toEqual({});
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

  it('names a task’s repository and an item’s successor in the write’s own words (qits-4931)', () => {
    const task = goldenMaster('a task in detail', 'getWork');
    const kept = reshapeBody(task, entry('TASK'), 'qits-1');
    expect(kept.body['repositoryId']).toBe(task.repositoryName);
    expect(kept.missing).toEqual([]);
    // A name qits-projects could not read stops the write, which would clear the repository.
    const unread = { ...task, repositoryName: null };
    expect(reshapeBody(unread, entry('TASK'), 'qits-1').missing).toEqual(['repository']);
    const epic = { archetype: 'EPIC', title: 'Faster builds', status: 'DROPPED' } as ReshapeSource;
    const body = reshapeBody(
      { ...epic, supersededByQualifiedId: 'qits-12' },
      entry('EPIC'),
      null,
    ).body;
    expect(body['supersededBy']).toBe('qits-12');
  });

  it('says that it overwrites only when a holder loses the item (qits-5133)', () => {
    const overwrites = { query: { overwriteAssignee: true } };
    const taken = editParams('qits-1', { assignee: null, expectedAssigneeId: 'u-1' });
    expect(taken).toMatchObject(overwrites);
    expect(editParams('qits-1', { assignee: null, expectedAssignee: 'dana' })).toMatchObject(
      overwrites,
    );
    const unheld = { assigneeType: 'USER', assigneeId: 'u-1', expectedAssigneeId: null };
    expect(editParams('qits-1', unheld)).not.toHaveProperty('query');
    expect(editParams('qits-1', { title: 'Other' })).not.toHaveProperty('query');

    const ticket = goldenMaster('a reported ticket', 'getWork');
    const held = { ...ticket, assignee: 'qits-12', assigneeType: 'AGENT', assigneeId: 'a-1' };
    const kept = reshapeBody(held, entry('TICKET'), null).body;
    expect(reshapeParams('qits-1', kept)).not.toHaveProperty('query');
    const cleared = reshapeBody(held, entry('TASK'), 'epic-1').body;
    expect(reshapeParams('qits-1', cleared)).toMatchObject(overwrites);
    const nobody = reshapeBody(ticket, entry('TASK'), 'epic-1').body;
    expect(reshapeParams('qits-1', nobody)).not.toHaveProperty('query');
  });

  it('restates the holder by its id too (qits-5034)', () => {
    const ticket = goldenMaster('a reported ticket', 'getWork');
    const held = { ...ticket, assignee: 'qits-12', assigneeType: 'AGENT', assigneeId: 'a-1' };
    expect(reshapeBody(held, entry('TICKET'), null).body).toMatchObject({
      assignee: 'qits-12',
      assigneeType: 'AGENT',
      assigneeId: 'a-1',
      expectedAssigneeId: 'a-1',
    });
    const named = { ...held, assigneeType: null, assigneeId: null };
    const body = reshapeBody(named, entry('TICKET'), null).body;
    expect(body['assignee']).toBe('qits-12');
    expect(body).not.toHaveProperty('assigneeType');
    expect(body['expectedAssignee']).toBe('qits-12');
    // A task has no assignee, so the reshape clears it: it says whose (qits-5133).
    const task = reshapeBody(held, entry('TASK'), 'epic-1').body;
    expect(task).not.toHaveProperty('assigneeId');
    expect(task['expectedAssigneeId']).toBe('a-1');
  });

  it('gives a ticket a type when the item has none', () => {
    const epic = { archetype: 'EPIC', title: 'Faster builds', status: 'REPORTED' } as ReshapeSource;
    expect(reshapeBody(epic, entry('TICKET'), null).body['ticketType']).toBe('BUG');
  });

  it('offers every archetype but an issue', () => {
    expect(reshapeTargets(registry).map((e) => e.archetype)).not.toContain('ISSUE');
  });

  it('lets only an open, shallower item hold a reshaped item, never one under it', () => {
    const rows = [
      { qualifiedId: 'qits-1', title: 'Epic', archetype: 'EPIC', status: 'REFINED' },
      { qualifiedId: 'qits-2', title: 'Done', archetype: 'EPIC', status: 'DONE' },
      {
        qualifiedId: 'qits-3',
        title: 'Feature',
        archetype: 'FEATURE',
        parentQualifiedId: 'qits-1',
      },
      {
        qualifiedId: 'qits-4',
        title: 'Mine',
        archetype: 'FEATURE',
        parentQualifiedId: 'qits-12',
      },
      { qualifiedId: 'qits-12', title: 'Self', archetype: 'EPIC' },
    ];
    // qits-1 is another item than qits-12, though its id starts the same.
    const under = (archetype: string) =>
      legalParents(rows, registry, entry(archetype), 'qits-12').map((p) => p.qualifiedId);
    expect(under('TASK')).toEqual(['qits-1', 'qits-3']);
    expect(under('FEATURE')).toEqual(['qits-1']);
    expect(under('EPIC')).toEqual([]);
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
