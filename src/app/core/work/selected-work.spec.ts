import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { createEnvironmentInjector, DestroyRef, EnvironmentInjector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { SelectedProject } from '$core/projects/selected-project';
import { SelectedWork, WORK_REFRESH_DEBOUNCE_MS } from './selected-work';

const settle = () => new Promise((resolve) => setTimeout(resolve));
const debounced = () =>
  new Promise((resolve) => setTimeout(resolve, WORK_REFRESH_DEBOUNCE_MS + 50));

const PROJECT_ID = 'p-1';
const WORK = `/projects/api/projects/${PROJECT_ID}/work`;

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
        {
          provide: SelectedProject,
          useValue: { slug: signal('qits'), project: signal({ id: PROJECT_ID, slug: 'qits' }) },
        },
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

  async function firstRead() {
    TestBed.tick();
    await settle();
    http.expectOne(WORK).flush({ entities: [] });
    await settle();
  }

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
    http.expectOne(WORK).flush({ entities: [] });
    // No second follower's read owed after it.
    await settle();
    TestBed.tick();
    await settle();
    http.expectNone(WORK);
  });

  it('reads the work again when an item of the project is created, by id or by slug', async () => {
    follower();
    await firstRead();
    events.next(event('EntityCreated', { projectId: 'qits', archetype: 'ISSUE' }));
    await debounced();
    TestBed.tick();
    await settle();
    http.expectOne(WORK).flush({ entities: [] });
    events.next(event('EntityCreated', { projectId: 'another', archetype: 'ISSUE' }));
    await debounced();
    TestBed.tick();
    await settle();
    http.expectNone(WORK);
  });

  it('stops reading again once every follower is gone', async () => {
    const one = follower();
    const two = follower();
    await firstRead();
    one.destroy();
    events.next(event('EntityCreated', { projectId: PROJECT_ID }));
    await debounced();
    TestBed.tick();
    await settle();
    http.expectOne(WORK).flush({ entities: [] });
    two.destroy();
    events.next(event('EntityCreated', { projectId: PROJECT_ID }));
    await debounced();
    TestBed.tick();
    await settle();
    http.expectNone(WORK);
  });
});
