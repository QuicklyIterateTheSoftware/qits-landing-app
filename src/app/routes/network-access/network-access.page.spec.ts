import {
  HttpErrorResponse,
  type HttpRequest,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import {
  createComponent,
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
} from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { catchError, filter, Subject, throwError, timeout } from 'rxjs';
import { client as networkAccessClient } from '../../api/network-access/client.gen';
import { provideHeyApiClient } from '../../api/network-access/client/client.gen';
import { client as nodesClient } from '../../api/nodes/client.gen';
import { client as idpClient } from '../../api/idp/client.gen';
import { qrDrawing } from '$ui/components/qr-code/qr-code';
import { ANDROID_APP_FETCH } from '$core/network-access/android-app';
import { DomainPlatformOrigins, PlatformOrigins } from '$core/platform/platform-origins';
import { WIREGUARD_KEYS, type WireGuardKeyMaker } from '$core/network-access/wireguard-keys';
import { ME, provideSignedInAs, SUBJECTS_URL } from '../../../testing/adhoc';
import { networkAccessGoldenMaster, nodesGoldenMaster } from '../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../testing/live-release';
import {
  FIXED_WIREGUARD_KEYS,
  fixedWireGuardKeys,
  noX25519,
} from '../../../testing/wireguard-keys';
import { CONNECT_COMMAND, NetworkAccessPage, NO_X25519, PAC_URL } from './network-access.page';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const DEVICE = 'a device peer behind an announced private edge';
const NODE = 'a joined node';
const EDGE = 'an announced private edge';

const PEERS = '/network-access/api/peers';
const NODES = '/network-access/api/nodes';
const PRIVATE_EDGE = '/network-access/api/private-edge';
const DEVICES = '/nodes/api/devices';
const ENTRANCE = '/nodes/api/device-entrance';

/** nodes-control's recorded states: the entrance on, and off as it is until it is opened. */
const OPEN = 'an entrance for devices, asked by the person';
const CLOSED = 'a person without devices, asked by the person';
const REMOVED = 'a device that was removed, asked by the person';

/** The recorded device's id, the same in both networks' recordings. */
const ID = '00000000-0000-4000-8000-000000000001';

/** The new network's recorded device, in use. */
const entry = (extra: object = {}) => ({
  ...nodesGoldenMaster<object>(OPEN, 'removeDevice'),
  removedAt: null,
  ...extra,
});

/**
 * The peers list as recorded (one ACTIVE device), with the recorded node's own peer appended, as
 * `getNodes` in "a joined node" records it, so the table holds a device and a node.
 */
function deviceAndNode() {
  const nodes = networkAccessGoldenMaster<{ peer: { id: string } }[]>(NODE, 'getNodes');
  const node = { ...nodes[0].peer, id: '00000000-0000-4000-8000-000000000003' };
  const answer = networkAccessGoldenMaster<object[]>(DEVICE, 'getPeers');
  return {
    peers: [...answer, node],
    // The node's peer id moved with it, so the nodes answer names it too.
    nodes: [{ ...nodes[0], peer: node }],
  };
}

describe('NetworkAccessPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NetworkAccessPage>;
  /** Every request the page made, as sent: Add device's checks look for the private key in them. */
  let sent: HttpRequest<unknown>[];
  let events: Subject<QitsDomainEvent>;
  let streams: FakeLiveStreams;
  /** Whether a request that gets no answer ends at its time limit. */
  let hangs: boolean;
  /** What `WIREGUARD_KEYS` makes: the fixed pair, unless a test says otherwise. */
  let makeKeys: WireGuardKeyMaker;
  /** What qits-artifacts' `latest.json` answers; the 404 of a store with no APK yet. */
  let latest: () => Response;
  let latestRequests: string[];
  /** Each read's `credentials`: the session cookie must go with it. */
  let latestCredentials: (RequestCredentials | undefined)[];

  beforeEach(() => {
    sent = [];
    events = new Subject();
    // Without a stream, as with a nodes-control from before it, the page follows the events.
    streams = new FakeLiveStreams();
    streams.exist = false;
    hangs = false;
    makeKeys = fixedWireGuardKeys;
    latest = () => new Response('not found', { status: 404 });
    latestRequests = [];
    latestCredentials = [];
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(
          withInterceptors([
            (request, next) => {
              sent.push(request);
              // A browser ends a request after its time limit; here 100 times sooner.
              return request.timeout && hangs
                ? next(request).pipe(
                    timeout(request.timeout / 100),
                    catchError(() => throwError(() => new HttpErrorResponse({ status: 0 }))),
                  )
                : next(request);
            },
          ]),
        ),
        provideHttpClientTesting(),
        provideHeyApiClient(networkAccessClient),
        provideHeyApiClient(idpClient),
        provideHeyApiClient(nodesClient),
        ...provideSignedInAs(),
        {
          provide: QITS_DOMAIN_EVENTS,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name))),
          },
        },
        streams.provider,
        { provide: WIREGUARD_KEYS, useValue: () => makeKeys() },
        { provide: PlatformOrigins, useValue: new DomainPlatformOrigins('qits.example.test') },
        {
          provide: ANDROID_APP_FETCH,
          useValue: async (input: RequestInfo | URL, init?: RequestInit) => {
            latestRequests.push(String(input));
            latestCredentials.push(init?.credentials);
            return latest();
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  // Not `whenStable()`: a resource whose request waits for the spec's answer is a pending task, so
  // stability never comes while one is open (qits-2146). A few turns let the requests be built.
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const button = (label: string, within: ParentNode = element()) =>
    Array.from(within.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
  const rows = () => Array.from(element().querySelectorAll('tbody tr'));
  const devices = () => Array.from(element().querySelectorAll('[data-device]'));
  /** An element's text with single spaces. */
  const text = (within: Element | null | undefined) =>
    (within?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const busy = () => element().querySelector('ui-spinner')?.getAttribute('aria-busy') === 'true';
  const chips = (within: Element) => Array.from(within.querySelectorAll('ui-chip')).map(text);

  interface Answers {
    readonly entrance?: 'open' | 'closed' | 'failed' | object;
    /** The new network's devices; null when it does not answer. */
    readonly entries?: readonly object[] | null;
    /** The old VPN's peers instead of the recorded two; a number refuses with that status. */
    readonly peers?: readonly object[] | number;
  }

  /** Answers the reads of both networks' devices, as after a change too. */
  function answerDevices({ entries = [] }: Answers = {}) {
    const request = http.expectOne(`${DEVICES}?removed=true`);
    if (entries) request.flush({ devices: entries });
    else request.flush(null, { status: 502, statusText: 'Bad Gateway' });
  }

  async function render(edge: 'recorded' | 404 = 'recorded', answers: Answers = {}) {
    fixture = TestBed.createComponent(NetworkAccessPage);
    fixture.detectChanges();
    await settle();
    const { peers, nodes } = deviceAndNode();
    const list = http.expectOne(PEERS);
    if (typeof answers.peers === 'number') {
      list.flush(null, { status: answers.peers, statusText: 'Refused' });
    } else list.flush(answers.peers ?? peers);
    answerDevices(answers);
    const { entrance = 'closed' } = answers;
    const read = http.expectOne(ENTRANCE);
    if (entrance === 'failed') read.flush(null, { status: 502, statusText: 'Bad Gateway' });
    else if (typeof entrance === 'object') read.flush(entrance);
    else {
      read.flush(nodesGoldenMaster(entrance === 'open' ? OPEN : CLOSED, 'getDeviceEntrance'));
    }
    http.expectOne(NODES).flush(nodes);
    const request = http.expectOne(PRIVATE_EDGE);
    if (edge === 404) request.flush(null, { status: 404, statusText: 'Not Found' });
    else request.flush(networkAccessGoldenMaster(EDGE, 'getPrivateEdge'));
    await redraw();
    // The usernames, once a device of somebody else shows.
    for (const names of http.match(SUBJECTS_URL)) {
      names.flush([{ subject: 'operator', username: 'alex' }]);
    }
    await redraw();
  }

  /** Presses Remove and then Remove it on a device, the first by default. */
  async function remove(row = 0) {
    button('Remove', devices()[row])?.click();
    await redraw();
    button('Remove it', devices()[row])?.click();
    await redraw();
  }

  it('offers no token of qits-onboarding (qits-5480)', async () => {
    await render();
    expect(element().textContent).not.toMatch(/onboarding|device token/i);
    expect(element().querySelector('a[href*="onboarding"]')).toBeNull();
  });

  it('lists the devices, and the machines of the platform by themselves', async () => {
    await render();
    expect(devices()).toHaveLength(1);
    expect(text(devices()[0])).toContain('laptop');
    expect(text(devices()[0])).toContain('Owner: alex');
    expect(text(devices()[0])).toContain('Address: 100.96.0.10');
    expect(text(devices()[0])).toContain('Added: 2026-01-01 00:00 UTC');
    expect(button('Download WireGuard config', devices()[0])).toBeTruthy();
    expect(button('Remove', devices()[0])).toBeTruthy();
    const [node] = rows();
    expect(rows()).toHaveLength(1);
    expect(text(node)).toContain('node-a');
    expect(button('Revoke', node)).toBeTruthy();
    expect(button('Remove', node)).toBeUndefined();
  });

  it('asks for a download again only for a config a person made (qits-3503)', async () => {
    const [recorded] = networkAccessGoldenMaster<Record<string, unknown>[]>(DEVICE, 'getPeers');
    const stale = { ...recorded, configCurrent: false };
    await render('recorded', {
      peers: [
        { ...stale, id: 'a', name: 'phone', management: 'MANUAL' },
        { ...stale, id: 'b', name: 'desk', management: 'CLI' },
        { ...stale, id: 'd', name: 'pixel', management: 'CLIENT' },
      ],
    });
    const hints = devices().map((device) => text(device.querySelector('[data-device-hint]')));
    const client =
      'Its config is not current. The qits client on that device brings it up to date.';
    expect(hints).toEqual([
      'Its config is not current. Download the config again.',
      client,
      client,
    ]);
    // Only a config a person made is offered: the CLI and the app fetch their own.
    expect(devices().map((device) => !!button('Download WireGuard config', device))).toEqual([
      true,
      false,
      false,
    ]);
  });

  describe('while the new network takes no devices (qits-5348)', () => {
    it('says that the entrance could not be read only after a try', async () => {
      // As on the server, where nothing is read.
      const server = createEnvironmentInjector(
        [{ provide: PLATFORM_ID, useValue: 'server' }],
        TestBed.inject(EnvironmentInjector),
      );
      const page = createComponent(NetworkAccessPage, { environmentInjector: server });
      page.changeDetectorRef.detectChanges();
      const host = page.location.nativeElement as HTMLElement;
      expect(text(host.querySelector('[data-add-blocked]'))).toBe(
        'Reading where a new device connects…',
      );
      page.destroy();
    });

    it('marks no device with a network', async () => {
      await render();
      expect(element().textContent).not.toMatch(/old VPN|Last seen|own DNS/);
      expect(chips(devices()[0])).toEqual([]);
    });

    const CLOSED_TEXT = 'No new device can connect now: the entrance for devices is closed.';
    const OPENS = 'An admin opens it with qits devices entrance set --node <name>.';
    it.each([
      ['off', {}, `${CLOSED_TEXT} ${OPENS}`],
      [
        'off, as its node went',
        { problem: 'box was removed' },
        `${CLOSED_TEXT} Why: box was removed. ${OPENS}`,
      ],
      [
        'on a node that is not fit',
        { node: { target: 'box' }, problem: 'box has no public address' },
        'No new device can connect now: the node of the entrance for devices is not ready. Why: box has no public address.',
      ],
    ])(
      'adds no device while the entrance is %s, not to the old VPN either',
      async (_, extra, says) => {
        await render('recorded', {
          entrance: { ...nodesGoldenMaster<object>(CLOSED, 'getDeviceEntrance'), ...extra },
        });
        expect(text(element().querySelector('[data-add-shut]'))).toBe(says);
        // A link would lead to the same refusal.
        expect(button('Show a link')?.disabled).toBe(true);
        const input = element().querySelector('input[name="device-name"]') as HTMLInputElement;
        input.value = 'tablet';
        input.dispatchEvent(new Event('input'));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await redraw();
        expect(input.disabled).toBe(true);
        expect(button('Add')?.disabled).toBe(true);
        expect(sent.some(({ method }) => method === 'POST')).toBe(false);
      },
    );

    it('adds nothing while nobody can say whether it does (qits-5348)', async () => {
      await render('recorded', { entrance: 'failed', entries: null });
      expect(text(element())).toContain('The devices of the new network could not be read.');
      expect(devices()).toHaveLength(1);
      expect(chips(devices()[0])).toEqual([]);
      const input = element().querySelector('input[name="device-name"]') as HTMLInputElement;
      expect(input.disabled).toBe(true);
      expect(text(element().querySelector('[data-add-blocked]'))).toBe(
        'The new network could not be read, so no device can be added here now. A link, above, may still work.',
      );
      // The idp may know more: a link is offered all the same.
      expect(element().querySelector('[data-add-shut]')).toBeNull();
      expect(button('Show a link')?.disabled).toBe(false);
      button('Retry')?.click();
      await redraw();
      answerDevices();
      http.expectOne(ENTRANCE).flush(nodesGoldenMaster(CLOSED, 'getDeviceEntrance'));
      await redraw();
      expect(text(element())).not.toContain('could not be read');
    });

    it('goes on without the new network when it hangs', async () => {
      hangs = true;
      fixture = TestBed.createComponent(NetworkAccessPage);
      fixture.detectChanges();
      await settle();
      http.expectOne(PEERS).flush(deviceAndNode().peers);
      http.expectOne(NODES).flush([]);
      http.expectOne(PRIVATE_EDGE).flush(networkAccessGoldenMaster(EDGE, 'getPrivateEdge'));
      const hanging = [http.expectOne(`${DEVICES}?removed=true`), http.expectOne(ENTRANCE)];
      await redraw();
      http.match(SUBJECTS_URL);
      await vi.waitFor(() => expect(hanging.every(({ cancelled }) => cancelled)).toBe(true));
      await redraw();
      expect(devices()).toHaveLength(1);
      expect(busy()).toBe(false);
      expect(text(element())).toContain('The devices of the new network could not be read.');
      const input = element().querySelector('input[name="device-name"]') as HTMLInputElement;
      expect(input.disabled).toBe(true);

      // Reading it again covers nothing either.
      button('Retry')?.click();
      await redraw();
      expect(busy()).toBe(false);
      expect(text(element())).toContain('The devices of the new network could not be read.');
      answerDevices();
      http.expectOne(ENTRANCE).flush(nodesGoldenMaster(CLOSED, 'getDeviceEntrance'));
      await redraw();
    });

    it('says that devices there cannot connect, and why', async () => {
      const problem = 'the node of the entrance was removed';
      await render('recorded', {
        entrance: { ...nodesGoldenMaster<object>(CLOSED, 'getDeviceEntrance'), problem },
        entries: [entry()],
      });
      expect(text(element().querySelector('[data-entrance-closed]'))).toBe(
        `The new network is closed, so its devices cannot connect. Why: ${problem}`,
      );
    });

    it('removes a device from the old VPN alone', async () => {
      await render();
      await remove();
      http.expectNone(`${DEVICES}/${ID}`);
      http
        .expectOne(`${PEERS}/${ID}/revoke`)
        .flush(networkAccessGoldenMaster(DEVICE, 'revokePeer'));
      await redraw();
      http.expectOne(PEERS).flush([networkAccessGoldenMaster(DEVICE, 'revokePeer')]);
      http.expectOne(NODES).flush([]);
      await redraw();
      expect(devices()).toHaveLength(0);
      expect(element().querySelector('[data-refusal]')).toBeNull();
    });
  });

  describe('while the new network takes devices (qits-5348)', () => {
    it('shows devices of both networks in one list, and who is still on the old VPN', async () => {
      await render('recorded', {
        entrance: 'open',
        entries: [
          entry({ id: 'x', name: 'tablet', owner: ME, lastSeenAt: '2026-01-02T03:04:00Z' }),
          entry({ id: 'y', name: 'pixel' }),
        ],
      });
      expect(
        devices().map((device) => [text(device.querySelector('strong')), chips(device)]),
      ).toEqual([
        ['tablet', ['new network']],
        ['pixel', ['new network']],
        ['laptop', ['still on the old VPN']],
      ]);
      const [tablet, pixel, laptop] = devices();
      expect(text(tablet)).toContain('Owner: you');
      expect(text(tablet)).toContain('Last seen: 2026-01-02 03:04 UTC');
      expect(text(tablet)).toContain('Address: 100.99.0.1');
      expect(text(pixel)).toContain('Owner: another person');
      expect(text(pixel)).toContain('Last seen: never');
      expect(text(laptop)).toContain('Last seen: the old VPN does not tell');
      expect(text(laptop)).toContain('To move it, add it again above');
      expect(element().querySelector('[data-entrance-closed]')).toBeNull();
    });

    it('shows a phone that moved once, not as removed with its old entry', async () => {
      const [recorded] = networkAccessGoldenMaster<object[]>(DEVICE, 'getPeers');
      await render('recorded', {
        entrance: 'open',
        entries: [entry()],
        peers: [{ ...recorded, status: 'REVOKED' }],
      });
      expect(devices().map(chips)).toEqual([['new network']]);
      button('Removed')?.click();
      await redraw();
      expect(devices()).toHaveLength(0);
    });

    it('claims no network while the new one’s list is not read', async () => {
      await render('recorded', { entrance: 'open', entries: null });
      expect(chips(devices()[0])).toEqual([]);
    });

    it('shows a person without a role their new devices, and says why no others', async () => {
      await render('recorded', { entrance: 'open', entries: [entry()], peers: 403 });
      expect(devices()).toHaveLength(1);
      expect(text(element())).toContain('Only an administrator sees the devices of the old VPN.');
    });

    it('takes a device out of both networks, and says what happens first', async () => {
      await render('recorded', { entrance: 'open', entries: [entry()] });
      expect(text(devices()[0])).toContain('It can still use the old VPN too.');
      button('Remove', devices()[0])?.click();
      await redraw();
      expect(text(devices()[0].querySelector('[data-removal]'))).toBe(
        'phone goes offline within seconds, its key never gets in again, and the phone is signed out.',
      );
      http.expectNone(`${PEERS}/${ID}/revoke`);
      button('Remove it', devices()[0])?.click();
      await redraw();
      http
        .expectOne(`${PEERS}/${ID}/revoke`)
        .flush(networkAccessGoldenMaster(DEVICE, 'revokePeer'));
      http
        .expectOne({ method: 'DELETE', url: `${DEVICES}/${ID}` })
        .flush(nodesGoldenMaster(OPEN, 'removeDevice'));
      await redraw();
      http.expectOne(PEERS).flush([networkAccessGoldenMaster(DEVICE, 'revokePeer')]);
      http.expectOne(NODES).flush([]);
      answerDevices({
        entries: nodesGoldenMaster<{ devices: object[] }>(REMOVED, 'listDevices').devices,
      });
      await redraw();
      expect(devices()).toHaveLength(0);
      button('Removed')?.click();
      await redraw();
      expect(devices().map(chips)).toEqual([['removed']]);
      expect(button('Remove', devices()[0])).toBeUndefined();
    });

    it('asks the new network too for a device it may have since, and takes its 404 as gone', async () => {
      await render('recorded', { entrance: 'open' });
      await remove();
      http
        .expectOne({ method: 'DELETE', url: `${DEVICES}/${ID}` })
        .flush(nodesGoldenMaster(CLOSED, 'removeDevice'), { status: 404, statusText: 'Not Found' });
      http
        .expectOne(`${PEERS}/${ID}/revoke`)
        .flush(networkAccessGoldenMaster(DEVICE, 'revokePeer'));
      await redraw();
      http.expectOne(PEERS).flush([networkAccessGoldenMaster(DEVICE, 'revokePeer')]);
      http.expectOne(NODES).flush([]);
      await redraw();
      expect(element().querySelector('[data-refusal]')).toBeNull();
    });

    it('asks the old VPN too while its list cannot be read', async () => {
      await render('recorded', { entrance: 'open', entries: [entry()], peers: 502 });
      await remove();
      http.expectOne(`${PEERS}/${ID}/revoke`).flush(null, { status: 404, statusText: 'Not Found' });
      http
        .expectOne({ method: 'DELETE', url: `${DEVICES}/${ID}` })
        .flush(nodesGoldenMaster(OPEN, 'removeDevice'));
      await redraw();
      answerDevices();
      await redraw();
      expect(element().querySelector('[data-refusal]')).toBeNull();
    });

    it('says when a device is out of one network only', async () => {
      await render('recorded', { entrance: 'open', entries: [entry()] });
      await remove();
      http.expectOne(`${PEERS}/${ID}/revoke`).flush(null, { status: 403, statusText: 'Forbidden' });
      http
        .expectOne({ method: 'DELETE', url: `${DEVICES}/${ID}` })
        .flush(nodesGoldenMaster(OPEN, 'removeDevice'));
      await redraw();
      answerDevices({ entries: [nodesGoldenMaster(OPEN, 'removeDevice')] });
      await redraw();
      expect(text(element().querySelector('[data-refusal]'))).toBe(
        'phone is not removed everywhere. The old VPN still lets it in: Only an administrator may ' +
          'remove it there.',
      );
      // It is still in the list, with what still lets it in.
      expect(devices().map(chips)).toEqual([['still on the old VPN']]);
    });

    it('removes one device while the removal of another hangs, and ends that one too', async () => {
      hangs = true;
      const two = [entry({ id: 'x', name: 'tablet' }), entry({ id: 'y', name: 'pixel' })];
      await render('recorded', { entrance: 'open', entries: two, peers: [] });
      await remove(0);
      const hanging = http.expectOne({ method: 'DELETE', url: `${DEVICES}/x` });
      expect(button('Removing…', devices()[0])?.disabled).toBe(true);
      await remove(1);
      http
        .expectOne({ method: 'DELETE', url: `${DEVICES}/y` })
        .flush(nodesGoldenMaster(OPEN, 'removeDevice'));
      await redraw();
      answerDevices({ entries: two });
      await vi.waitFor(() => expect(hanging.cancelled).toBe(true));
      await redraw();
      expect(text(element().querySelector('[data-refusal]'))).toBe(
        'tablet may not be removed everywhere. The new network may still let it in: ' +
          'The service is unreachable.',
      );
      expect(button('Remove', devices()[0])?.disabled).toBe(false);
    });

    it('can try again when only the new network took a device out', async () => {
      await render('recorded', { entrance: 'open', entries: [entry()], peers: 502 });
      const answer = async (status: number) => {
        const old = http.expectOne(`${PEERS}/${ID}/revoke`);
        if (status === 200) old.flush(networkAccessGoldenMaster(DEVICE, 'revokePeer'));
        else old.flush(null, { status, statusText: 'Bad Gateway' });
        http
          .expectOne({ method: 'DELETE', url: `${DEVICES}/${ID}` })
          .flush(nodesGoldenMaster(OPEN, 'removeDevice'));
        await redraw();
        answerDevices({ entries: [nodesGoldenMaster(OPEN, 'removeDevice')] });
        await redraw();
      };
      await remove();
      await answer(502);
      expect(devices()).toHaveLength(0);
      expect(text(element().querySelector('[data-refusal]'))).toBe(
        'phone may not be removed everywhere. The old VPN may still let it in: ' +
          'The service refused it (HTTP 502).',
      );
      button('Try again')?.click();
      await redraw();
      expect(element().querySelector('[data-refusal]')).toBeNull();
      await answer(200);
      http.expectOne(PEERS).flush([networkAccessGoldenMaster(DEVICE, 'revokePeer')]);
      http.expectOne(NODES).flush([]);
      await redraw();
      expect(element().querySelector('[data-refusal]')).toBeNull();
    });

    it('tells a person without a role only what is known of the old VPN', async () => {
      await render('recorded', { entrance: 'open', entries: [entry()], peers: 403 });
      await remove();
      http.expectOne(`${PEERS}/${ID}/revoke`).flush(null, { status: 403, statusText: 'Forbidden' });
      http
        .expectOne({ method: 'DELETE', url: `${DEVICES}/${ID}` })
        .flush(nodesGoldenMaster(OPEN, 'removeDevice'));
      await redraw();
      answerDevices({ entries: [nodesGoldenMaster(OPEN, 'removeDevice')] });
      await redraw();
      expect(text(element().querySelector('[data-refusal]'))).toBe(
        'phone is out of the new network. If it is in the old VPN too, an administrator has to ' +
          'remove it there: you cannot see that here.',
      );
      expect(button('Try again')).toBeUndefined();
    });

    it.each([
      ['its list is not read', null],
      ['the visitor may not see it there', []],
    ])('shows a phone that moved as moved, and removes it, while %s', async (_, entries) => {
      const [recorded] = networkAccessGoldenMaster<object[]>(DEVICE, 'getPeers');
      const moved = { ...recorded, status: 'REVOKED', revokeReason: 'MOVED' };
      await render('recorded', { entrance: 'open', entries, peers: [moved] });
      expect(devices().map(chips)).toEqual([['moved to the new network']]);
      expect(text(devices()[0])).toContain(
        'What the new network knows of it cannot be shown to you now.',
      );
      // Its address and config of the old VPN are dead.
      expect(text(devices()[0])).not.toContain('Address');
      expect(button('Download WireGuard config', devices()[0])).toBeUndefined();
      await remove();
      http
        .expectOne({ method: 'DELETE', url: `${DEVICES}/${ID}` })
        .flush(nodesGoldenMaster(CLOSED, 'removeDevice'), { status: 404, statusText: 'Not Found' });
      http
        .expectOne(`${PEERS}/${ID}/revoke`)
        .flush(networkAccessGoldenMaster(DEVICE, 'revokePeer'));
      await redraw();
      http.expectOne(PEERS).flush([{ ...moved, revokeReason: 'REVOKED' }]);
      http.expectOne(NODES).flush([]);
      await redraw();
      expect(element().querySelector('[data-refusal]')).toBeNull();
      button('Removed')?.click();
      await redraw();
      expect(devices().map(chips)).toEqual([['removed']]);
    });

    it('adds a device to the new network, and shows its config once', async () => {
      // Without a private edge: the new network needs none.
      await render(404, { entrance: 'open' });
      const section = element().querySelector('[data-add-device]') as HTMLElement;
      const input = section.querySelector('input') as HTMLInputElement;
      input.value = 'tablet';
      input.dispatchEvent(new Event('input'));
      await redraw();
      button('Add', section)?.click();
      await redraw();
      http.expectNone({ method: 'POST', url: PEERS });
      const add = http.expectOne({ method: 'POST', url: DEVICES });
      expect(add.request.body).toEqual({
        name: 'tablet',
        publicKey: FIXED_WIREGUARD_KEYS.publicKey,
      });
      const created = nodesGoldenMaster<{ id: string }>(OPEN, 'createDevice');
      add.flush(created, { status: 201, statusText: 'Created' });
      await redraw();
      answerDevices();
      http
        .expectOne(`${DEVICES}/${created.id}/connection`)
        .flush(nodesGoldenMaster(OPEN, 'getDeviceConnection'));
      await redraw();
      expect(text(section)).toContain('tablet is added at 100.99.0.2');
      const config = () =>
        section.querySelector(
          '[data-device-config] code + code, [data-device-config] app-copy-text code',
        )?.textContent ?? '';
      expect(config()).toContain(`PrivateKey = ${FIXED_WIREGUARD_KEYS.privateKey}`);
      expect(config()).toContain('Endpoint = public.laptop.nodes.example.org:27812');
      expect(config()).toContain('DNS = 10.231.64.1');
      const drawn = () => section.querySelector('ui-qr-code svg path')?.getAttribute('d');
      const before = drawn();
      (section.querySelector('[data-without-dns] input') as HTMLInputElement).click();
      await redraw();
      expect(config()).not.toContain('DNS');
      expect(config()).toContain(`PrivateKey = ${FIXED_WIREGUARD_KEYS.privateKey}`);
      expect(drawn()).not.toBe(before);
      // The private key was in no request.
      expect(
        sent.some(({ body, urlWithParams }) =>
          (JSON.stringify(body ?? '') + urlWithParams).includes(FIXED_WIREGUARD_KEYS.privateKey),
        ),
      ).toBe(false);
    });

    it('reads the list again when an add gets no answer', async () => {
      hangs = true;
      await render('recorded', { entrance: 'open' });
      const input = element().querySelector('input[name="device-name"]') as HTMLInputElement;
      input.value = 'tablet';
      input.dispatchEvent(new Event('input'));
      await redraw();
      button('Add')?.click();
      await redraw();
      const hanging = http.expectOne({ method: 'POST', url: DEVICES });
      await vi.waitFor(() => expect(hanging.cancelled).toBe(true));
      await redraw();
      expect(text(element().querySelector('[data-add-refusal]'))).toBe(
        'The service is unreachable. It may have been added: if it is in the list, remove it ' +
          'and add it again.',
      );
      answerDevices();
      await redraw();
    });

    it('takes no name that the person has on the old VPN', async () => {
      const [recorded] = networkAccessGoldenMaster<object[]>(DEVICE, 'getPeers');
      const mine = { ...recorded, ownerUserId: ME };
      await render('recorded', {
        entrance: 'open',
        peers: [
          { ...mine, id: 'a', name: 'pixel' },
          { ...mine, id: 'b', name: 'gone', status: 'REVOKED' },
          { ...recorded, id: 'c', name: 'theirs' },
        ],
      });
      const add = async (name: string) => {
        const input = element().querySelector('input[name="device-name"]') as HTMLInputElement;
        input.value = name;
        input.dispatchEvent(new Event('input'));
        await redraw();
        button('Add')?.click();
        await redraw();
      };
      await add('pixel');
      http.expectNone({ method: 'POST', url: DEVICES });
      expect(text(element().querySelector('[data-add-refusal]'))).toBe(
        'You have a device named pixel on the old VPN already, at 100.96.0.10. ' +
          'Remove it in the list below first, or choose another name.',
      );
      // A removed one has no name any more, and somebody else's does not count.
      for (const name of ['gone', 'theirs']) {
        await add(name);
        http
          .expectOne({ method: 'POST', url: DEVICES })
          .flush({ message: 'refused here' }, { status: 409, statusText: 'Conflict' });
        await redraw();
        expect(text(element().querySelector('[data-add-refusal]'))).toBe('refused here');
      }
    });

    it('says why the new network refused an add, in its words', async () => {
      await render('recorded', { entrance: 'open' });
      const input = element().querySelector('input[name="device-name"]') as HTMLInputElement;
      input.value = 'tablet';
      input.dispatchEvent(new Event('input'));
      await redraw();
      button('Add')?.click();
      await redraw();
      http
        .expectOne({ method: 'POST', url: DEVICES })
        .flush(
          nodesGoldenMaster(
            'as many devices as one person can have, asked by the person',
            'createDevice',
          ),
          { status: 409, statusText: 'Conflict' },
        );
      await redraw();
      expect(text(element().querySelector('[data-add-refusal]'))).toBe(
        'the owner has 20 devices, which is the limit: remove one first',
      );
    });
  });

  it('shows the private edge, or says none announced itself', async () => {
    await render();
    const card = element().querySelector('[data-private-edge]');
    expect(card?.textContent).toContain('46.224.171.33:47812');
    expect(card?.textContent).toContain('AAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAc=');
    expect(card?.textContent).toContain('2026-01-01 00:00 UTC');
  });

  it('says no private edge has announced itself on a 404', async () => {
    await render(404);
    expect(element().querySelector('[data-private-edge]')?.textContent).toContain(
      'No private edge has announced itself yet.',
    );
  });

  it('offers the connect line to copy', async () => {
    await render();
    expect(element().querySelector('app-copy-text code')?.textContent?.trim()).toBe(
      CONNECT_COMMAND,
    );
    expect(CONNECT_COMMAND).toBe('qits network-access up');
    expect(element().textContent).toContain('needs Docker');
  });

  it('offers the browsers PAC URL to copy, with its own copy button', async () => {
    await render();
    const copyTexts = Array.from(element().querySelectorAll('app-copy-text'));
    const pacCopyText = copyTexts.find(
      (el) => el.querySelector('code')?.textContent?.trim() === PAC_URL,
    );
    expect(PAC_URL).toBe('http://127.0.0.1:47813/proxy.pac');
    expect(pacCopyText).toBeTruthy();
    expect(pacCopyText?.querySelector('button')).toBeTruthy();
    expect(element().textContent).toContain('Browsers');
    expect(element().textContent).toContain('automatic proxy configuration URL');
  });

  it('narrows the list to the visitor’s own devices, or to the removed ones', async () => {
    const [recorded] = networkAccessGoldenMaster<object[]>(DEVICE, 'getPeers');
    await render('recorded', {
      peers: [
        recorded,
        { ...recorded, id: 'm', name: 'mine', ownerUserId: ME },
        { ...recorded, id: 'r', name: 'gone', status: 'REVOKED' },
      ],
    });
    const names = () => devices().map((device) => text(device.querySelector('strong')));
    expect(names()).toEqual(['laptop', 'mine']);
    button('Mine')?.click();
    await redraw();
    expect(names()).toEqual(['mine']);
    expect(button('Mine')?.getAttribute('aria-pressed')).toBe('true');
    button('Removed')?.click();
    await redraw();
    expect(names()).toEqual(['gone']);
  });

  it.each(['NodesChanged', 'DeviceRemoved', 'PeerRevoked'])(
    'reads the devices of both networks again after %s, and keeps them when that fails',
    async (name) => {
      await render();
      vi.useFakeTimers();
      events.next({ name } as QitsDomainEvent);
      await vi.advanceTimersByTimeAsync(5_000);
      vi.useRealTimers();
      await redraw();
      http.expectOne(PEERS).flush(null, { status: 502, statusText: 'Bad Gateway' });
      answerDevices({ entries: [entry({ id: 'x', name: 'tablet' })] });
      http.expectOne(ENTRANCE).flush(nodesGoldenMaster(OPEN, 'getDeviceEntrance'));
      await redraw();
      expect(devices().map((device) => text(device.querySelector('strong')))).toEqual([
        'tablet',
        'laptop',
      ]);
      expect(text(element())).toContain('The devices of the old VPN could not be read.');
    },
  );

  it('follows the live stream of nodes-control, and of the events only what that does not tell (nodes-104)', async () => {
    streams.exist = true;
    streams.readyAtOnce = true;
    await render();
    const again = async () => {
      http.expectOne(PEERS).flush(deviceAndNode().peers);
      answerDevices();
      http.expectOne(ENTRANCE).flush(nodesGoldenMaster(OPEN, 'getDeviceEntrance'));
      await redraw();
    };
    const send = async (name: string) => {
      vi.useFakeTimers();
      events.next({ name } as QitsDomainEvent);
      await vi.advanceTimersByTimeAsync(5_000);
      vi.useRealTimers();
      await redraw();
    };
    await send('NodesChanged');
    http.expectNone(() => true);
    for (const name of ['DeviceRemoved', 'PeerRevoked']) {
      await send(name);
      await again();
    }
    expect(streams.opened).toHaveLength(1);
    streams.open('of=nodes')[0].tell({ kind: 'nodes', ids: ['a-node'] });
    await redraw();
    await again();
  });

  it('says when a filter has no device', async () => {
    await render();
    button('Mine')?.click();
    await redraw();
    expect(text(element().querySelector('[data-no-devices]'))).toBe('You have no device here.');
    expect(rows()).toHaveLength(0);
    button('Removed')?.click();
    await redraw();
    expect(text(element().querySelector('[data-no-devices]'))).toBe('No device was removed.');
  });

  it('revokes a machine after a confirmation, and says a refusal', async () => {
    await render();
    const revoke = `${PEERS}/00000000-0000-4000-8000-000000000003/revoke`;
    button('Revoke', rows()[0])?.click();
    await redraw();
    http.expectNone(revoke);
    button('Confirm revoke?', rows()[0])?.click();
    await redraw();
    http.expectOne(revoke).flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(text(element().querySelector('[data-refusal]'))).toBe(
      'Your credential may not revoke peers.',
    );
  });

  it('downloads a device’s WireGuard config as text, keeping the placeholder', async () => {
    await render();
    const clicks: HTMLAnchorElement[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicks.push(this);
    });
    try {
      button('Download WireGuard config', devices()[0])?.click();
      await redraw();
      http
        .expectOne(`${PEERS}/00000000-0000-4000-8000-000000000001/config`)
        .flush(networkAccessGoldenMaster<string>(DEVICE, 'getPeerConfig'));
      await redraw();
      expect(clicks).toHaveLength(1);
      expect(clicks[0].download).toBe('qits.conf');
      const text = decodeURIComponent(
        clicks[0].href.replace(/^data:application\/octet-stream;charset=utf-8,/, ''),
      );
      expect(text).toBe(networkAccessGoldenMaster<string>(DEVICE, 'getPeerConfig'));
      expect(text).toContain('PrivateKey = <PRIVATE_KEY>');
    } finally {
      click.mockRestore();
    }
  });

  describe('Add device', () => {
    const { id: DEVICE_ID, address: ADDRESS } = nodesGoldenMaster<{ id: string; address: string }>(
      OPEN,
      'createDevice',
    );
    const open = () => render('recorded', { entrance: 'open' });
    const section = () => element().querySelector('[data-add-device]') as HTMLElement;
    const input = () => section().querySelector('input') as HTMLInputElement;

    async function type(name: string) {
      input().value = name;
      input().dispatchEvent(new Event('input'));
      await redraw();
    }

    /** Types `name`, presses Add, and answers the add with `answer`. */
    async function addAnswered(name: string, answer: (request: TestRequest) => void) {
      await type(name);
      button('Add', section())?.click();
      await redraw();
      answer(http.expectOne({ method: 'POST', url: DEVICES }));
      await redraw();
    }

    /** Answers the lists the add reads again, and gives the config read. */
    async function afterAdd() {
      answerDevices();
      return http.expectOne(`${DEVICES}/${DEVICE_ID}/connection`);
    }

    const created = (request: TestRequest) =>
      request.flush(nodesGoldenMaster(OPEN, 'createDevice'), {
        status: 201,
        statusText: 'Created',
      });

    /** Whether the private key shows anywhere in what the page sent. */
    const keySent = () =>
      sent.some((request) =>
        [
          request.urlWithParams,
          JSON.stringify(request.body ?? null),
          ...headerValues(request),
        ].some((part) => part.includes(FIXED_WIREGUARD_KEYS.privateKey)),
      );

    it('notes that configs no longer keep a keepalive, and how to drop it from an older device (qits-2398)', async () => {
      await open();
      const note = section().querySelector('[data-keepalive-note]');
      expect(note?.textContent).toContain('no longer keep the tunnel awake with a keepalive');
      expect(note?.textContent).toContain('clear Persistent keepalive');
      expect(note?.textContent).toContain('PersistentKeepalive');
    });

    it('sends the name and the public key, then shows the config once with the private key', async () => {
      await open();
      expect(button('Add', section())?.disabled).toBe(true);
      await addAnswered('laptop', (request) => {
        expect(request.request.body).toEqual({
          name: 'laptop',
          publicKey: FIXED_WIREGUARD_KEYS.publicKey,
        });
        created(request);
      });
      (await afterAdd()).flush(nodesGoldenMaster<object>(OPEN, 'getDeviceConnection'));
      await redraw();

      const shown = section().querySelector('[data-device-config]') as HTMLElement;
      expect(shown.textContent).toContain(`tablet is added at ${ADDRESS}`);
      expect(shown.textContent).toContain('It is shown once and stored nowhere');
      expect(shown.textContent).toContain('remove this device and add it again');
      const config = shown.querySelector('app-copy-text code')?.textContent ?? '';
      expect(config).toContain(`PrivateKey = ${FIXED_WIREGUARD_KEYS.privateKey}`);
      expect(config).not.toContain('<PRIVATE_KEY>');
      expect(shown.querySelector('ui-qr-code svg path')?.getAttribute('d')).toBeTruthy();
      // The config, the QR code and the key carry no data mark; nothing was sent or stored with it.
      expect(shown.querySelector('[data-qits-field], [data-qits-entity]')).toBeNull();
      expect(sent.map((request) => request.method)).toContain('POST');
      expect(keySent()).toBe(false);
      expect(JSON.stringify({ ...localStorage })).not.toContain(FIXED_WIREGUARD_KEYS.privateKey);
      expect(JSON.stringify({ ...sessionStorage })).not.toContain(FIXED_WIREGUARD_KEYS.privateKey);

      // Download .conf saves what is shown, as `qits.conf`.
      const clicks: HTMLAnchorElement[] = [];
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        clicks.push(this);
      });
      try {
        button('Download .conf', shown)?.click();
        expect(clicks[0]?.download).toBe('qits.conf');
        expect(
          decodeURIComponent(
            clicks[0].href.replace(/^data:application\/octet-stream;charset=utf-8,/, ''),
          ),
        ).toBe(config);
      } finally {
        click.mockRestore();
      }

      button('Done', shown)?.click();
      await redraw();
      expect(section().querySelector('[data-device-config]')).toBeNull();
      expect(element().textContent).not.toContain(FIXED_WIREGUARD_KEYS.privateKey);
      expect(input().value).toBe('');
    });

    it('drops a config still shown when the page goes', async () => {
      await open();
      await addAnswered('laptop', created);
      (await afterAdd()).flush(nodesGoldenMaster<object>(OPEN, 'getDeviceConnection'));
      await redraw();
      const page = fixture.componentInstance as unknown as { added(): unknown };
      expect(page.added()).not.toBeNull();
      fixture.destroy();
      expect(page.added()).toBeNull();
    });

    it('checks the name as the service does, before anything is sent', async () => {
      await open();
      await type('My_Phone');
      expect(section().querySelector('[data-name-rule]')?.textContent?.trim()).toBe(
        'name must be a DNS label: lower-case letters, digits and inner dashes, at most 63',
      );
      expect(button('Add', section())?.disabled).toBe(true);
      http.expectNone({ method: 'POST', url: DEVICES });
    });

    it('shows a 400’s or a 409’s own words, and reads no config', async () => {
      await open();
      const refusals = [
        { status: 400, statusText: 'Bad Request', message: 'publicKey must decode to 32 bytes' },
        {
          status: 409,
          statusText: 'Conflict',
          message: 'you already have an active peer of this name',
        },
      ];
      for (const { status, statusText, message } of refusals) {
        await addAnswered('laptop', (request) =>
          request.flush({ message }, { status, statusText }),
        );
        expect(section().querySelector('[data-add-refusal]')?.textContent?.trim()).toBe(message);
      }
      http.expectNone(`${DEVICES}/${DEVICE_ID}/connection`);
      expect(section().querySelector('[data-device-config]')).toBeNull();
    });

    it('says the credential may not add devices on a 403', async () => {
      await open();
      await addAnswered('laptop', (request) =>
        request.flush(null, { status: 403, statusText: 'Forbidden' }),
      );
      expect(section().querySelector('[data-add-refusal]')?.textContent?.trim()).toBe(
        'Your credential may not add devices.',
      );
    });

    it('says to remove and add again when the config cannot be read after the add', async () => {
      await open();
      await addAnswered('laptop', created);
      (await afterAdd()).flush(null, { status: 409, statusText: 'Conflict' });
      await redraw();
      expect(section().querySelector('[data-add-refusal]')?.textContent?.trim()).toBe(
        'tablet was added, but its config could not be read, and its private key is gone with ' +
          'it. Remove it and add it again.',
      );
      expect(section().querySelector('[data-device-config]')).toBeNull();
      expect(element().textContent).not.toContain(FIXED_WIREGUARD_KEYS.privateKey);
    });

    it('sends nothing where the browser cannot make X25519 keys', async () => {
      makeKeys = noX25519;
      await open();
      await type('laptop');
      button('Add', section())?.click();
      await redraw();
      http.expectNone({ method: 'POST', url: DEVICES });
      expect(section().querySelector('[data-add-refusal]')?.textContent?.trim()).toBe(NO_X25519);
    });
  });

  describe('the link that connects a device (qits-5480)', () => {
    const DEVICE_TOKENS = '/idp/api/device-tokens';
    const PUBLIC = 'https://public.qits.example.test:8443/connect/?k=key#t=qits_idp_key~secret';
    const PRIVATE = 'https://idp.qits.example.test/idp/join/#t=qits_idp_key~secret';
    const section = () => element().querySelector('[data-device-link]')!;

    async function ask(edge: 'recorded' | 404 = 'recorded') {
      await render(edge, { entrance: 'open' });
      button('Show a link')?.click();
      await redraw();
      return http.expectOne((r) => r.url === DEVICE_TOKENS && r.method === 'POST');
    }
    const answer = (open: boolean) => ({
      id: '00000000-0000-4000-8000-000000000001',
      token: 'qits_idp_key~secret',
      userId: '00000000-0000-4000-8000-000000000002',
      createdAt: '2026-01-01T00:00:00Z',
      expiresAt: '2026-01-01T01:00:00Z',
      privateUrl: PRIVATE,
      publicUrl: PUBLIC,
      publicOpen: open,
    });
    const CREATED = { status: 201, statusText: 'Created' };

    it('asks for a link of one hour, and shows it once as a QR code and as text', async () => {
      const mint = await ask();
      expect(mint.request.body).toEqual({ ttl: '1h' });
      mint.flush(answer(true), CREATED);
      await redraw();
      expect(section().querySelector('ui-qr-code svg path')?.getAttribute('d')).toBe(
        qrDrawing(PUBLIC)?.path,
      );
      expect(section().textContent).toContain(PUBLIC);
      expect(section().textContent).toContain('2026-01-01 01:00');
      expect(section().textContent).toContain('do not send it to anybody else');
      expect(section().querySelector('[data-link-private]')).toBeNull();
      // The secret is in no link a click would record, and in no data mark.
      expect(element().querySelector('a[href*="secret"]')).toBeNull();
      expect(
        Array.from(element().querySelectorAll('*')).filter((e) =>
          Array.from(e.attributes).some((a) => a.value.includes('secret')),
        ),
      ).toHaveLength(0);
      button('Done', section())?.click();
      await redraw();
      expect(element().textContent).not.toContain('secret');
    });

    it('says when only the private link works', async () => {
      (await ask()).flush(answer(false), CREATED);
      await redraw();
      expect(section().textContent).toContain(PRIVATE);
      expect(section().querySelector('[data-link-private]')?.textContent).toContain(
        'already reaches the private network',
      );
    });

    it('says a refusal in the idp’s own words, and can be asked again', async () => {
      (await ask()).flush(
        { error: 'conflict', error_description: 'this user has 5 open device tokens already' },
        { status: 409, statusText: 'Conflict' },
      );
      await redraw();
      expect(section().querySelector('[data-link-refusal]')?.textContent).toContain(
        '5 open device tokens',
      );
      expect(button('Show a link')?.disabled).toBe(false);
    });

    it('drops the link when the page goes', async () => {
      (await ask()).flush(answer(true), CREATED);
      await redraw();
      const page = fixture.componentInstance;
      fixture.destroy();
      expect(page['link']()).toBeNull();
    });

    it('still offers the WireGuard app', async () => {
      await render();
      expect(element().querySelector('[data-add-device]')?.textContent).toContain(
        'With the WireGuard app',
      );
      expect(element().querySelector('input[name="device-name"]')).not.toBeNull();
    });
  });

  describe('the Android app block', () => {
    const block = () => element().querySelector('[data-android-app]');
    /** qits-artifacts' newest APK on the inside (qits-5197): the session opens it, no key, no token. */
    const LINK = 'https://registry.qits.example.test/artifacts/apk/qits-landing-kotlinapp/latest';

    it('shows the link on the inside, its QR code and the version when latest.json is read with the session', async () => {
      latest = () =>
        new Response(JSON.stringify({ name: 'qits.apk', version: '2026.1218.1', versionCode: 7 }));
      await render();
      expect(latestRequests).toEqual([
        'https://registry.qits.example.test/artifacts/apk/qits-landing-kotlinapp/latest.json',
      ]);
      expect(latestCredentials).toEqual(['include']);
      expect(block()?.querySelector('[data-android-version]')?.textContent).toBe('2026.1218.1');
      expect(block()?.querySelector('a[data-android-link]')?.getAttribute('href')).toBe(LINK);
      expect(block()?.querySelector('a[data-android-link]')?.getAttribute('href')).not.toContain(
        'k=',
      );
      expect(block()?.querySelector('[data-android-sign-in]')?.textContent).toContain(
        'This download needs your sign-in.',
      );
      expect(block()?.querySelector('ui-qr-code')).not.toBeNull();
      expect(block()?.textContent).not.toContain('The newest version downloads');
      expect(block()?.textContent).toContain('connect it with the link that Add device shows');
    });

    it('still offers the link and QR code, without a version, while latest.json answers 404', async () => {
      await render();
      expect(latestRequests).toHaveLength(1);
      expect(block()?.querySelector('a[data-android-link]')?.getAttribute('href')).toBe(LINK);
      expect(block()?.querySelector('ui-qr-code')).not.toBeNull();
      expect(block()?.querySelector('[data-android-version]')).toBeNull();
      expect(block()?.textContent).toContain('The newest version downloads from this link.');
      expect(block()?.textContent).toContain('connect it with the link that Add device shows');
    });

    it('still offers the link, without a version, when the session is gone (a 401)', async () => {
      latest = () => new Response('401 a sign-in is required', { status: 401 });
      await render();
      expect(block()?.querySelector('a[data-android-link]')?.getAttribute('href')).toBe(LINK);
      expect(block()?.querySelector('[data-android-version]')).toBeNull();
      expect(block()?.textContent).toContain('The newest version downloads from this link.');
    });

    it('still offers the link and QR code when the read fails (a browser behind the private edge)', async () => {
      latest = () => {
        throw new TypeError('network');
      };
      await render();
      expect(block()?.querySelector('a[data-android-link]')?.getAttribute('href')).toBe(LINK);
      expect(block()?.querySelector('ui-qr-code')).not.toBeNull();
      expect(block()?.querySelector('[data-android-version]')).toBeNull();
      expect(block()?.textContent).toContain('The newest version downloads from this link.');
    });
  });
});

/** Every header value of `request`. */
function headerValues(request: HttpRequest<unknown>): string[] {
  return request.headers.keys().flatMap((name) => request.headers.getAll(name) ?? []);
}
