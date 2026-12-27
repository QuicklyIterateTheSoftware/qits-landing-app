import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { Subject } from 'rxjs';
import { client as nodesClient } from '../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../testing/golden-masters';
import { NodeSubnetsRead } from './node-subnets-read';
import type { SubnetsAnswer } from './nodes.consumes';
import { READ_FORBIDDEN } from './nodes-refusals';

const URL = '/nodes/api/subnets';
const recorded = () =>
  nodesGoldenMaster<SubnetsAnswer>(
    'two swarms whose subnets conflict, asked by an admin',
    'listSubnets',
  );
const AGAIN = 'The subnets could not be read again. The last ones are shown.';

describe('NodeSubnetsRead', () => {
  let http: HttpTestingController;
  let read: NodeSubnetsRead;
  let events: Subject<QitsDomainEvent>;

  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    events = new Subject();
    TestBed.configureTestingModule({
      providers: [
        NodeSubnetsRead,
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => events } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    read = TestBed.inject(NodeSubnetsRead);
    await pass(0);
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  /** Lets `ms` pass, and the reads and effects that are due then run. */
  async function pass(ms: number) {
    await vi.advanceTimersByTimeAsync(ms);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
    TestBed.tick();
  }
  async function answer(body = recorded()) {
    http.expectOne(URL).flush(body);
    await pass(0);
  }
  async function refuse(status = 503) {
    http.expectOne(URL).flush(null, { status, statusText: 'Refused' });
    await pass(0);
  }

  it('gives each node, the conflicts and the suggested subnet', async () => {
    expect(read.of('laptop')).toBeUndefined();
    expect(read.conflicts()).toEqual([]);
    expect(read.suggested()).toBeNull();
    await answer();
    expect(read.of('platform')?.swarm?.subnets).toEqual(['10.0.0.0/8']);
    expect(read.of('gone')).toBeUndefined();
    expect(read.conflicts()).toHaveLength(1);
    expect(read.conflictsOf('laptop')).toHaveLength(1);
    expect(read.conflictsOf('spare')).toEqual([]);
    expect(read.suggested()).toEqual({ subnet: '172.16.0.0/20', networkSize: 24 });
    expect(read.problem()).toBeNull();
  });

  it('polls nothing, and reads again when nodes changed and on Refresh', async () => {
    await answer();
    await pass(10 * 60_000);
    http.expectNone(URL);
    events.next({ name: 'NodesChanged' } as QitsDomainEvent);
    await pass(5_000);
    await answer();
    read.reload();
    await pass(0);
    await answer();
  });

  it('keeps the last answer when a read again fails, and says so', async () => {
    await answer();
    read.reload();
    await pass(0);
    await refuse();
    expect(read.problem()).toBe(AGAIN);
    expect(read.of('laptop')).toBeDefined();
    expect(read.conflicts()).toHaveLength(1);
    read.reload();
    await pass(0);
    // While the next read is under way, the failure of the last one stays said.
    expect(read.problem()).toBe(AGAIN);
    await refuse(403);
    expect(read.problem()).toBe(`${AGAIN} ${READ_FORBIDDEN}`);
    read.reload();
    await pass(0);
    await answer();
    expect(read.problem()).toBeNull();
  });

  it.each([
    [500, 'The subnets could not be read.'],
    [403, `The subnets could not be read. ${READ_FORBIDDEN}`],
  ])('says that the first read failed (%i)', async (status, said) => {
    await refuse(status);
    expect(read.problem()).toBe(said);
    expect(read.of('laptop')).toBeUndefined();
    read.reload();
    await pass(0);
    await answer();
    expect(read.problem()).toBeNull();
  });
});
