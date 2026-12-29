import { testProjectScope } from '../../../testing/project-scope';
import { signal } from '@angular/core';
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
