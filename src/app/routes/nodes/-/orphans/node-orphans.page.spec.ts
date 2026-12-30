import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as nodesClient } from '../../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../../testing/live-release';
import { EDIT_FORBIDDEN, READ_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodeOrphansPage } from './node-orphans.page';

const GIVEN_UP = 'a container that was given up, asked by an admin';
const ORPHAN = 'an orphan that nobody gave up, asked by an admin';
const DOCKER = 'a node with Docker, asked by an admin';
const NO_CONTAINER = 'no such container, asked by an admin';
const SERVICE = 'a service that nobody requested, asked by an admin';
const AWAY = 'a healthy service in a swarm that is away, asked by an admin';
const NO_SERVICES = 'a swarm without services, asked by an admin';
const API = '/nodes/api';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('NodeOrphansPage', () => {
  let http: HttpTestingController;
  let events: Subject<QitsDomainEvent>;
  let fixture: ComponentFixture<NodeOrphansPage>;

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) =>
    element().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const press = async (label: string) => {
    const found = [...element().querySelectorAll('button')].find(
      (each) => each.textContent?.trim() === label,
    );
    if (!found) throw new Error(`no button ${label}`);
    found.click();
    await redraw();
  };

  async function list(answer: object | null, status = 200) {
    const read = http.expectOne(`${API}/orphans`);
    expect(read.request.method).toBe('GET');
    read.flush(answer, { status, statusText: status === 200 ? 'OK' : 'Refused' });
    await redraw();
  }

  async function open(answer: object | null, status = 200) {
    events = new Subject();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: QITS_DOMAIN_EVENTS,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter(({ name }) => names.includes(name ?? ''))),
          },
        },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
        provideHeyApiClient(nodesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NodeOrphansPage);
    fixture.detectChanges();
    await redraw();
    await list(answer, status);
  }

  it('lists each orphan with its node, size, last consumer and when it goes', async () => {
    await open(nodesGoldenMaster(GIVEN_UP, 'listOrphans'));
    const row = text('[data-orphan]');
    expect(row).toBe(
      'laptop volume work 70.0 MiB qits-workspaces 2026-01-01 00:00 UTC 2026-01-01 00:00 UTC kept Remove…',
    );
    expect(element().querySelector('[data-orphan] a')?.getAttribute('href')).toBe('/nodes/laptop');
  });

  it('says “never” of an orphan nobody gave up', async () => {
    await open(nodesGoldenMaster(ORPHAN, 'listOrphans'));
    expect(text('[data-delete-at]')).toBe('never');
  });

  it('says so when there is none', async () => {
    await open(nodesGoldenMaster(DOCKER, 'listOrphans'));
    expect(element().textContent).toContain('No node has an orphan.');
  });

  it('names the roles a read needs', async () => {
    await open(null, 403);
    expect(text('[role="alert"]')).toBe(READ_FORBIDDEN);
  });

  it('removes one only once asked, by its node, kind and id', async () => {
    await open(nodesGoldenMaster(GIVEN_UP, 'listOrphans'));
    await press('Remove…');
    expect(text('[data-orphan] + [data-confirm] [role="status"]')).toBe(
      'Everything in it is lost for ever.',
    );
    await press('Remove it');
    const removal = http.expectOne(
      `${API}/orphans/laptop/volume/00000000-0000-4000-8000-000000000002`,
    );
    expect(removal.request.method).toBe('DELETE');
    removal.flush(nodesGoldenMaster(GIVEN_UP, 'removeOrphan'));
    await redraw();
    await list([nodesGoldenMaster(GIVEN_UP, 'removeOrphan')]);
    expect(text('[data-orphan]')).toContain('removing');
    expect([...element().querySelectorAll('[data-orphan] button')]).toHaveLength(0);
  });

  it('says why a removal was refused', async () => {
    await open(nodesGoldenMaster(GIVEN_UP, 'listOrphans'));
    await press('Remove…');
    await press('Remove it');
    http
      .expectOne(`${API}/orphans/laptop/volume/00000000-0000-4000-8000-000000000002`)
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    await list(nodesGoldenMaster(GIVEN_UP, 'listOrphans'));
    expect(text('[data-orphan-refusal]')).toBe(EDIT_FORBIDDEN);
    await press('Remove…');
    await press('Remove it');
    http
      .expectOne(`${API}/orphans/laptop/volume/00000000-0000-4000-8000-000000000002`)
      .flush(nodesGoldenMaster(NO_CONTAINER, 'removeOrphan'), {
        status: 404,
        statusText: 'Not Found',
      });
    await redraw();
    await list([]);
    expect(text('[data-orphan-refusal]')).toBe('This orphan is gone already.');
  });

  /** The recorded orphaned service, which runs. */
  const service = () => nodesGoldenMaster(SERVICE, 'listOrphans')[0];
  const SERVICE_URL = () => `${API}/orphans/laptop/service/${service().id}`;
  const removeButton = () =>
    [...element().querySelectorAll('button')].find((each) =>
      /^Remove it/.test(each.textContent!.trim()),
    )!;
  const type = async (value: string) => {
    const input = element().querySelector<HTMLInputElement>('[data-service-question] input')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await redraw();
  };

  it('says of an orphaned service that its volumes and networks stay', async () => {
    await open(nodesGoldenMaster(SERVICE, 'listOrphans'));
    expect(text('[data-orphan]')).toContain('service dev-example');
    await press('Remove…');
    expect(text('[data-service-question] [role="status"]')).toBe(
      'The service stops and is removed. Its volumes and networks stay. It is running now.',
    );
    expect(text('[data-service-question]')).toContain(
      'If the control service has lost its data, the consumer can request the service again. Then do not remove it.',
    );
    expect(text('[data-service-question]')).not.toContain('lost for ever');
  });

  it('removes a service that runs only once its name is typed', async () => {
    await open(nodesGoldenMaster(SERVICE, 'listOrphans'));
    await press('Remove…');
    expect(removeButton().disabled).toBe(true);
    await type('dev-exampl');
    expect(removeButton().disabled).toBe(true);
    element()
      .querySelector('[data-service-question]')!
      .dispatchEvent(new Event('submit', { cancelable: true }));
    await redraw();
    http.expectNone(SERVICE_URL());
    await type('dev-example');
    expect(removeButton().disabled).toBe(false);
    await press('Remove it');
    http.expectOne(SERVICE_URL()).flush(nodesGoldenMaster(SERVICE, 'removeOrphan'));
    await redraw();
    await list([nodesGoldenMaster(SERVICE, 'removeOrphan')]);
    http.expectOne(`${API}/swarms`).flush(nodesGoldenMaster(NO_SERVICES, 'listSwarms'));
    await redraw();
    expect(text('[data-orphan]')).toContain('removing');
    expect(element().querySelector('[data-waits]')).toBeNull();
  });

  it('asks for no name when the service does not run', async () => {
    // Derived: the recorded orphan runs.
    await open([{ ...service(), state: 'stopped' }]);
    await press('Remove…');
    expect(element().querySelector('[data-service-question] input')).toBeNull();
    expect(text('[data-service-question] [role="status"]')).not.toContain('running now');
    expect(removeButton().disabled).toBe(false);
  });

  it('says that a removal waits while the manager does not answer', async () => {
    await open([nodesGoldenMaster(SERVICE, 'removeOrphan')]);
    http.expectOne(`${API}/swarms`).flush(nodesGoldenMaster(AWAY, 'listSwarms'));
    await redraw();
    expect(text('[data-waits]')).toBe(
      'It waits for laptop, the manager of its swarm, which does not answer.',
    );
  });

  it('reads again every 5 s while one is being removed, every 15 s otherwise', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await open([nodesGoldenMaster(GIVEN_UP, 'removeOrphan')]);
    vi.advanceTimersByTime(5_000);
    await redraw();
    await list(nodesGoldenMaster(ORPHAN, 'listOrphans'));
    vi.advanceTimersByTime(5_000);
    await redraw();
    http.expectNone(`${API}/orphans`);
    vi.advanceTimersByTime(10_000);
    await redraw();
    await list([]);
    expect(element().textContent).toContain('No node has an orphan.');
  });

  it("reads again when nodes-control's live stream names a node (nodes-104)", async () => {
    const streams = new FakeLiveStreams();
    streams.readyAtOnce = true;
    TestBed.configureTestingModule({ providers: [streams.provider] });
    await open(nodesGoldenMaster(DOCKER, 'listOrphans'));
    http.expectNone(() => true);
    streams.open('of=nodes')[0].tell({ kind: 'nodes', ids: ['a-node'] });
    await redraw();
    await list(nodesGoldenMaster(ORPHAN, 'listOrphans'));
    expect(text('[data-delete-at]')).toBe('never');
  });
});
