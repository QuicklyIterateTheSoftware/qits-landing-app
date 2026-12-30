import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as nodesClient } from '../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../testing/golden-masters';
import { NodeMirrorsRead } from './node-mirrors-read';
import { READ_FORBIDDEN } from './nodes-refusals';

const MIRROR_AGENT = 'a node whose mirror its agent has, asked by an admin';
const MIRROR_RUNNER = 'a node whose mirror the runner of qits-system has, asked by an admin';
const API = '/nodes/api/mirrors';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('NodeMirrorsRead', () => {
  let http: HttpTestingController;
  let read: NodeMirrorsRead;
  let events: Subject<QitsDomainEvent>;

  beforeEach(() => {
    events = new Subject();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        {
          provide: QITS_DOMAIN_EVENTS,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name))),
          },
        },
        NodeMirrorsRead,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    read = TestBed.inject(NodeMirrorsRead);
  });

  afterEach(() => http.verify());

  it('reads all mirrors and looks up each node by target name', async () => {
    TestBed.tick();
    await settle();
    http.expectOne(API).flush(nodesGoldenMaster(MIRROR_AGENT, 'listMirrors'));
    await settle();
    TestBed.tick();
    expect(read.problem()).toBeNull();
    expect(read.of('laptop')?.reported?.manager).toBe('agent');
    expect(read.of('platform')?.reported).toBeNull();
    expect(read.of('unknown')).toBeUndefined();
  });

  it('preserves the last answer on reload error and reports a problem', async () => {
    TestBed.tick();
    await settle();
    http.expectOne(API).flush(nodesGoldenMaster(MIRROR_AGENT, 'listMirrors'));
    await settle();
    TestBed.tick();

    read.reload();
    TestBed.tick();
    await settle();
    http.expectOne(API).flush(null, { status: 503, statusText: 'Unavailable' });
    await settle();
    TestBed.tick();

    expect(read.of('laptop')?.reported?.manager).toBe('agent');
    expect(read.problem()).toBe('The mirrors could not be read again. The last ones are shown.');
  });

  it('includes READ_FORBIDDEN when the first read answers 403', async () => {
    TestBed.tick();
    await settle();
    http.expectOne(API).flush(null, { status: 403, statusText: 'Forbidden' });
    await settle();
    TestBed.tick();

    expect(read.of('laptop')).toBeUndefined();
    expect(read.problem()).toBe(`The mirrors could not be read. ${READ_FORBIDDEN}`);
  });

  it('refreshes when NodesChanged arrives', async () => {
    TestBed.tick();
    await settle();
    http.expectOne(API).flush(nodesGoldenMaster(MIRROR_RUNNER, 'listMirrors'));
    await settle();
    TestBed.tick();
    expect(read.of('laptop')?.reported?.manager).toBe('runner');

    events.next({ name: 'NodesChanged' } as QitsDomainEvent);
    await vi.waitFor(async () => {
      TestBed.tick();
      await settle();
      http.expectOne(API).flush(nodesGoldenMaster(MIRROR_AGENT, 'listMirrors'));
    }, 4000);
    await settle();
    TestBed.tick();
    expect(read.of('laptop')?.reported?.manager).toBe('agent');
  });
});
