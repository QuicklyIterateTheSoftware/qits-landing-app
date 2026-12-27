import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { createEnvironmentInjector, DestroyRef, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { filter, Subject } from 'rxjs';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { AllOpenIssues } from './all-open-issues';
import { WORK_REFRESH_DEBOUNCE_MS } from './selected-work';

const settle = () => new Promise((resolve) => setTimeout(resolve));
const debounced = () =>
  new Promise((resolve) => setTimeout(resolve, WORK_REFRESH_DEBOUNCE_MS + 50));

/** The badge's one read: the OPEN issues of all projects (qits-5417), as the client spells it. */
const OPEN_ISSUES_READ = '/projects/api/work?archetype=ISSUE&status=OPEN';

const issue = (id: string, project = 'qits') => ({
  qualifiedId: `${project}-${id}`,
  projectSlug: project,
  archetype: 'ISSUE',
  status: 'OPEN',
});

/** `AllOpenIssues`: the desk badge's count, from the OPEN issues of all projects (qits-2976, qits-5417). */
describe('AllOpenIssues', () => {
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;
  let issues: AllOpenIssues;

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        {
          provide: DomainEvents,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name ?? ''))),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    issues = TestBed.inject(AllOpenIssues);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    http.verify();
  });

  /** A follower's lifetime: a scope of its own, destroyed to stop following. */
  function follower(): EnvironmentInjector {
    const scope = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    issues.follow(scope.get(DestroyRef));
    return scope;
  }

  async function read() {
    TestBed.tick();
    await settle();
  }

  const transitioned = (projectId: string, archetype = 'ISSUE'): DomainEvent => ({
    id: `e-${projectId}`,
    name: 'EntityTransitioned',
    payload: JSON.stringify({ entities: [{ projectId, archetype, entityId: 'x' }] }),
  });
  const created = (projectId: string, archetype = 'ISSUE'): DomainEvent => ({
    id: `c-${projectId}`,
    name: 'EntityCreated',
    payload: JSON.stringify({ projectId, archetype, entityId: 'x' }),
  });

  it('reads nothing until the shell follows it', async () => {
    await read();
    http.expectNone(OPEN_ISSUES_READ);
    expect(issues.issues().length).toBe(0);
  });

  it('counts the OPEN issues of all projects, with no project open', async () => {
    follower();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [issue('1'), issue('2', 'nodes')] });
    await settle();
    expect(issues.issues().length).toBe(2);
    http.expectNone(OPEN_ISSUES_READ);
  });

  it('reads them again after an issue of any project moved or was raised, not after other work', async () => {
    follower();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [issue('1')] });
    await settle();

    events.next(transitioned('qits', 'TICKET'));
    events.next(created('nodes', 'EPIC'));
    await debounced();
    await read();
    http.expectNone(OPEN_ISSUES_READ);

    events.next(transitioned('nodes'));
    await debounced();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [] });
    await settle();
    expect(issues.issues().length).toBe(0);

    events.next(created('nodes'));
    await debounced();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [issue('4', 'nodes')] });
    await settle();
    expect(issues.issues().length).toBe(1);
  });

  it('says when the service cut the list (qits-5417)', async () => {
    follower();
    await read();
    expect(issues.truncated()).toBe(false);
    http.expectOne(OPEN_ISSUES_READ).flush({ truncated: true, entities: [issue('1')] });
    await settle();
    expect(issues.truncated()).toBe(true);
    issues.reload();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [issue('1')] });
    await settle();
    expect(issues.truncated()).toBe(false);
  });

  it('says a failed read, the first or a later one, until one goes through', async () => {
    follower();
    await read();
    const refused = { status: 503, statusText: 'Unavailable' };
    http.expectOne(OPEN_ISSUES_READ).flush(null, refused);
    await settle();
    expect(issues.failed()).toBe(true);

    issues.reload();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [issue('1')] });
    await settle();
    expect(issues.failed()).toBe(false);

    issues.reload();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush(null, refused);
    await settle();
    expect(issues.failed()).toBe(true);
    expect(issues.issues()).toHaveLength(1);
  });

  it('in a hidden tab reads nothing on events, then once when shown again', async () => {
    follower();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [] });
    await settle();

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    events.next(transitioned('qits'));
    events.next(transitioned('qits'));
    await debounced();
    await read();
    http.expectNone(OPEN_ISSUES_READ);

    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [issue('3')] });
    await settle();
    expect(issues.issues().length).toBe(1);
  });

  it('stops following when its last follower goes', async () => {
    const first = follower();
    const second = follower();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [] });
    await settle();

    first.destroy();
    events.next(transitioned('qits'));
    await debounced();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [] });
    await settle();

    second.destroy();
    events.next(transitioned('qits'));
    await debounced();
    await read();
    http.expectNone(OPEN_ISSUES_READ);
  });
});
