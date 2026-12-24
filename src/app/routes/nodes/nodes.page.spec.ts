import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as nodesClient } from '../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../testing/golden-masters';
import type { NodeEntry } from '$core/nodes/nodes.consumes';
import { DIRECT_FORBIDDEN, READ_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodesPage } from './nodes.page';

const NODES = 'nodes, asked by an admin';
const NONE = 'no nodes, asked by an admin';
const SUGGESTED = 'a suggested direct connection, asked by an admin';
const API = '/nodes/api';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('NodesPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NodesPage>;

  let events: Subject<QitsDomainEvent>;

  beforeEach(() => {
    events = new Subject();
    const named = (names: readonly string[]) =>
      events.pipe(filter((event) => names.includes(event.name)));
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
        provideHeyApiClient(nodesClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: named } },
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

  async function open(suggestions?: string, nodes?: object[]) {
    fixture = TestBed.createComponent(NodesPage);
    fixture.detectChanges();
    await settle();
    await answer(suggestions, nodes);
  }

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

  it('says how to add the first node when none has joined', async () => {
    fixture = TestBed.createComponent(NodesPage);
    fixture.detectChanges();
    await settle();
    http.expectOne(`${API}/nodes`).flush(list(NONE, 'listNodes'));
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
    for (const read of ['nodes', 'direct-connections', 'suggestions']) {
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
});
