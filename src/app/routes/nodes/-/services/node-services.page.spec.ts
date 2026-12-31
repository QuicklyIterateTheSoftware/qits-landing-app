import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as nodesClient } from '../../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../../testing/live-release';
import { READ_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodeServicesPage } from './node-services.page';

const NODES = 'nodes, asked by an admin';
const DOCKER = 'a node with Docker, asked by an admin';
const NO_SERVICES = 'a swarm without services, asked by an admin';
const NO_SWARM = 'no such swarm, asked by an admin';
const UPDATING = 'a service that is being updated, asked by an admin';
const ROLLED_BACK = 'a service that was rolled back, asked by an admin';
const TAKEN_OVER = 'a service that was taken over, asked by an admin';
const UNMANAGED = 'a service that nobody has taken over, asked by an admin';
const AWAY = 'a healthy service in a swarm that is away, asked by an admin';
const SERVICE_ORPHAN = 'a service that nobody requested, asked by an admin';
const ID = '00000000-0000-4000-8000-000000000001';
const API = '/nodes/api';
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** The four answers the page is made of. */
interface Answers {
  readonly swarms: unknown;
  readonly services: unknown;
  readonly orphans: unknown;
  readonly nodes: unknown;
}

/**
 * A recorded state's services in the recorded swarm, no orphan, and the recorded nodes, which are in no
 * swarm.
 */
const recorded = (state: string, swarms = NO_SERVICES): Answers => ({
  swarms: nodesGoldenMaster(swarms, 'listSwarms'),
  services: nodesGoldenMaster(state, 'listServices'),
  orphans: nodesGoldenMaster(DOCKER, 'listOrphans'),
  nodes: nodesGoldenMaster(NODES, 'listNodes'),
});

describe('NodeServicesPage', () => {
  let http: HttpTestingController;
  let events: Subject<QitsDomainEvent>;
  let fixture: ComponentFixture<NodeServicesPage>;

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

  async function answer(answers: Answers) {
    for (const [path, body] of Object.entries(answers)) {
      http.expectOne(`${API}/${path}`).flush(body as object);
    }
    await redraw();
  }

  async function start(url = '/nodes/-/services') {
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
    await TestBed.inject(Router).navigateByUrl(url);
    fixture = TestBed.createComponent(NodeServicesPage);
    fixture.detectChanges();
    await redraw();
  }

  async function open(answers: Answers, url = '/nodes/-/services') {
    await start(url);
    await answer(answers);
  }

  it('lists a service with its state, tasks, last result, consumer and image', async () => {
    await open(recorded(ROLLED_BACK));
    expect(text('h2')).toBe('Swarm of laptop');
    expect(text(`[data-service="${ID}"]`)).toBe(
      'dev-example10.231.0.7running 1 of 1 Deployment rolled back qits-deployments registry.example.org/example:2 2026-01-01 00:00 UTC',
    );
    expect(text(`[data-service="${ID}"] [data-addresses]`)).toBe('10.231.0.7');
    expect(
      element().querySelector(`[data-service="${ID}"] [data-addresses]`)?.getAttribute('title'),
    ).toBe('example-net: 10.231.0.7');
    expect(element().querySelector(`[data-service="${ID}"] a`)?.getAttribute('href')).toBe(
      `/nodes/-/services/${ID}`,
    );
  });

  it('truncates multiple network addresses with a full tooltip and omits when absent', async () => {
    const answers = recorded(TAKEN_OVER);
    const [service] = answers.services as { id: string; live: Record<string, unknown> }[];
    await open({
      ...answers,
      services: [
        {
          ...service,
          id: 'multi',
          name: 'dev-multi',
          live: {
            ...service.live,
            networks: [
              { name: 'qits-private', address: '10.231.0.7' },
              { name: null, address: '10.0.0.5' },
              { name: 'extra-net', address: '10.0.0.9' },
            ],
          },
        },
        { ...service, id: 'no-live', name: 'dev-no-live', live: null },
        {
          ...service,
          id: 'no-ips',
          name: 'dev-no-ips',
          live: { ...service.live, networks: [{ name: 'qits-private', address: null }] },
        },
      ],
    });
    expect(text('[data-service="multi"] [data-addresses]')).toBe('10.231.0.7, 10.0.0.5 +1');
    expect(
      element().querySelector('[data-service="multi"] [data-addresses]')?.getAttribute('title'),
    ).toBe('qits-private: 10.231.0.7, unknown network: 10.0.0.5, extra-net: 10.0.0.9');
    expect(element().querySelector('[data-service="no-live"] [data-addresses]')).toBeNull();
    expect(element().querySelector('[data-service="no-ips"] [data-addresses]')).toBeNull();
  });

  it('groups the services by swarm, with the machines of each', async () => {
    const answers = recorded(TAKEN_OVER);
    const [swarm] = answers.swarms as { id: string }[];
    const [service] = answers.services as { id: string }[];
    // Derived: a second swarm with a service, as every recording has one swarm.
    await open({
      ...answers,
      swarms: [swarm, { ...swarm, id: 'other', actingManager: { id: 'n', target: 'nas' } }],
      services: [service, { ...service, id: 'second', swarm: 'other', name: 'dev-second' }],
    });
    const blocks = [...element().querySelectorAll('[data-swarm]')];
    expect(blocks.map((each) => each.querySelector('h2')?.textContent?.trim())).toEqual([
      'Swarm of laptop',
      'Swarm of nas',
    ]);
    expect(blocks.map((each) => each.querySelectorAll('[data-service]').length)).toEqual([1, 1]);
    expect(blocks[1].querySelector('[data-service] a')?.textContent?.trim()).toBe('dev-second');
    expect(text('[data-machine]')).toBe('laptop: manager, ready');
  });

  it('shows the problem of a service below its state', async () => {
    const answers = recorded(TAKEN_OVER);
    const [service] = answers.services as object[];
    // Derived: no recorded list has a service with a problem.
    await open({ ...answers, services: [{ ...service, state: 'degraded', problem: 'no room' }] });
    expect(text('[data-service] td:nth-child(2)')).toBe('degraded no room');
  });

  it('keeps those that are not taken over apart as plain text', async () => {
    await open(recorded(NO_SERVICES, UNMANAGED));
    expect(text('[data-unmanaged] tbody')).toBe(
      'dev-example dev:example registry.example.org/example:1',
    );
    expect(element().querySelector('[data-other] a')).toBeNull();
    expect(element().querySelector('[data-services]')).toBeNull();
    expect(text('[data-no-services]')).toBe('The control service runs no service in this swarm.');
  });

  it('leaves the second table out when every service is taken over', async () => {
    await open(recorded(TAKEN_OVER));
    expect(element().querySelector('[data-unmanaged]')).toBeNull();
    expect(element().querySelector('[data-orphans]')).toBeNull();
  });

  it('says how many services nobody requests, and leads to the orphans', async () => {
    await open({
      ...recorded(NO_SERVICES),
      orphans: nodesGoldenMaster(SERVICE_ORPHAN, 'listOrphans'),
    });
    expect(text('[data-orphans]')).toBe(
      '1 service is left that nobody requests any more: see Orphans',
    );
    expect(element().querySelector('[data-orphans] a')?.getAttribute('href')).toBe(
      '/nodes/-/orphans',
    );
  });

  it('keeps the services of a swarm that is away, with their last state and a warning', async () => {
    await open(recorded(AWAY, AWAY));
    expect(text('[data-away]')).toContain('Its manager laptop does not answer.');
    expect(text('[data-away]')).toContain('The services most probably run on.');
    expect(text('[data-service] [data-state]')).toBe('swarm away (was running)');
    expect(text('[data-since]')).toBe('2026-01-01 00:00 UTC');
  });

  it('names a node in a swarm that no swarm has', async () => {
    const [node, ...others] = nodesGoldenMaster(NODES, 'listNodes') as {
      capabilities: object;
    }[];
    // Derived: the recorded nodes are in no swarm.
    const nas = {
      ...node,
      target: 'nas',
      capabilities: { ...node.capabilities, dockerSwarm: 'manager' },
    };
    await open({ ...recorded(NO_SERVICES), nodes: [node, ...others, nas] });
    expect(element().querySelectorAll('[data-unreported]')).toHaveLength(1);
    expect(text('[data-unreported="nas"]')).toContain('its agent has not reported its swarm');
  });

  it('says so without a swarm', async () => {
    await open({ ...recorded(NO_SERVICES), swarms: nodesGoldenMaster(NO_SWARM, 'listSwarms') });
    expect(element().textContent).toContain('No swarm of the nodes is known here');
  });

  it('names the roles a read needs', async () => {
    await start();
    for (const path of ['swarms', 'services', 'orphans', 'nodes']) {
      http.expectOne(`${API}/${path}`).flush(null, { status: 403, statusText: 'Forbidden' });
    }
    await redraw();
    expect(text('[role="alert"]')).toBe(READ_FORBIDDEN);
  });

  it('offers no way to change a service', async () => {
    await open(recorded(ROLLED_BACK));
    const buttons = [...element().querySelectorAll('button')].map((each) =>
      each.textContent?.trim(),
    );
    expect(buttons.filter((label) => label && label !== 'Refresh' && label !== 'Retry')).toEqual(
      [],
    );
  });

  it('shows a changed state within 20 s, by reading every 15 s', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await open(recorded(TAKEN_OVER));
    vi.advanceTimersByTime(14_000);
    await redraw();
    http.expectNone(`${API}/services`);
    vi.advanceTimersByTime(1_000);
    await redraw();
    await answer(recorded(ROLLED_BACK));
    expect(text('[data-service] [data-result]')).toBe('Deployment rolled back');
  });

  it('reads every 5 s while a change is under way', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await open(recorded(UPDATING));
    expect(text('[data-service] [data-result]')).toBe('Deployment under way');
    vi.advanceTimersByTime(5_000);
    await redraw();
    await answer(recorded(TAKEN_OVER));
    expect(text('[data-service] [data-result]')).toBe('Takeover healthy');
    vi.advanceTimersByTime(5_000);
    await redraw();
    http.expectNone(`${API}/services`);
  });

  it('reads again when a deployment ended or the nodes changed', async () => {
    await open(recorded(TAKEN_OVER));
    const answers = recorded(TAKEN_OVER);
    for (const name of ['DeploymentActive', 'DeploymentFailed']) {
      vi.useFakeTimers();
      events.next({ name });
      vi.advanceTimersByTime(1_000);
      vi.useRealTimers();
      await redraw();
      for (const path of ['swarms', 'services', 'orphans'] as const) {
        http.expectOne(`${API}/${path}`).flush(answers[path] as object);
      }
      await redraw();
    }
    vi.useFakeTimers();
    events.next({ name: 'NodesChanged' });
    vi.advanceTimersByTime(1_000);
    vi.useRealTimers();
    await redraw();
    await answer(answers);
  });

  it('keeps the last answer when nodes-control does not answer', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await open(recorded(TAKEN_OVER));
    vi.advanceTimersByTime(15_000);
    await redraw();
    for (const path of ['swarms', 'services', 'orphans', 'nodes']) {
      http.expectOne(`${API}/${path}`).flush(null, { status: 503, statusText: 'Away' });
    }
    await redraw();
    expect(element().querySelectorAll('[data-service]')).toHaveLength(1);
  });

  it("reads again when nodes-control's live stream names a node (nodes-104)", async () => {
    const streams = new FakeLiveStreams();
    streams.readyAtOnce = true;
    TestBed.configureTestingModule({ providers: [streams.provider] });
    await open(recorded(TAKEN_OVER));
    http.expectNone(() => true);
    streams.open('of=nodes')[0].tell({ kind: 'nodes', ids: ['a-node'] });
    await redraw();
    await answer(recorded(ROLLED_BACK));
    expect(text('[data-service] [data-result]')).toBe('Deployment rolled back');
  });

  it('filters swarms to the selected node via ?node= and updates the page title (qits-6098)', async () => {
    const answers = recorded(TAKEN_OVER);
    const [swarm] = answers.swarms as { id: string; nodes: unknown[] }[];
    const [service] = answers.services as { id: string }[];
    const multi = {
      ...answers,
      swarms: [
        swarm,
        { ...swarm, id: 'other', actingManager: { id: 'n', target: 'nas' }, nodes: [] },
      ],
      services: [service, { ...service, id: 'second', swarm: 'other', name: 'dev-second' }],
    };

    await open(multi, '/nodes/-/services?node=nas');
    expect(text('h1')).toBe('Services on nas');
    expect(
      [...element().querySelectorAll('[data-swarm]')].map((b) =>
        b.querySelector('h2')?.textContent?.trim(),
      ),
    ).toEqual(['Swarm of nas']);
    expect(text('[data-service] a')).toBe('dev-second');

    // Switching ?node= to a worker member matches its swarm reactively without refetching.
    await TestBed.inject(Router).navigateByUrl('/nodes/-/services?node=platform');
    await redraw();
    expect(text('h1')).toBe('Services on platform');
    expect(
      [...element().querySelectorAll('[data-swarm]')].map((b) =>
        b.querySelector('h2')?.textContent?.trim(),
      ),
    ).toEqual(['Swarm of laptop']);
    expect(text('[data-service] a')).toBe('dev-example');
  });

  it('shows the swarm empty state for an active swarm node with zero services (qits-6098)', async () => {
    await open(recorded(NO_SERVICES), '/nodes/-/services?node=laptop');
    expect(text('h1')).toBe('Services on laptop');
    expect(text('h2')).toBe('Swarm of laptop');
    expect(text('[data-no-services]')).toBe('The control service runs no service in this swarm.');
    expect(element().textContent).not.toContain('No active Docker swarm is known');
  });

  it('shows only the unreported notice when the selected node is unreported (qits-6098)', async () => {
    const [first, ...others] = nodesGoldenMaster(NODES, 'listNodes') as {
      capabilities: object;
    }[];
    const nas = {
      ...first,
      target: 'nas',
      capabilities: { ...first.capabilities, dockerSwarm: 'manager' },
    };
    await open(
      { ...recorded(NO_SERVICES), nodes: [first, ...others, nas] },
      '/nodes/-/services?node=nas',
    );
    expect(text('h1')).toBe('Services on nas');
    expect(element().querySelectorAll('[data-unreported="nas"]')).toHaveLength(1);
    expect(element().querySelectorAll('[data-swarm]')).toHaveLength(0);
    expect(element().textContent).not.toContain('No active Docker swarm is known');
  });

  it('shows an empty state with a See all services link for an unknown or non-swarm node (qits-6098)', async () => {
    await open(recorded(ROLLED_BACK), '/nodes/-/services?node=spare');
    expect(text('h1')).toBe('Services on spare');
    expect(element().querySelectorAll('[data-swarm]')).toHaveLength(0);
    expect(element().textContent).toContain('No active Docker swarm is known for spare.');
    const link = [...element().querySelectorAll('a')].find(
      (a) => a.textContent?.trim() === 'See all services',
    );
    expect(link?.getAttribute('href')).toBe('/nodes/-/services');
    expect(link?.getAttribute('aria-current')).toBeNull();
  });
});
