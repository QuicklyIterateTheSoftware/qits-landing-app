import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { createEnvironmentInjector, DestroyRef, EnvironmentInjector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { filter, Subject } from 'rxjs';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { SelectedProject } from '$core/projects/selected-project';
import { ProjectOpenIssues } from './project-open-issues';
import { WORK_REFRESH_DEBOUNCE_MS } from './selected-work';
import { expectNoProjectWorkRead } from '../../../testing/project-work';

const settle = () => new Promise((resolve) => setTimeout(resolve));
const debounced = () =>
  new Promise((resolve) => setTimeout(resolve, WORK_REFRESH_DEBOUNCE_MS + 50));

const PROJECT_ID = 'p-1';
/** The badge's one read: the OPEN issues only (qits-5108), as the client spells it. */
const OPEN_ISSUES_READ = `/projects/api/projects/${PROJECT_ID}/work?archetype=ISSUE&status=OPEN`;

const issue = (id: string, status = 'OPEN') => ({
  id,
  qualifiedId: `qits-${id}`,
  archetype: 'ISSUE',
  status,
});

/** `ProjectOpenIssues`: the desk badge's count, from the OPEN issues alone (qits-2976, qits-5108). */
describe('ProjectOpenIssues', () => {
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;
  let issues: ProjectOpenIssues;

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
      ],
    });
    http = TestBed.inject(HttpTestingController);
    issues = TestBed.inject(ProjectOpenIssues);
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

  const transitioned = (projectId: string): DomainEvent => ({
    id: `e-${projectId}`,
    name: 'EntityTransitioned',
    payload: JSON.stringify({ entities: [{ projectId, entityId: 'x' }] }),
  });

  it('reads nothing until the shell follows it', async () => {
    await read();
    expectNoProjectWorkRead(http, PROJECT_ID);
    expect(issues.count()).toBe(0);
  });

  it('asks only for the OPEN issues, never the whole work list, and counts them', async () => {
    follower();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [issue('1'), issue('2')] });
    await settle();
    expect(issues.count()).toBe(2);
    expectNoProjectWorkRead(http, PROJECT_ID);
  });

  it('reads them again after a transition in the open project, not in another', async () => {
    follower();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [issue('1')] });
    await settle();

    events.next(transitioned('another-project'));
    await debounced();
    await read();
    expectNoProjectWorkRead(http, PROJECT_ID);

    events.next(transitioned(PROJECT_ID));
    await debounced();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [] });
    await settle();
    expect(issues.count()).toBe(0);
  });

  it('in a hidden tab reads nothing on events, then once when shown again', async () => {
    follower();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [] });
    await settle();

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    events.next(transitioned(PROJECT_ID));
    events.next(transitioned(PROJECT_ID));
    await debounced();
    await read();
    expectNoProjectWorkRead(http, PROJECT_ID);

    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [issue('3')] });
    await settle();
    expect(issues.count()).toBe(1);
  });

  it('stops following when its last follower goes', async () => {
    const first = follower();
    const second = follower();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [] });
    await settle();

    first.destroy();
    events.next(transitioned(PROJECT_ID));
    await debounced();
    await read();
    http.expectOne(OPEN_ISSUES_READ).flush({ entities: [] });
    await settle();

    second.destroy();
    events.next(transitioned(PROJECT_ID));
    await debounced();
    await read();
    expectNoProjectWorkRead(http, PROJECT_ID);
  });
});
