import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { createEnvironmentInjector, DestroyRef, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { SelectedWork, WORK_REFRESH_DEBOUNCE_MS } from './selected-work';
import type { WorkEntry } from './work.consumes';
import { testProjectScope } from '../../../testing/project-scope';
import { flushProjectWork, readsProjectWork } from '../../../testing/project-work';

const settle = () => new Promise((resolve) => setTimeout(resolve));
const debounced = () =>
  new Promise((resolve) => setTimeout(resolve, WORK_REFRESH_DEBOUNCE_MS + 50));

const PROJECT_ID = 'qits';
const WORK = '/projects/api/work';
/** What every read asks for besides (qits-5892): the tree's order, and the page's one project. */
const SCOPE = `order=tree&project=${PROJECT_ID}`;
/** The read of the whole list, closed items included. */
const WHOLE = `${WORK}?${SCOPE}`;
/** The open reads, one per `OPEN_WORK_QUERIES` entry (qits-5108), as the client spells them. */
const OPEN_READS = [
  `${WORK}?active=true&${SCOPE}`,
  `${WORK}?status=VERIFIED&${SCOPE}`,
  `${WORK}?archetype=FEATURE&status=DONE&${SCOPE}`,
  `${WORK}?archetype=TASK&status=DONE&${SCOPE}`,
];

/** A work entry with the fields the reads filter by. */
const item = (id: string, status: string, more: Partial<WorkEntry> = {}) =>
  ({
    qualifiedId: `qits-${id}`,
    archetype: 'TICKET',
    status,
    ...more,
  }) as WorkEntry;

/**
 * `SelectedWork.followTransitions` (qits-1270, qits-2976): the open project's work is read again
 * after `EntityTransitioned` or `EntityCreated` naming the project, once per burst however many
 * follow, and no more once every follower is gone.
 */
describe('SelectedWork', () => {
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;
  let work: SelectedWork;

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        testProjectScope([PROJECT_ID]),
        {
          provide: DomainEvents,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name ?? ''))),
          },
        },
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    work = TestBed.inject(SelectedWork);
  });

  afterEach(() => http.verify());

  /** A follower's lifetime: a scope of its own, destroyed to stop following. */
  function follower(): EnvironmentInjector {
    const scope = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    work.followTransitions(scope.get(DestroyRef));
    return scope;
  }

  /** Answers every open read of the work with `entities`, each read with the part its query keeps. */
  async function answer(entities: readonly WorkEntry[] = []) {
    TestBed.tick();
    await settle();
    flushProjectWork(http, PROJECT_ID, { entities });
    await settle();
  }

  async function firstRead() {
    await answer();
  }

  /** No read of the work is open. */
  const noRead = () => expect(http.match(readsProjectWork(PROJECT_ID))).toEqual([]);

  const event = (name: string, payload: object): DomainEvent =>
    ({ id: `${name}-1`, name, payload: JSON.stringify(payload) }) as DomainEvent;

  it('reads the work again once per burst, however many follow', async () => {
    follower();
    follower();
    await firstRead();
    events.next(event('EntityTransitioned', { entities: [{ projectId: PROJECT_ID }] }));
    await debounced();
    TestBed.tick();
    await settle();
    expect(flushProjectWork(http, PROJECT_ID, { entities: [] })).toBe(OPEN_READS.length);
    // No second follower's read owed after it.
    await settle();
    TestBed.tick();
    await settle();
    noRead();
  });

  it('reads the work again when an item of the project is created, by id or by slug', async () => {
    follower();
    await firstRead();
    events.next(event('EntityCreated', { projectId: 'qits', archetype: 'ISSUE' }));
    await debounced();
    await answer();
    events.next(event('EntityCreated', { projectId: 'another', archetype: 'ISSUE' }));
    await debounced();
    TestBed.tick();
    await settle();
    noRead();
  });

  it('reads the work again when an item of another project moves that it needs (qits-5428)', async () => {
    follower();
    const needs = [{ kind: 'ITEM', qualifiedId: 'nodes-32', status: 'DONE' }];
    await answer([item('1', 'REPORTED', { needs } as Partial<WorkEntry>)]);
    const moved = (qualifiedId: string) =>
      events.next(event('EntityTransitioned', { entities: [{ projectId: 'nodes', qualifiedId }] }));
    moved('nodes-33');
    await debounced();
    TestBed.tick();
    await settle();
    noRead();
    moved('nodes-32');
    await debounced();
    TestBed.tick();
    await settle();
    expect(flushProjectWork(http, PROJECT_ID, { entities: [] })).toBe(OPEN_READS.length);
  });

  it('stops reading again once every follower is gone', async () => {
    const one = follower();
    const two = follower();
    await firstRead();
    one.destroy();
    events.next(event('EntityCreated', { projectId: PROJECT_ID }));
    await debounced();
    await answer();
    two.destroy();
    events.next(event('EntityCreated', { projectId: PROJECT_ID }));
    await debounced();
    TestBed.tick();
    await settle();
    noRead();
  });

  describe('what it reads (qits-5108)', () => {
    const work = [
      item('1', 'REPORTED'),
      item('2', 'IMPLEMENTING'),
      item('3', 'VERIFIED'),
      item('4', 'DONE'),
      item('5', 'DROPPED'),
      item('6', 'DONE', { archetype: 'EPIC' }),
      item('7', 'DONE', { archetype: 'FEATURE', parentQualifiedId: 'qits-6' }),
      item('8', 'DONE', { archetype: 'TASK', parentQualifiedId: 'qits-7' }),
      item('9', 'OPEN', { archetype: 'ISSUE' }),
    ];
    const ids = () => selected.loaded().map((entry) => entry.qualifiedId);
    let selected: SelectedWork;
    beforeEach(() => (selected = TestBed.inject(SelectedWork)));

    it('reads the open work, VERIFIED, and the DONE features and tasks: never the whole list', async () => {
      selected.want();
      TestBed.tick();
      await settle();
      const reads = http.match(readsProjectWork(PROJECT_ID)).map((r) => r.request.urlWithParams);
      expect(reads.sort()).toEqual([...OPEN_READS].sort());
    });

    it('is loading until every read answered, then holds what they answered, each item once', async () => {
      selected.want();
      TestBed.tick();
      await settle();
      http.expectOne(OPEN_READS[0]).flush({ entities: [item('1', 'REPORTED')] });
      await settle();
      expect(selected.state()).toBe('loading');
      expect(selected.loaded()).toEqual([]);
      // A move between the reads may answer an item twice: it is held once, as the first read has it.
      http
        .expectOne(OPEN_READS[1])
        .flush({ entities: [item('1', 'VERIFIED'), item('3', 'VERIFIED')] });
      http.expectOne(OPEN_READS[2]).flush({ entities: [] });
      http.expectOne(OPEN_READS[3]).flush({ entities: [] });
      await settle();
      expect(selected.state()).toBe('loaded');
      expect(selected.loaded()).toEqual([item('1', 'REPORTED'), item('3', 'VERIFIED')]);
      expect(selected.holdsClosed()).toBe(false);
    });

    it('fails when one of the reads failed', async () => {
      selected.want();
      TestBed.tick();
      await settle();
      http.expectOne(OPEN_READS[0]).flush(null, { status: 500, statusText: 'Server Error' });
      for (const url of OPEN_READS.slice(1)) http.expectOne(url).flush({ entities: [] });
      await settle();
      expect(selected.state()).toBe('error');
    });

    it('reads the whole list as well while a page wants the closed items, and no more after', async () => {
      selected.want();
      await answer(work);
      expect(ids()).toEqual(['qits-1', 'qits-2', 'qits-9', 'qits-3', 'qits-7', 'qits-8']);
      const page = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
      selected.wantClosed(page.get(DestroyRef));
      TestBed.tick();
      await settle();
      expect(selected.state()).toBe('loading');
      http.expectOne(WHOLE).flush({ entities: work });
      await settle();
      expect(selected.state()).toBe('loaded');
      expect(selected.holdsClosed()).toBe(true);
      expect(ids()).toEqual(work.map((entry) => entry.qualifiedId));

      // Read again, each read the work is made of now: the open ones and the whole list.
      selected.reload();
      TestBed.tick();
      await settle();
      expect(flushProjectWork(http, PROJECT_ID, { entities: work })).toBe(OPEN_READS.length + 1);
      await settle();

      page.destroy();
      TestBed.tick();
      await settle();
      expect(selected.holdsClosed()).toBe(false);
      expect(ids()).not.toContain('qits-6');
      selected.reload();
      TestBed.tick();
      await settle();
      expect(flushProjectWork(http, PROJECT_ID, { entities: work })).toBe(OPEN_READS.length);
    });

    it('wants the closed items for an item the open reads do not hold, once', async () => {
      const page = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
      selected.want();
      selected.wantClosedWhenMissing(
        () => selected.entryOf('qits-6') !== undefined,
        page.get(DestroyRef),
      );
      await answer(work);
      TestBed.tick();
      await settle();
      expect(selected.closedWanted()).toBe(true);
      http.expectOne(WHOLE).flush({ entities: work });
      await settle();
      expect(selected.entryOf('qits-6')?.status).toBe('DONE');
      page.destroy();
      expect(selected.closedWanted()).toBe(false);
    });

    it('wants nothing more for an item the open reads hold', async () => {
      const page = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
      selected.want();
      selected.wantClosedWhenMissing(
        () => selected.entryOf('qits-2') !== undefined,
        page.get(DestroyRef),
      );
      await answer(work);
      TestBed.tick();
      await settle();
      expect(selected.closedWanted()).toBe(false);
      http.expectNone(WHOLE);
      page.destroy();
    });

    it('writes a move into the read that holds the item', async () => {
      selected.want();
      await answer(work);
      selected.put('qits-2', 'VERIFIED');
      expect(selected.entryOf('qits-2')?.status).toBe('VERIFIED');
      expect(selected.loaded().filter((entry) => entry.qualifiedId === 'qits-2')).toHaveLength(1);
    });
  });

  describe('in a hidden tab (qits-5108)', () => {
    let visibility: DocumentVisibilityState;
    beforeEach(() => {
      visibility = 'visible';
      vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    });
    afterEach(() => vi.restoreAllMocks());

    const show = () => {
      visibility = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
    };

    it('reads nothing again while hidden, and once when shown again', async () => {
      follower();
      await firstRead();
      visibility = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
      events.next(event('EntityTransitioned', { entities: [{ projectId: PROJECT_ID }] }));
      await debounced();
      events.next(event('EntityCreated', { projectId: PROJECT_ID }));
      await debounced();
      TestBed.tick();
      await settle();
      noRead();
      show();
      TestBed.tick();
      await settle();
      expect(flushProjectWork(http, PROJECT_ID, { entities: [] })).toBe(OPEN_READS.length);
      await settle();
      TestBed.tick();
      await settle();
      noRead();
    });

    it('reads nothing when shown again after hearing nothing that concerns it', async () => {
      follower();
      await firstRead();
      visibility = 'hidden';
      events.next(event('EntityTransitioned', { entities: [{ projectId: 'another' }] }));
      await debounced();
      show();
      TestBed.tick();
      await settle();
      noRead();
    });
  });
});
