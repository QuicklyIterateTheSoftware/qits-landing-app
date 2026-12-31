import { DestroyRef, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import {
  assignedTo,
  AssigneeFilter,
  holderKey,
  holderKeys,
  holdersOf,
  NOBODY,
  optionsOf,
  UNASSIGNED,
} from './assignee-filter';
import { hasAssignee } from './assignees';
import { SelectedWork } from './selected-work';
import type { WorkEntry } from './work.consumes';
import { WorkGraph } from './work-tree';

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
  const kept = (...choices: string[]) =>
    assignedTo(work, new Set(choices)).map((e) => e.qualifiedId);

  it('takes features and tasks along with their epic', () => {
    expect(kept(holderKey(work[0]))).toEqual(['p-1', 'p-2', 'p-3']);
  });

  it('keeps for Unassigned what nobody holds, and no task of an epic that is not read', () => {
    expect(kept(UNASSIGNED)).toEqual(['p-5', 'p-6']);
    expect(kept()).toHaveLength(work.length);
  });

  it('keeps the work of every holder chosen', () => {
    expect(kept(holderKey(work[0]), UNASSIGNED)).toEqual(['p-1', 'p-2', 'p-3', 'p-5', 'p-6']);
  });

  it('takes a holder saved by name for the only one with an id of that name', () => {
    const old = entry('p-9', { assignee: 'dana' });
    const both = [...work, old];
    const dana1 = holderKey(work[0]);
    expect(assignedTo(both, new Set([dana1])).at(-1)).toBe(old);
    expect(holdersOf(both, new Set()).filter((h) => h.name === 'dana')).toHaveLength(1);
    // With two of that name it could be either, so it stays apart.
    const two = [...both, entry('p-10', { ...fox, assignee: 'dana', assigneeId: 'a-2' })];
    expect(holdersOf(two, new Set()).filter((h) => h.name === 'dana')).toHaveLength(3);
  });

  it('tells holders apart by type and id, and one from before the ids by its name', () => {
    expect(kept(holderKey(work[7]))).toEqual(['p-8']);
    expect(holderKey(entry('x', { ...dana, assigneeId: 'u-1' }))).toBe(holderKey(work[0]));
    expect(holderKey(entry('x', { ...fox, assignee: 'dana' }))).not.toBe(holderKey(work[0]));
  });

  it('takes the holders known by a token name only for one', () => {
    const tokens = [1, 2].map((i) => entry(`p-2${i}`, { assignee: `tok-workspace-agent-0${i}-x` }));
    const holders = holdersOf([...work, ...tokens], new Set());
    const unnamed = holders.filter((h) => h.name === 'Unnamed agents');
    expect(unnamed).toHaveLength(1);
    expect(assignedTo(tokens, new Set([unnamed[0].key]))).toHaveLength(2);
    // One with an id has a name of its own.
    expect(holderKey(entry('x', { ...fox, assignee: 'tok-workspace-agent-01-x' }))).toBe(
      holderKey(work[3]),
    );
  });

  it('knows a chosen holder by name where only its other work has the id', () => {
    const old = entry('p-9', { assignee: 'pat' });
    const pat = { key: 'AGENT a-7', name: 'pat', orphaned: false };
    expect(holderKeys([old], [pat])(holderKey(old))).toBe(pat.key);
  });

  it('lists each holder once by name, the gone ones last, without the issues', () => {
    const more = [...work, entry('p-9', fox), entry('p-10', { archetype: 'ISSUE', assignee: 'x' })];
    expect(holdersOf(more, new Set(['p-1'])).map((h) => [h.name, h.orphaned])).toEqual([
      ['fox', false],
      ['old-helper', false],
      ['dana', true],
    ]);
  });

  it('agrees with hasAssignee on every holder shape (qits-6079)', () => {
    const samples = [
      entry('a', dana),
      entry('b', { assignee: null, assigneeType: 'AGENT', assigneeId: 'a-1' }),
      entry('c', { assignee: 'old-helper' }),
      entry('d', { assignee: 'tok-workspace-agent-01-x' }),
      entry('e', { assignee: '   ' }),
      entry('f', { assignee: null, assigneeType: null, assigneeId: null }),
    ];
    for (const sample of samples) {
      expect(hasAssignee(sample), sample.qualifiedId ?? undefined).toBe(
        holderKey(sample) !== UNASSIGNED,
      );
    }
  });

  it('builds options with Unassigned first only when a non-issue entry is unassigned (qits-6079)', () => {
    expect(optionsOf([entry('a', dana), entry('b', fox)], new Set()).map((o) => o.name)).toEqual([
      'dana',
      'fox',
    ]);
    // An unassigned issue does not add Unassigned.
    expect(
      optionsOf([entry('a', dana), entry('i', { archetype: 'ISSUE' })], new Set()).map(
        (o) => o.name,
      ),
    ).toEqual(['dana']);
    expect(optionsOf([entry('a', dana), entry('u')], new Set()).map((o) => o.key)).toEqual([
      NOBODY.key,
      holderKey(entry('a', dana)),
    ]);
    expect(optionsOf([entry('u')], new Set())).toEqual([NOBODY]);
    expect(optionsOf([], new Set())).toEqual([]);
  });

  it('applies choices to graph only while active holds, preserving selection across inactive tabs (qits-6079)', () => {
    const entries = [
      entry('t-1', { status: 'IMPLEMENTING', ...dana }),
      entry('t-2', { status: 'IMPLEMENTING', ...fox }),
      entry('t-3', { status: 'REPORTED' }),
    ];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        {
          provide: SelectedWork,
          useValue: {
            entries: signal(entries),
            graph: signal(new WorkGraph(entries)),
            projects: signal(undefined),
          },
        },
      ],
    });
    const filter = TestBed.inject(AssigneeFilter);
    const destroy = TestBed.inject(DestroyRef);
    const active = signal(true);
    filter.follow(destroy, () => false, active);

    filter.toggle({ key: holderKey(entries[0]), name: 'dana', orphaned: false });
    expect(filter.graph().count('board')).toBe(1);
    expect(filter.graph().count('backlog')).toBe(0);

    // Moving to a single-option tab turns active off: graph returns unfiltered work, choices kept.
    active.set(false);
    expect(filter.choices().size).toBe(1);
    expect(filter.graph().count('board')).toBe(2);
    expect(filter.graph().count('backlog')).toBe(1);

    // Returning to a multi-option tab restores filtering without losing the selection.
    active.set(true);
    expect(filter.graph().count('board')).toBe(1);
    expect(filter.graph().count('backlog')).toBe(0);
  });
});
