import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as nodesClient } from '../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../api/nodes/client/client.gen';
import { FakeLiveStreams } from '../../../testing/live-release';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';
import { ActiveSwarmNodes } from './active-swarm-nodes';

const API = '/nodes/api/nodes';
const settle = () => new Promise((resolve) => setTimeout(resolve));

const node = (target: string, dockerSwarm: 'none' | 'manager' | 'worker') => ({
  target,
  capabilities: { dockerSwarm },
});

describe('ActiveSwarmNodes (qits-6098)', () => {
  let http: HttpTestingController;
  let router: Router;
  let events: Subject<QitsDomainEvent>;
  let streams: FakeLiveStreams;

  beforeEach(() => {
    events = new Subject();
    streams = new FakeLiveStreams();
    streams.readyAtOnce = true;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        provideTestPlatformOrigins(),
        streams.provider,
        {
          provide: QITS_DOMAIN_EVENTS,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter(({ name }) => names.includes(name ?? ''))),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  const tick = async () => {
    for (let i = 0; i < 3; i++) {
      await settle();
      TestBed.tick();
    }
  };

  it('issues zero HTTP requests and zero live streams outside the Nodes UI', async () => {
    await router.navigateByUrl('/projects/qits/components');
    const service = TestBed.inject(ActiveSwarmNodes);
    await tick();
    expect(service.active()).toEqual([]);
    expect(streams.opened).toHaveLength(0);
    http.expectNone(API);

    await router.navigateByUrl('/public');
    await tick();
    expect(streams.opened).toHaveLength(0);
    http.expectNone(API);
  });

  it('filters manager and worker nodes in response order and omits non-swarm nodes', async () => {
    await router.navigateByUrl('/nodes');
    const service = TestBed.inject(ActiveSwarmNodes);
    await tick();
    // Silent empty array while loading.
    expect(service.active()).toEqual([]);
    expect(streams.opened.map(({ url }) => url)).toEqual(['/nodes/api/live?of=nodes']);

    http
      .expectOne(API)
      .flush([
        node('alpha-mgr', 'manager'),
        node('beta-none', 'none'),
        node('gamma-wrk', 'worker'),
        node('workstation', 'manager'),
      ]);
    await tick();
    expect(service.active()).toEqual(['alpha-mgr', 'gamma-wrk', 'workstation']);

    // Navigating within Nodes reuses the loaded list without refetching.
    await router.navigateByUrl('/nodes/-/services?node=workstation');
    await tick();
    http.expectNone(API);
    expect(service.active()).toEqual(['alpha-mgr', 'gamma-wrk', 'workstation']);
  });

  it.each([403, 503])('falls back silently to [] when the read fails with %i', async (status) => {
    await router.navigateByUrl('/nodes');
    const service = TestBed.inject(ActiveSwarmNodes);
    await tick();
    http.expectOne(API).flush(null, { status, statusText: 'Error' });
    await tick();
    expect(service.active()).toEqual([]);
  });

  it('refreshes on live stream updates and on NodesChanged when the stream is away', async () => {
    await router.navigateByUrl('/nodes');
    const service = TestBed.inject(ActiveSwarmNodes);
    await tick();
    http.expectOne(API).flush([node('laptop', 'none')]);
    await tick();
    expect(service.active()).toEqual([]);

    // Live stream frame refreshes the list.
    streams.open('of=nodes')[0].tell({ kind: 'nodes', ids: ['laptop'] });
    await tick();
    http.expectOne(API).flush([node('laptop', 'manager')]);
    await tick();
    expect(service.active()).toEqual(['laptop']);

    // When the stream goes away (e.g. 403), the missed-update reload runs once, and subsequent
    // NodesChanged events refresh the list.
    streams.open('of=nodes')[0].fail(403);
    await tick();
    http.expectOne(API).flush([node('laptop', 'manager')]);
    await tick();

    vi.useFakeTimers();
    events.next({ name: 'NodesChanged' });
    vi.advanceTimersByTime(1_000);
    vi.useRealTimers();
    await tick();
    http.expectOne(API).flush([node('laptop', 'manager'), node('workstation', 'worker')]);
    await tick();
    expect(service.active()).toEqual(['laptop', 'workstation']);

    // Leaving Nodes stops refreshing on NodesChanged.
    await router.navigateByUrl('/projects');
    await tick();
    vi.useFakeTimers();
    events.next({ name: 'NodesChanged' });
    vi.advanceTimersByTime(1_000);
    vi.useRealTimers();
    await tick();
    http.expectNone(API);
  });
});
