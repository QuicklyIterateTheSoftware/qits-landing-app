import { testProjectScope } from '../../../testing/project-scope';
import { PLATFORM_ID, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { Subject } from 'rxjs';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import { FakeLiveStreams } from '../../../testing/live-release';
import { listedRequest } from '../../../testing/release-request';
import { LIVE_GRACE_MS } from '$core/events/live-stream';
import { REFRESH_DEBOUNCE_MS } from '$core/events/refresh-on';
import type { LoadState } from '$ui/components/spinner/spinner';
import { ProjectScope, type ProjectSet } from './project-scope';
import { ProjectReleaseRequests } from './project-release-requests';
import type { ReleaseRequestEntry } from './projects.consumes';

/** Runs the effects a read starts on, then the generated client's few awaits. */
const settle = async () => {
  for (let round = 0; round < 3; round++) {
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
  }
};

const LIST = '/release/api/release-requests?project=qits';
const PLACES = '/release/api/release-requests/places?project=qits';

describe('ProjectReleaseRequests and the live stream (qits-5566)', () => {
  let http: HttpTestingController;
  let streams: FakeLiveStreams;
  let events: Subject<QitsDomainEvent>;
  let shared: ProjectReleaseRequests;

  beforeEach(() => {
    streams = new FakeLiveStreams();
    events = new Subject();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        streams.provider,
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => events } },
        testProjectScope(['qits']),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    shared = TestBed.inject(ProjectReleaseRequests);
  });
  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  const queue = (group: string, position: number | null = null) =>
    ({ group, position, reason: null, predictedStartAt: null, predictedFinishAt: null }) as const;
  /** A recorded row, under another id and at another place. */
  const row = (qualifiedId: string, group: string, position: number | null = null) =>
    ({ ...listedRequest(), qualifiedId, queue: queue(group, position) }) as ReleaseRequestEntry;
  const shown = () =>
    shared
      .requests()
      .map(({ qualifiedId, queue: at }) =>
        [qualifiedId, at?.group, at?.position].filter(Boolean).join(' '),
      );
  const list = async (...requests: ReleaseRequestEntry[]) => {
    http.expectOne(LIST).flush({ requests });
    await settle();
  };
  const places = (ids: string) => http.expectOne(`${PLACES}&requests=${encodeURIComponent(ids)}`);
  const place = (qualifiedId: string, group: string, position: number | null = null) => ({
    qualifiedId,
    queue: queue(group, position),
    placement: { step: 'npm test' },
  });

  /** Live, with two requests next and one waiting. */
  async function live() {
    await settle();
    // The list waits for the stream: what changes from then on is told.
    http.expectNone(LIST);
    const [source] = streams.open('project=qits');
    source.tell({ kind: 'ready' });
    await settle();
    await list(row('a-rr-1', 'NEXT', 1), row('b-rr-1', 'NEXT', 2), row('c-rr-1', 'WAITING'));
    return source;
  }
  async function event(name: string) {
    vi.useFakeTimers();
    events.next({ name, payload: JSON.stringify({ projectSlug: 'qits' }) } as QitsDomainEvent);
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    await settle();
  }

  it('reads the places alone of what the stream names, and sorts the rows as the platform runs them', async () => {
    const source = await live();
    shared.showPlaces();
    source.tell({ kind: 'requests', ids: ['a-rr-1', 'b-rr-1'] });
    await settle();
    places('a-rr-1,b-rr-1').flush({
      requests: [place('a-rr-1', 'NEXT', 2), place('b-rr-1', 'RUNNING')],
    });
    await settle();
    expect(shown()).toEqual(['b-rr-1 RUNNING', 'a-rr-1 NEXT 2', 'c-rr-1 WAITING']);
    expect(shared.requests()[0].placement?.step).toBe('npm test');
  });

  it('reads no place while no list is open, and what changed meanwhile once one is', async () => {
    const source = await live();
    source.tell({ kind: 'requests', ids: ['a-rr-1'] });
    source.tell({ kind: 'requests', ids: ['c-rr-1'] });
    await settle();
    http.expectNone(() => true);
    const close = shared.showPlaces();
    await settle();
    places('a-rr-1,c-rr-1').flush({ requests: [] });
    await settle();
    close();
    source.tell({ kind: 'requests', ids: ['a-rr-1'] });
    await settle();
  });

  it('makes one read at a time, then one for all that changed meanwhile', async () => {
    const source = await live();
    shared.showPlaces();
    source.tell({ kind: 'requests', ids: ['a-rr-1'] });
    await settle();
    source.tell({ kind: 'requests', ids: ['b-rr-1'] }, { kind: 'requests', ids: ['c-rr-1'] });
    await settle();
    places('a-rr-1').flush({ requests: [place('a-rr-1', 'RUNNING')] });
    await settle();
    places('b-rr-1,c-rr-1').flush({ requests: [] });
    await settle();
  });

  it('reads the list again for a request it lacks, and for one that ended', async () => {
    const source = await live();
    shared.showPlaces();
    source.tell({ kind: 'requests', ids: ['a-rr-1', 'new-rr-1'] });
    await settle();
    await list(row('a-rr-1', 'NEXT', 1), row('new-rr-1', 'NEXT', 2));

    source.tell({ kind: 'requests', ids: ['a-rr-1'] });
    await settle();
    places('a-rr-1').flush({ requests: [place('a-rr-1', 'FINISHED')] });
    await settle();
    await list(row('new-rr-1', 'NEXT', 1), row('a-rr-1', 'FINISHED'));
    source.tell({ kind: 'requests', ids: ['a-rr-1'] });
    await settle();
    places('a-rr-1').flush({ requests: [place('a-rr-1', 'FINISHED')] });
    await settle();
  });

  it('reads the list on a state move, and on no other event', async () => {
    await live();
    for (const name of ['ReleaseRequestStepChanged', 'ReleaseRequestChanged', 'DeploymentActive']) {
      await event(name);
      http.expectNone(() => true);
    }
    await event('ReleaseRequestStateChanged');
    await list(row('a-rr-1', 'RUNNING'));
  });

  it('reads the list again when the stream is ready again, the rows staying meanwhile', async () => {
    const source = await live();
    vi.useFakeTimers();
    source.fail();
    vi.advanceTimersByTime(3_000);
    vi.useRealTimers();
    await settle();
    http.expectNone(LIST);
    streams.open('project=qits')[0].tell({ kind: 'ready' });
    await settle();
    expect(shown()).toHaveLength(3);
    await list(row('a-rr-1', 'RUNNING'));
    expect(shown()).toEqual(['a-rr-1 RUNNING']);
  });

  it('follows the events from an older qits-release, and after a stream that was lost', async () => {
    await settle();
    streams.open('project=qits')[0].fail(404);
    await settle();
    await list(row('a-rr-1', 'NEXT', 1));
    await event('ReleaseRequestStepChanged');
    await list(row('a-rr-1', 'RUNNING'));
    expect(shown()).toEqual(['a-rr-1 RUNNING']);
  });

  it('reads the list once when the stream does not come back, then follows the events', async () => {
    const source = await live();
    vi.useFakeTimers();
    source.fail();
    vi.advanceTimersByTime(LIVE_GRACE_MS);
    vi.useRealTimers();
    await settle();
    await list(row('a-rr-1', 'NEXT', 1));
    await event('ReleaseRequestStepChanged');
    await list(row('a-rr-1', 'RUNNING'));
  });
});

describe('ProjectReleaseRequests scope and SSR (qits-6087)', () => {
  const ALL_LIST = '/release/api/release-requests';

  const row = (qualifiedId: string) => ({ ...listedRequest(), qualifiedId }) as ReleaseRequestEntry;

  function setup(options: {
    platform?: 'browser' | 'server';
    projects?: ProjectSet | undefined;
    asked?: ProjectSet | undefined;
    unknown?: ProjectSet;
    state?: LoadState;
  }) {
    const streams = new FakeLiveStreams();
    const events = new Subject<QitsDomainEvent>();
    const projects = signal<ProjectSet | undefined>(options.projects);
    const asked = signal<ProjectSet | undefined>(options.asked);
    const unknown = signal<ProjectSet>(options.unknown ?? []);
    const scopeState = signal<LoadState>(options.state ?? 'loading');
    const scope: { readonly [K in keyof ProjectScope]: ProjectScope[K] } = {
      projects,
      chosen: signal([]),
      query: signal({ project: null }),
      section: signal(undefined),
      isList: signal(false),
      showsProject: signal(true),
      unknown,
      asked,
      state: scopeState,
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: options.platform ?? 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        streams.provider,
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => events } },
        { provide: ProjectScope, useValue: scope },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const shared = TestBed.inject(ProjectReleaseRequests);
    return { http, streams, events, shared, projects, asked, unknown, scopeState };
  }

  afterEach(() => {
    vi.useRealTimers();
    TestBed.inject(HttpTestingController).verify();
  });

  it('falls back to all projects on root pages, opens /release/api/live, transitions state to loaded, and follows events', async () => {
    const { http, streams, events, shared } = setup({
      projects: undefined,
      asked: undefined,
      state: 'loading',
    });
    expect(shared.projects()).toEqual([]);
    expect(shared.state()).toBe('loading');

    await settle();
    const [source] = streams.open('/release/api/live');
    expect(source).toBeDefined();
    source.tell({ kind: 'ready' });
    await settle();

    http.expectOne(ALL_LIST).flush({ requests: [row('a-rr-1')] });
    await settle();
    expect(shared.state()).toBe('loaded');
    expect(shared.requests().map((r) => r.qualifiedId)).toEqual(['a-rr-1']);

    // Domain event across any project refreshes the all-projects list on state change.
    vi.useFakeTimers();
    events.next({
      name: 'ReleaseRequestStateChanged',
      payload: JSON.stringify({ projectSlug: 'nodes' }),
    } as QitsDomainEvent);
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    await settle();
    http.expectOne(ALL_LIST).flush({ requests: [row('a-rr-1'), row('n-rr-2')] });
    await settle();
    expect(shared.requests().map((r) => r.qualifiedId)).toEqual(['a-rr-1', 'n-rr-2']);
  });

  it('keeps projects undefined and makes no HTTP or live-stream requests on SSR', async () => {
    const { http, streams, shared } = setup({
      platform: 'server',
      projects: undefined,
      asked: undefined,
      state: 'loading',
    });
    expect(shared.projects()).toBeUndefined();
    expect(shared.state()).toBe('loading');
    await settle();
    expect(streams.open('/release/api/live')).toHaveLength(0);
    http.expectNone(() => true);
  });

  it('does not fall back to all projects while a named project is loading or unknown', async () => {
    const { http, streams, shared, projects, asked, unknown, scopeState } = setup({
      projects: ['qits'],
      asked: undefined,
      state: 'loading',
    });
    expect(shared.projects()).toBeUndefined();
    expect(shared.state()).toBe('loading');
    await settle();
    expect(streams.open('/release/api/live')).toHaveLength(0);
    http.expectNone(() => true);

    // Unknown slug keeps projects undefined and surfaces scope's error state.
    projects.set(['nowhere']);
    unknown.set(['nowhere']);
    asked.set(undefined);
    scopeState.set('error');
    await settle();
    expect(shared.projects()).toBeUndefined();
    expect(shared.state()).toBe('error');
    http.expectNone(() => true);
  });

  it('shares the resource and live stream between root and unfiltered releases, and switches cleanly to a named project', async () => {
    const { http, streams, shared, projects, asked, scopeState } = setup({
      projects: undefined,
      asked: undefined,
      state: 'loading',
    });
    await settle();
    const rootStreams = streams.open('/release/api/live');
    expect(rootStreams).toHaveLength(1);
    rootStreams[0].tell({ kind: 'ready' });
    await settle();
    http.expectOne(ALL_LIST).flush({ requests: [row('a-rr-1')] });
    await settle();
    expect(shared.state()).toBe('loaded');

    // Navigating from root (undefined) to unfiltered /releases/requests ([]) keeps the same read and stream.
    projects.set([]);
    asked.set([]);
    scopeState.set('loaded');
    await settle();
    expect(streams.open('/release/api/live')).toHaveLength(1);
    http.expectNone(() => true);

    // Navigating back to root (undefined) also avoids duplicate fetches or reconnects.
    projects.set(undefined);
    asked.set(undefined);
    scopeState.set('loading');
    await settle();
    expect(streams.open('/release/api/live')).toHaveLength(1);
    expect(shared.state()).toBe('loaded');
    http.expectNone(() => true);

    // Switching to /projects/qits fetches the project-scoped list and stream cleanly.
    projects.set(['qits']);
    asked.set(['qits']);
    scopeState.set('loaded');
    await settle();
    const [qitsStream] = streams.open('project=qits');
    expect(qitsStream).toBeDefined();
    qitsStream.tell({ kind: 'ready' });
    await settle();
    http.expectOne(LIST).flush({ requests: [row('q-rr-1')] });
    await settle();
    expect(shared.requests().map((r) => r.qualifiedId)).toEqual(['q-rr-1']);

    // Returning to root switches back to all projects.
    projects.set(undefined);
    asked.set(undefined);
    scopeState.set('loading');
    await settle();
    const reopened = streams.open('/release/api/live');
    reopened.at(-1)?.tell({ kind: 'ready' });
    await settle();
    http.expectOne(ALL_LIST).flush({ requests: [row('a-rr-1')] });
    await settle();
    expect(shared.requests().map((r) => r.qualifiedId)).toEqual(['a-rr-1']);
  });
});
