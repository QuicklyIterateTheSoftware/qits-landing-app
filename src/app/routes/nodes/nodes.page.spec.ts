import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as nodesClient } from '../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../testing/live-release';
import type { LiveFrame } from '$core/events/live-stream';
import { localMinute } from '$core/nodes/node-maintenance';
import type { NodeEntry, NodeResourcesEntry, SubnetsAnswer } from '$core/nodes/nodes.consumes';
import { DIRECT_FORBIDDEN, READ_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodesPage } from './nodes.page';

const NODES = 'nodes, asked by an admin';
const NONE = 'no nodes, asked by an admin';
const SUGGESTED = 'a suggested direct connection, asked by an admin';
const RESOURCES = 'the resources of nodes, asked by an agent of the platform';
const NO_SWARM = 'a node without a subnet for a swarm, asked by an admin';
const TWO_SWARMS = 'two swarms whose subnets conflict, asked by an admin';
const MIRROR_AGENT = 'a node whose mirror its agent has, asked by an admin';
const MIRROR_RUNNER = 'a node whose mirror the runner of qits-system has, asked by an admin';
const API = '/nodes/api';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('NodesPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NodesPage>;

  let events: Subject<QitsDomainEvent>;
  let streams: FakeLiveStreams;

  beforeEach(() => {
    events = new Subject();
    // Without a stream, as with a nodes-control from before it, the page follows the events.
    streams = new FakeLiveStreams();
    streams.exist = false;
    const named = (names: readonly string[]) =>
      events.pipe(filter((event) => names.includes(event.name)));
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
        provideHeyApiClient(nodesClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: named } },
        streams.provider,
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const button = (label: string, within: ParentNode = element()) => {
    const found = [...within.querySelectorAll('button')].find(
      (each) => each.textContent?.trim() === label,
    );
    if (!found) throw new Error(`no button ${label}`);
    return found;
  };
  const press = async (label: string, within?: ParentNode) => {
    button(label, within).click();
    await redraw();
  };
  const list = (state: string, operation: string) => nodesGoldenMaster<object[]>(state, operation);
  const pair = (key: string) => element().querySelector<HTMLElement>(`[data-link="${key}"]`)!;

  const resources = () => list(RESOURCES, 'listNodeResources') as NodeResourcesEntry[];
  const subnets = (state = NO_SWARM) => nodesGoldenMaster<SubnetsAnswer>(state, 'listSubnets');
  const mirrors = (state = MIRROR_AGENT) => list(state, 'listMirrors');
  const mirrorRow = (node: string) =>
    element()
      .querySelector(`[data-node-row="${node}"] [data-node-mirror]`)
      ?.textContent?.replace(/\s+/g, ' ')
      .trim();
  const swarmSubnet = (node: string) =>
    element()
      .querySelector(`[data-node-row="${node}"] app-node-swarm-subnet`)
      ?.textContent?.replace(/\s+/g, ' ')
      .trim();
  const conflictOf = (node: string) =>
    element().querySelector<HTMLElement>(`[data-node="${node}"] [data-conflict]`);
  const card = (node: string) =>
    element().querySelector<HTMLElement>(`[data-node="${node}"] [data-cpu]`)!;
  const row = (node: string) =>
    element().querySelector(`[data-node-row="${node}"]`)!.textContent!.replace(/\s+/g, ' ');

  /** Answers one round of the page's reads. */
  async function answer(suggestions = NODES, nodes = list(NODES, 'listNodes')) {
    http.expectOne(`${API}/nodes`).flush(nodes);
    http.expectOne(`${API}/direct-connections`).flush(list(NODES, 'listDirectConnections'));
    http
      .expectOne(`${API}/suggestions`)
      .flush(list(suggestions === NODES ? NONE : suggestions, 'listSuggestions'));
    await redraw();
    http.expectOne(`${API}/nodes/laptop/paths`).flush(list(NODES, 'listNodePaths'));
    // The gateway has reported no path of its own.
    http.expectOne(`${API}/nodes/platform/paths`).flush([]);
    await redraw();
  }

  async function open(
    suggestions?: string,
    nodes?: object[],
    values: object[] = resources(),
    used: object = subnets(),
    mirrorList: object[] = mirrors(),
  ) {
    fixture = TestBed.createComponent(NodesPage);
    fixture.detectChanges();
    await settle();
    http.expectOne(`${API}/resources`).flush(values);
    http.expectOne(`${API}/subnets`).flush(used);
    http.expectOne(`${API}/mirrors`).flush(mirrorList);
    await answer(suggestions, nodes);
  }

  it('marks a node in maintenance in the graph and the list, with its end and reason (qits-5349)', async () => {
    const inMaintenance = (
      list(NODES, 'listNodes') as (NodeEntry & { maintenance: object | null })[]
    ).map((node) =>
      node.target === 'laptop'
        ? { ...node, maintenance: { until: '2026-12-29T18:00:00Z', reason: 'kernel upgrade' } }
        : node,
    );
    await open(undefined, inMaintenance);
    const said = `in maintenance until ${localMinute('2026-12-29T18:00:00Z')} (kernel upgrade)`;
    const marks = [...element().querySelectorAll<HTMLElement>('ui-node-graph [data-maintenance]')];
    expect(marks.map((mark) => mark.closest('[data-node]')!.getAttribute('data-node'))).toEqual([
      'laptop',
    ]);
    expect(marks[0].getAttribute('aria-label')).toBe(`laptop is ${said}`);
    expect(row('laptop')).toContain(said);
    expect(row('platform')).not.toContain('maintenance');
    // It ends: the event reads the nodes again.
    events.next({ name: 'NodesChanged' } as QitsDomainEvent);
    await vi.waitFor(async () => {
      await redraw();
      http.expectOne(`${API}/nodes`).flush(list(NODES, 'listNodes'));
    }, 4000);
    http.expectOne(`${API}/subnets`).flush(subnets());
    http.match(() => true).forEach((read) => read.flush([]));
    await redraw();
    expect(element().querySelector('[data-maintenance]')).toBeNull();
  });

  it('says in the list which node gets no new containers, since when and why (nodes-145)', async () => {
    const { health } = nodesGoldenMaster<NodeEntry>(
      'a node whose health check fails, asked by an admin',
      'getNode',
    );
    const nodes = (list(NODES, 'listNodes') as NodeEntry[]).map((node) =>
      node.target === 'laptop' ? { ...node, health } : node,
    );
    await open(undefined, nodes);
    expect(row('laptop')).toContain(
      `no new containers since ${localMinute(health!.since)}: ${health!.reason}`,
    );
    expect(row('platform')).not.toContain('no new containers');
  });

  it('lists the nodes, the pair with why its direct connection fails, and who has not joined', async () => {
    await open();
    const rows = [...element().querySelectorAll('[data-node-row]')];
    expect(rows.map((row) => row.getAttribute('data-node-row'))).toEqual([
      'platform',
      'laptop',
      'spare',
    ]);
    expect(rows[0].textContent).toContain('gateway');
    expect(rows[0].textContent).toContain('100.97.0.1');
    expect(rows[1].querySelector('a')?.getAttribute('href')).toBe('/nodes/laptop');
    const row = pair('laptop platform');
    expect(row.textContent).toContain('broken');
    expect(row.querySelector('[data-problem]')?.textContent).toContain(
      'no answer from 192.168.1.5:27812',
    );
  });

  it('shows the CPU, memory and fullest file system of each joined node', async () => {
    await open();
    expect(row('laptop')).toContain('CPU 12.5% of 4 cores');
    expect(row('laptop')).toContain('Memory 2.76 GiB of 7.76 GiB (36%)');
    expect(row('laptop')).toContain('Storage/ 42%, 92.0 GiB of 233 GiB');
    expect(row('laptop')).not.toContain('Out of date');
    // platform's agent has measured its CPU only once, and that is two minutes ago.
    expect(row('platform')).toContain('CPU not known, 4 cores');
    expect(row('platform')).toContain('Out of date, received 2m ago');
    expect(row('spare')).not.toMatch(/CPU|Memory|Storage/);
    expect(card('laptop').getAttribute('aria-label')).toBe('CPU utilization: 12.5%');
    expect(card('laptop').textContent?.trim()).toBe('13%');
    expect(card('platform').getAttribute('aria-label')).toBe('CPU utilization: not known');
    expect(card('platform').textContent?.trim()).toBe('–');
    expect(element().textContent).not.toMatch(/(^|\D)0%/);
  });

  it('shows a real 0%, and says when nothing was received', async () => {
    const [laptop, platform, spare] = resources();
    await open(NODES, undefined, [
      { ...laptop, cpu: { cores: 4, busyPercent: 0 } },
      { ...spare, target: platform.target },
    ]);
    expect(row('laptop')).toContain('CPU 0% of 4 cores');
    expect(card('laptop').textContent?.trim()).toBe('0%');
    expect(row('platform')).toContain('Memory, CPU and storage: nothing received yet');
  });

  it.each([
    [500, 'Memory, CPU and storage could not be read.'],
    [403, `Memory, CPU and storage could not be read. ${READ_FORBIDDEN}`],
  ])('keeps the rest of the page when the values answer %i', async (status, said) => {
    fixture = TestBed.createComponent(NodesPage);
    fixture.detectChanges();
    await settle();
    http.expectOne(`${API}/resources`).flush(null, { status, statusText: 'Refused' });
    http.expectOne(`${API}/subnets`).flush(subnets());
    http.expectOne(`${API}/mirrors`).flush(mirrors());
    await answer();
    expect(element().querySelector('[data-resources-problem]')?.textContent?.trim()).toBe(said);
    expect(row('laptop')).toContain('Memory, CPU and storage: not known');
    expect(card('laptop').textContent?.trim()).toBe('–');
    expect(pair('laptop platform').textContent).toContain('broken');
  });

  it('shows the subnet of each joined node’s swarm, a dash until it is read', async () => {
    fixture = TestBed.createComponent(NodesPage);
    fixture.detectChanges();
    await settle();
    http.expectOne(`${API}/resources`).flush(resources());
    http.expectOne(`${API}/mirrors`).flush(mirrors());
    await answer();
    expect(swarmSubnet('laptop')).toBe('Swarm subnet–');
    http.expectOne(`${API}/subnets`).flush(subnets());
    await redraw();
    expect(swarmSubnet('platform')).toBe('Swarm subnet10.0.0.0/8');
    expect(swarmSubnet('laptop')).toBe('Swarm subnetno swarm');
    expect(swarmSubnet('spare')).toBeUndefined();
    expect(element().querySelector('[data-conflict]')).toBeNull();
    expect(element().textContent).not.toContain('subnet conflict');
  });

  it('marks both nodes of a conflict in the list and in the graph, in words', async () => {
    await open(NODES, undefined, resources(), subnets(TWO_SWARMS));
    const words =
      '10.0.0.0/8 of the swarm of laptop overlaps with 10.0.0.0/8 of the swarm of platform';
    for (const node of ['laptop', 'platform']) {
      expect(swarmSubnet(node)).toBe(`Swarm subnet10.0.0.0/8subnet conflict ${words}`);
      expect(conflictOf(node)?.textContent?.trim()).toBe('subnet conflict');
      expect(conflictOf(node)?.getAttribute('aria-label')).toBe(`Subnet conflict: ${words}`);
      const drawn = conflictOf(node)!.closest('[data-node]')!;
      expect(drawn.getAttribute('title')).toBe(`Subnet conflict: ${words}`);
      expect(drawn.classList).toContain('border-danger');
    }
  });

  it('names every conflict of a node, one line each, and marks no other node', async () => {
    const recorded = subnets(TWO_SWARMS);
    const [{ first }] = recorded.conflicts;
    // Derived: laptop's swarm also overlaps with a VPN, which has no node; and platform with nobody.
    const vpn = { kind: 'vpn', subnet: '100.97.0.0/24', name: 'nodes', nodes: [] };
    await open(NODES, undefined, resources(), {
      ...recorded,
      conflicts: [
        { first, second: vpn },
        { first, second: { ...vpn, subnet: '100.96.0.0/24' } },
      ],
    });
    const lines = element().querySelectorAll('[data-node-row="laptop"] [data-conflict]');
    expect([...lines].map((line) => line.textContent?.trim())).toEqual([
      '10.0.0.0/8 of the swarm of laptop overlaps with 100.97.0.0/24 of the VPN nodes',
      '10.0.0.0/8 of the swarm of laptop overlaps with 100.96.0.0/24 of the VPN nodes',
    ]);
    expect(conflictOf('laptop')?.getAttribute('aria-label')).toContain('100.96.0.0/24');
    expect(conflictOf('platform')).toBeNull();
    expect(swarmSubnet('platform')).toBe('Swarm subnet10.0.0.0/8');
  });

  it.each([
    [500, 'The subnets could not be read.'],
    [403, `The subnets could not be read. ${READ_FORBIDDEN}`],
  ])('keeps the rest of the page when the subnets answer %i', async (status, said) => {
    fixture = TestBed.createComponent(NodesPage);
    fixture.detectChanges();
    await settle();
    http.expectOne(`${API}/resources`).flush(resources());
    http.expectOne(`${API}/subnets`).flush(null, { status, statusText: 'Refused' });
    http.expectOne(`${API}/mirrors`).flush(mirrors());
    await answer();
    expect(element().querySelector('[data-subnets-problem]')?.textContent?.trim()).toBe(said);
    expect(swarmSubnet('laptop')).toBe('Swarm subnetnot known');
    expect(row('laptop')).toContain('CPU 12.5% of 4 cores');
    expect(pair('laptop platform').textContent).toContain('broken');
  });

  it('reads the values again on Refresh, and keeps the cards and what has the focus', async () => {
    await open();
    const link = element().querySelector<HTMLElement>('[data-node="laptop"] a')!;
    document.body.append(element());
    link.focus();
    await press('Refresh');
    const [laptop, ...others] = resources();
    http
      .expectOne(`${API}/resources`)
      .flush([{ ...laptop, cpu: { cores: 4, busyPercent: 99.6 } }, ...others]);
    http.expectOne(`${API}/subnets`).flush(subnets(TWO_SWARMS));
    http.expectOne(`${API}/mirrors`).flush(mirrors(MIRROR_RUNNER));
    await answer();
    expect(card('laptop').textContent?.trim()).toBe('100%');
    expect(swarmSubnet('laptop')).toContain('10.0.0.0/8');
    expect(mirrorRow('laptop')).toBe('Mirrorrunner, serves');
    expect(document.activeElement).toBe(link);
    expect(link.isConnected).toBe(true);
  });

  it('says how to add the first node when none has joined', async () => {
    fixture = TestBed.createComponent(NodesPage);
    fixture.detectChanges();
    await settle();
    http.expectOne(`${API}/nodes`).flush(list(NONE, 'listNodes'));
    http.expectOne(`${API}/resources`).flush([]);
    http.expectOne(`${API}/subnets`).flush(subnets(NONE));
    http.expectOne(`${API}/mirrors`).flush([]);
    http.expectOne(`${API}/direct-connections`).flush(list(NONE, 'listDirectConnections'));
    http.expectOne(`${API}/suggestions`).flush(list(NONE, 'listSuggestions'));
    await redraw();
    const empty = element().querySelector('[data-no-nodes]')!;
    expect(empty.textContent).toContain('No node has joined yet');
    expect(empty.querySelector('a')?.getAttribute('href')).toBe('/nodes/-/add');
  });

  it('names the roles that may read when the caller may not', async () => {
    fixture = TestBed.createComponent(NodesPage);
    fixture.detectChanges();
    await settle();
    for (const read of [
      'nodes',
      'resources',
      'subnets',
      'mirrors',
      'direct-connections',
      'suggestions',
    ]) {
      http.expectOne(`${API}/${read}`).flush(null, { status: 403, statusText: 'Forbidden' });
    }
    await redraw();
    expect(element().querySelector('[role="alert"]')?.textContent?.trim()).toBe(READ_FORBIDDEN);
  });

  it('changes a direct connection: the reported addresses, another port, and reads again', async () => {
    await open();
    await press('Change', pair('laptop platform'));
    const dialog = element().querySelector('dialog')!;
    const select = (name: string) => dialog.querySelector<HTMLSelectElement>(`[name="${name}"]`)!;
    expect(select('from').value).toBe('laptop');
    expect(select('to').value).toBe('platform');
    expect(select('address').value).toBe('192.168.1.5');
    expect(select('address').textContent).toContain('eth0, local network');
    const port = dialog.querySelector<HTMLInputElement>('[name="port"]')!;
    port.value = '27813';
    port.dispatchEvent(new Event('input'));
    await press('Connect', dialog);
    const put = http.expectOne(`${API}/direct-connections/laptop/platform`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ address: '192.168.1.5', port: 27813 });
    put.flush(nodesGoldenMaster(NODES, 'putDirectConnection'));
    await redraw();
    http.expectOne(`${API}/nodes/laptop/paths`).flush(list(NODES, 'listNodePaths'));
    http.expectOne(`${API}/nodes/platform/paths`).flush([]);
    http.expectOne(`${API}/nodes`).flush(list(NODES, 'listNodes'));
    http.expectOne(`${API}/direct-connections`).flush(list(NODES, 'listDirectConnections'));
    http.expectOne(`${API}/suggestions`).flush(list(NONE, 'listSuggestions'));
    await redraw();
    expect(element().querySelector('dialog')).toBeNull();
  });

  it('swaps the two when the called node is chosen as the caller, and keeps the dialog on a refusal', async () => {
    await open();
    await press('Connect two nodes directly');
    const dialog = element().querySelector('dialog')!;
    const from = dialog.querySelector<HTMLSelectElement>('[name="from"]')!;
    expect(from.value).toBe('laptop');
    from.value = 'platform';
    from.dispatchEvent(new Event('change'));
    await redraw();
    expect(dialog.querySelector<HTMLSelectElement>('[name="to"]')!.value).toBe('laptop');
    await press('Connect', dialog);
    const put = http.expectOne(`${API}/direct-connections/platform/laptop`);
    expect(put.request.body).toEqual({ address: '192.168.1.20' });
    put.flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(dialog.querySelector('[role="alert"]')?.textContent?.trim()).toBe(DIRECT_FORBIDDEN);
    await press('Cancel', dialog);
  });

  it('keeps what is chosen in the dialog when the nodes are read again', async () => {
    // The recording's nodes, platform with a second address.
    const nodes = list(NODES, 'listNodes') as NodeEntry[];
    const second = nodes.map((node) => {
      const [first] = node.report?.addresses ?? [];
      return node.target === 'platform'
        ? {
            ...node,
            report: { ...node.report, addresses: [first, { ...first, address: '10.0.0.5' }] },
          }
        : node;
    });
    await open(NODES, second);
    await press('Change', pair('laptop platform'));
    const dialog = element().querySelector('dialog')!;
    const address = dialog.querySelector<HTMLSelectElement>('[name="address"]')!;
    const other = '10.0.0.5';
    address.value = other;
    address.dispatchEvent(new Event('change'));
    const port = dialog.querySelector<HTMLInputElement>('[name="port"]')!;
    port.value = '27813';
    port.dispatchEvent(new Event('input'));
    events.next({ name: 'NodesChanged' } as QitsDomainEvent);
    await vi.waitFor(async () => {
      await redraw();
      http.expectOne(`${API}/nodes`).flush(second);
    }, 4000);
    http.expectOne(`${API}/subnets`).flush(subnets());
    http.match(() => true).forEach((read) => read.flush([]));
    await redraw();
    expect(address.value).toBe(other);
    await press('Connect', dialog);
    const put = http.expectOne(`${API}/direct-connections/laptop/platform`);
    expect(put.request.body).toEqual({ address: other, port: 27813 });
    put.flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
  });

  it('deletes a direct connection only when asked twice', async () => {
    await open();
    await press('Delete', pair('laptop platform'));
    await press('Really delete?', pair('laptop platform'));
    const gone = http.expectOne(`${API}/direct-connections/laptop/platform`);
    expect(gone.request.method).toBe('DELETE');
    gone.flush(null, { status: 204, statusText: 'No Content' });
    await redraw();
    http.expectOne(`${API}/nodes/laptop/paths`).flush([]);
    http.expectOne(`${API}/nodes/platform/paths`).flush([]);
    http.expectOne(`${API}/nodes`).flush(list(NODES, 'listNodes'));
    http.expectOne(`${API}/direct-connections`).flush([]);
    http.expectOne(`${API}/suggestions`).flush([]);
    await redraw();
    expect(pair('laptop platform')).toBeNull();
    expect(element().textContent).toContain('No node has reported a path to another yet.');
  });

  describe('with the live stream of nodes-control (nodes-104)', () => {
    afterEach(() => vi.useRealTimers());

    /** Sends the event, and lets the time pass in which its burst is held. */
    const nodesChanged = async () => {
      vi.useFakeTimers();
      events.next({ name: 'NodesChanged' } as QitsDomainEvent);
      await vi.advanceTimersByTimeAsync(5_000);
      vi.useRealTimers();
      await redraw();
    };
    /** Opens the page, whose stream says `first` before the page reads. */
    async function openLive(...first: readonly LiveFrame[]) {
      streams.exist = true;
      fixture = TestBed.createComponent(NodesPage);
      fixture.detectChanges();
      await settle();
      http.expectNone(() => true);
      streams.open()[0].tell(...first);
      await settle();
      await answerAll();
    }
    async function answerAll() {
      http.expectOne(`${API}/resources`).flush(resources());
      http.expectOne(`${API}/subnets`).flush(subnets());
      http.expectOne(`${API}/mirrors`).flush(mirrors());
      http.expectOne(`${API}/nodes`).flush(list(NODES, 'listNodes'));
      http.expectOne(`${API}/direct-connections`).flush(list(NODES, 'listDirectConnections'));
      http.expectOne(`${API}/suggestions`).flush(list(NONE, 'listSuggestions'));
      await redraw();
      http.expectOne(`${API}/nodes/laptop/paths`).flush(list(NODES, 'listNodePaths'));
      http.expectOne(`${API}/nodes/platform/paths`).flush([]);
      await redraw();
    }

    it('reads everything again when it names a node, over one connection, and passes over the events', async () => {
      await openLive({ kind: 'ready' });
      expect(streams.opened).toHaveLength(1);
      expect(streams.opened[0].url).toMatch(/\/nodes\/api\/live\?of=nodes$/);
      await nodesChanged();
      http.expectNone(() => true);
      // The id may be of any node: a removed one is missing among them.
      streams.open()[0].tell({ kind: 'nodes', ids: ['some-node'] });
      await redraw();
      await answerAll();
    });

    it('reads everything again once the stream is back', async () => {
      await openLive({ kind: 'ready' });
      streams.reconnect('of=nodes');
      await redraw();
      await answerAll();
    });

    it('follows the events when an older nodes-control sends its other stream', async () => {
      await openLive({ kind: 'container', id: 'c', row: {} }, { kind: 'ready' });
      expect(streams.open()).toHaveLength(0);
      await nodesChanged();
      await answerAll();
    });
  });

  it('reads everything again when nodes-control says that nodes changed', async () => {
    await open();
    expect(pair('laptop platform')).not.toBeNull();
    // laptop was removed: the list has it no longer as joined, and its paths are gone.
    events.next({
      name: 'NodesChanged',
      payload: JSON.stringify({ nodes: [{ nodeId: 'laptop', changes: ['removed'] }] }),
    } as QitsDomainEvent);
    await vi.waitFor(async () => {
      await redraw();
      http
        .expectOne(`${API}/nodes`)
        .flush(
          list(NODES, 'listNodes').map((node) =>
            'target' in node && node.target === 'laptop' ? { ...node, joinedAt: null } : node,
          ),
        );
    }, 4000);
    http.expectOne(`${API}/resources`).flush(resources());
    http.expectOne(`${API}/subnets`).flush(subnets());
    http.expectOne(`${API}/mirrors`).flush(mirrors());
    http.expectOne(`${API}/direct-connections`).flush([]);
    http.expectOne(`${API}/suggestions`).flush([]);
    // Its old paths answer late, or never: they are not shown any more.
    http.expectOne(`${API}/nodes/laptop/paths`).flush(list(NODES, 'listNodePaths'));
    http.expectOne(`${API}/nodes/platform/paths`).flush([]);
    await redraw();
    expect(pair('laptop platform')).toBeNull();
    expect(element().textContent).toContain('No node has reported a path to another yet.');
  });

  it.each([
    ['Accept', 'accept', 'acceptSuggestion'],
    ['Dismiss', 'dismiss', 'dismissSuggestion'],
  ])('%s decides on a suggestion', async (label, door, operation) => {
    await open(SUGGESTED);
    const row = pair('laptop nas');
    expect(row.querySelector('[data-suggestion]')?.textContent).toContain(
      'laptop can call nas directly at 192.168.1.5:27812.',
    );
    await press(label, row);
    http
      .expectOne(`${API}/suggestions/00000000-0000-4000-8000-000000000001/${door}`)
      .flush(nodesGoldenMaster(SUGGESTED, operation));
    await redraw();
    http.expectOne(`${API}/nodes/laptop/paths`).flush([]);
    http.expectOne(`${API}/nodes/platform/paths`).flush([]);
    http.expectOne(`${API}/nodes`).flush(list(NODES, 'listNodes'));
    http.expectOne(`${API}/direct-connections`).flush([]);
    http.expectOne(`${API}/suggestions`).flush([]);
    await redraw();
    expect(pair('laptop nas')).toBeNull();
  });

  it('shows who runs each joined node’s mirror and whether it serves (qits-5792)', async () => {
    await open();
    expect(mirrorRow('laptop')).toBe('Mirroragent, serves');
    expect(mirrorRow('platform')).toBe('Mirrorrunner, not reported');
    expect(mirrorRow('spare')).toBeUndefined();
  });

  it.each([
    [500, 'The mirrors could not be read.'],
    [403, `The mirrors could not be read. ${READ_FORBIDDEN}`],
  ])('keeps the rest of the page when the mirrors answer %i', async (status, said) => {
    fixture = TestBed.createComponent(NodesPage);
    fixture.detectChanges();
    await settle();
    http.expectOne(`${API}/resources`).flush(resources());
    http.expectOne(`${API}/subnets`).flush(subnets());
    http.expectOne(`${API}/mirrors`).flush(null, { status, statusText: 'Refused' });
    await answer();
    expect(element().querySelector('[data-mirrors-problem]')?.textContent?.trim()).toBe(said);
    expect(mirrorRow('laptop')).toBe('Mirrornot known');
    expect(row('laptop')).toContain('CPU 12.5% of 4 cores');
  });

  it('shows public-endpoint nodes in their own section with type badge and enrollment status (qits-5995)', async () => {
    const peInvite = nodesGoldenMaster<{ node: object }>(
      'a signed public-ingress release, asked by an admin',
      'createPublicEndpoint',
    );
    const allNodes = [...list(NODES, 'listNodes'), peInvite.node];
    fixture = TestBed.createComponent(NodesPage);
    fixture.detectChanges();
    await settle();
    http.expectOne(`${API}/resources`).flush(resources());
    http.expectOne(`${API}/subnets`).flush(subnets());
    http.expectOne(`${API}/mirrors`).flush(mirrors());
    http.expectOne(`${API}/nodes`).flush(allNodes);
    http.expectOne(`${API}/direct-connections`).flush(list(NODES, 'listDirectConnections'));
    http.expectOne(`${API}/suggestions`).flush(list(NONE, 'listSuggestions'));
    await redraw();
    http.expectOne(`${API}/nodes/laptop/paths`).flush(list(NODES, 'listNodePaths'));
    http.expectOne(`${API}/nodes/platform/paths`).flush([]);
    await redraw();

    const peSection = element().querySelector('[data-public-endpoints]')!;
    expect(peSection).not.toBeNull();
    expect(peSection.textContent).toContain('edge-eu');
    expect(peSection.textContent).toContain('public-endpoint');
    expect(peSection.textContent).toContain('203.0.113.10');
    expect(peSection.textContent).toContain('awaiting enrollment');
    // Not in WireGuard graph or Not joined yet
    expect(element().querySelector('[data-node="edge-eu"]')).toBeNull();
    expect(element().querySelector('ul[aria-label="Not joined yet"]')?.textContent).not.toContain(
      'edge-eu',
    );
  });
});
