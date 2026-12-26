import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { Subject } from 'rxjs';
import { client as nodesClient } from '../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../testing/golden-masters';
import { NODE_RESOURCES_POLL_MS } from './node-resources';
import { NodeResourcesRead } from './node-resources-read';
import type { NodeResourcesEntry } from './nodes.consumes';
import { READ_FORBIDDEN } from './nodes-refusals';

const URL = '/nodes/api/resources';
const recorded = () =>
  nodesGoldenMaster<NodeResourcesEntry[]>(
    'the resources of nodes, asked by an agent of the platform',
    'listNodeResources',
  );
const AGAIN = 'Memory, CPU and storage could not be read again. The last values are shown.';

describe('NodeResourcesRead', () => {
  let http: HttpTestingController;
  let read: NodeResourcesRead;
  let events: Subject<QitsDomainEvent>;
  let visibility: DocumentVisibilityState;

  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    events = new Subject();
    TestBed.configureTestingModule({
      providers: [
        NodeResourcesRead,
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => events } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    read = TestBed.inject(NodeResourcesRead);
    await pass(0);
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Lets `ms` pass, and the reads and effects that are due then run. */
  async function pass(ms: number) {
    await vi.advanceTimersByTimeAsync(ms);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
    TestBed.tick();
  }
  async function answer(nodes = recorded()) {
    http.expectOne(URL).flush(nodes);
    await pass(0);
  }
  async function refuse(status = 503) {
    http.expectOne(URL).flush(null, { status, statusText: 'Refused' });
    await pass(0);
  }
  async function show(state: DocumentVisibilityState) {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
    await pass(0);
  }
  const laptop = () => read.of('laptop');

  it('reads all nodes at once, and again every 15 s', async () => {
    expect(read.absence('laptop')).toBe('–');
    await answer();
    expect(laptop()).toMatchObject({ state: 'current', ageSeconds: 5 });
    expect(read.of('platform')).toMatchObject({ state: 'out-of-date', ageSeconds: 120 });
    expect(read.absence('spare')).toBe('nothing received yet');
    expect(read.absence('gone')).toBe('not known');
    await pass(NODE_RESOURCES_POLL_MS - 1);
    http.expectNone(URL);
    await pass(1);
    const [first, ...others] = recorded();
    await answer([{ ...first, ageSeconds: 3 }, ...others]);
    expect(laptop()?.ageSeconds).toBe(3);
  });

  it('keeps the last values when reads fail, says so, and lets them turn out of date', async () => {
    await answer();
    for (const [age, state] of [
      [20, 'current'],
      [35, 'current'],
      [50, 'current'],
      [65, 'out-of-date'],
    ] as const) {
      await pass(NODE_RESOURCES_POLL_MS);
      // While the next read is under way, the failure of the last one stays said.
      if (age > 20) expect(read.problem()).toBe(AGAIN);
      await refuse(age === 35 ? 404 : 503);
      expect(read.problem()).toBe(AGAIN);
      expect(laptop()).toMatchObject({ state, entry: { cpu: { busyPercent: 12.5 } } });
      expect(laptop()?.ageSeconds).toBeCloseTo(age, 0);
    }
    await pass(NODE_RESOURCES_POLL_MS);
    await answer();
    expect(read.problem()).toBeNull();
    expect(laptop()).toMatchObject({ state: 'current', ageSeconds: 5 });
  });

  it('lets the values turn out of date while a read gets no answer at all', async () => {
    await answer();
    await pass(4 * NODE_RESOURCES_POLL_MS);
    expect(laptop()?.state).toBe('out-of-date');
    await answer();
    expect(laptop()?.state).toBe('current');
  });

  it('does not go by the clock of the service', async () => {
    const [first] = recorded();
    await answer([{ ...first, receivedAt: '2000-01-01T00:00:00Z' }]);
    expect(laptop()?.state).toBe('current');
  });

  it('reads nothing while the page is hidden, and at once when it is shown again', async () => {
    await answer();
    await show('hidden');
    await pass(10 * NODE_RESOURCES_POLL_MS);
    http.expectNone(URL);
    await show('visible');
    expect(laptop()).toMatchObject({ state: 'out-of-date' });
    await answer();
    expect(laptop()?.state).toBe('current');
    await pass(NODE_RESOURCES_POLL_MS);
    await answer();
  });

  it('reads again when nodes changed, and on Refresh', async () => {
    await answer();
    events.next({ name: 'NodesChanged' } as QitsDomainEvent);
    await pass(5_000);
    await answer();
    read.reload();
    await pass(0);
    await answer();
  });

  it.each([
    [500, 'Memory, CPU and storage could not be read.'],
    [403, `Memory, CPU and storage could not be read. ${READ_FORBIDDEN}`],
  ])('says that the first read failed (%i), and tries again', async (status, said) => {
    await refuse(status);
    expect(read.problem()).toBe(said);
    expect(read.absence('laptop')).toBe('not known');
    await pass(NODE_RESOURCES_POLL_MS);
    expect(read.problem()).toBe(said);
    await answer();
    expect(read.problem()).toBeNull();
    expect(laptop()?.state).toBe('current');
  });
});
