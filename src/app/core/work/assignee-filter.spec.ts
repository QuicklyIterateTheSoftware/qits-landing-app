import { DestroyRef, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { ActiveAgents } from '$core/workspaces/active-agents';
import { FakeLiveStreams } from '../../../testing/live-release';
import {
  assignedTo,
  AssigneeFilter,
  holderKey,
  holderKeys,
  holderLabel,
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

  it('sorts holders by visible label with Unassigned first and orphaned last (qits-6147)', () => {
    const entries = [
      entry('u-0'),
      entry('t-1', { assignee: 'dana.weber', assigneeType: 'USER', assigneeId: 'u-1' }),
      entry('t-2', { assignee: 'adhoc-zebra', assigneeType: 'AGENT', assigneeId: 'a-1' }),
      entry('t-3', { assignee: 'worker-42', assigneeType: 'AGENT', assigneeId: 'a-2' }),
      entry('t-4', { assignee: 'adhoc-alpha', assigneeType: 'AGENT', assigneeId: 'a-3' }),
      entry('t-5', { assignee: null, assigneeType: 'AGENT', assigneeId: 'a-4' }),
    ];
    const displayNames = new Map<string, string>([
      ['AGENT a-1', 'Ad hoc 2'],
      ['AGENT a-2', 'worker-42'],
      ['AGENT a-3', 'Ad hoc 1'],
      ['AGENT a-4', 'Ad hoc 3'],
    ]);
    const options = optionsOf(entries, new Set(['t-4']), undefined, (holder) =>
      displayNames.get(holder.key),
    );
    expect(options.map((h) => [holderLabel(h), h.name, h.displayName, h.orphaned])).toEqual([
      ['Unassigned', 'Unassigned', undefined, false],
      ['Ad hoc 2', 'adhoc-zebra', 'Ad hoc 2', false],
      ['Ad hoc 3', 'No name', 'Ad hoc 3', false],
      ['dana.weber', 'dana.weber', undefined, false],
      ['worker-42', 'worker-42', undefined, false],
      ['Ad hoc 1', 'adhoc-alpha', 'Ad hoc 1', true],
    ]);
  });

  it('resolves live agent display names from ActiveAgents with zero extra HTTP calls (qits-6147)', async () => {
    const settle = () => new Promise((resolve) => setTimeout(resolve));
    const entries = [
      entry('t-1', { assignee: 'adhoc-coral-ferret', assigneeType: 'AGENT', assigneeId: 'A-1' }),
      entry('t-2', { assignee: 'adhoc-coral-ferret' }), // legacy pre-id item coalescing with A-1
      entry('t-3', { assignee: 'adhoc-mint-owl' }), // legacy pre-id item only
      entry('t-4', { assignee: 'worker-42', assigneeType: 'AGENT', assigneeId: 'a-2' }),
      entry('t-5', { assignee: 'gone-agent', assigneeType: 'AGENT', assigneeId: 'a-gone' }),
      entry('t-6', { assignee: 'dana.weber', assigneeType: 'USER', assigneeId: 'u-1' }),
      entry('t-7', { assignee: null, assigneeType: 'AGENT', assigneeId: 'a-3' }),
      entry('t-8'),
    ];
    const workEntries = signal<readonly WorkEntry[]>(entries);
    const live = new FakeLiveStreams();
    live.exist = false;

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(workspacesClient),
        live.provider,
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
        {
          provide: SelectedWork,
          useValue: {
            entries: workEntries,
            graph: signal(new WorkGraph(entries)),
            projects: signal(undefined),
          },
        },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const filter = TestBed.inject(AssigneeFilter);

    // Before ActiveAgents is instantiated: falls back cleanly with zero HTTP calls.
    expect(
      filter.optionsAmong(entries).map((h) => [holderLabel(h), h.name, h.displayName]),
    ).toEqual([
      ['Unassigned', 'Unassigned', undefined],
      ['adhoc-coral-ferret', 'adhoc-coral-ferret', undefined],
      ['adhoc-mint-owl', 'adhoc-mint-owl', undefined],
      ['dana.weber', 'dana.weber', undefined],
      ['gone-agent', 'gone-agent', undefined],
      ['No name', 'No name', undefined],
      ['worker-42', 'worker-42', undefined],
    ]);
    // Select an agent that will later disappear from listed work so chosenHolders updates reactively.
    filter.toggle({ key: 'AGENT a-off', name: 'adhoc-off-tab', orphaned: false });
    await settle();
    http.verify();

    // Instantiate ActiveAgents (as ShellLayout does) and flush its single ACTIVE_AGENTS read.
    TestBed.inject(ActiveAgents);
    TestBed.tick();
    await settle();
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
      agents: [
        {
          agentId: 'A-1',
          name: 'adhoc-coral-ferret',
          displayName: 'Ad hoc 2',
          entityId: null,
        },
        {
          agentId: 'a-mint',
          name: 'adhoc-mint-owl',
          displayName: 'Ad hoc 1',
          entityId: null,
        },
        {
          agentId: 'a-2',
          name: 'worker-42',
          displayName: null,
          entityId: 'qits-6147',
        },
        {
          agentId: 'a-3',
          name: null,
          displayName: 'Ad hoc 3',
          entityId: null,
        },
        {
          agentId: 'A-OFF',
          name: 'adhoc-off-tab',
          displayName: 'Ad hoc 9',
          entityId: null,
        },
      ],
    });
    await settle();
    TestBed.tick();

    const options = filter.optionsAmong(entries);
    expect(options.map((h) => [holderLabel(h), h.key, h.name, h.displayName])).toEqual([
      ['Unassigned', UNASSIGNED, 'Unassigned', undefined],
      ['Ad hoc 1', 'NAME adhoc-mint-owl', 'adhoc-mint-owl', 'Ad hoc 1'],
      ['Ad hoc 2', 'AGENT a-1', 'adhoc-coral-ferret', 'Ad hoc 2'],
      ['Ad hoc 3', 'AGENT a-3', 'No name', 'Ad hoc 3'],
      ['dana.weber', 'USER u-1', 'dana.weber', undefined],
      ['gone-agent', 'AGENT a-gone', 'gone-agent', undefined],
      ['worker-42', 'AGENT a-2', 'worker-42', undefined],
    ]);

    // Pre-id item t-2 coalesced into AGENT a-1 via raw name, so selecting Ad hoc 2 keeps both t-1 and t-2.
    filter.clear();
    filter.toggle(options.find((h) => h.key === 'AGENT a-1')!);
    expect(
      filter
        .graph()
        .preDev()
        .map((n) => n.entry.qualifiedId),
    ).toEqual(['t-1', 't-2']);

    // Chosen holder not in listed also picks up live displayName reactively.
    filter.clear();
    filter.toggle({ key: 'AGENT a-off', name: 'adhoc-off-tab', orphaned: false });
    expect(filter.chosenHolders()).toEqual([
      { key: 'AGENT a-off', name: 'adhoc-off-tab', displayName: 'Ad hoc 9', orphaned: false },
    ]);

    // Users, UNNAMED, and UNASSIGNED never resolve a displayName.
    expect(filter.displayNameOf({ key: 'USER u-1', name: 'dana.weber' })).toBeUndefined();
    expect(filter.displayNameOf({ key: UNASSIGNED, name: 'Unassigned' })).toBeUndefined();
    expect(filter.displayNameOf({ key: 'UNNAMED', name: 'Unnamed agents' })).toBeUndefined();

    // Zero extra per-agent HTTP requests.
    await settle();
    http.verify();
  });
});
