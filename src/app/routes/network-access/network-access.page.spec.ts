import { type HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { client as networkAccessClient } from '../../api/network-access/client.gen';
import { provideHeyApiClient } from '../../api/network-access/client/client.gen';
import { client as idpClient } from '../../api/idp/client.gen';
import { qrDrawing } from '$ui/components/qr-code/qr-code';
import { ANDROID_APP_FETCH } from '$core/network-access/android-app';
import { DomainPlatformOrigins, PlatformOrigins } from '$core/platform/platform-origins';
import { WIREGUARD_KEYS, type WireGuardKeyMaker } from '$core/network-access/wireguard-keys';
import { networkAccessGoldenMaster } from '../../../testing/golden-masters';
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
  /** What `WIREGUARD_KEYS` makes: the fixed pair, unless a test says otherwise. */
  let makeKeys: WireGuardKeyMaker;
  /** What qits-artifacts' `latest.json` answers; the 404 of a store with no APK yet. */
  let latest: () => Response;
  let latestRequests: string[];
  /** Each read's `credentials`: the session cookie must go with it. */
  let latestCredentials: (RequestCredentials | undefined)[];

  beforeEach(() => {
    sent = [];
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
              return next(request);
            },
          ]),
        ),
        provideHttpClientTesting(),
        provideHeyApiClient(networkAccessClient),
        provideHeyApiClient(idpClient),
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
  /** The rows of one list (qits-3503): PLATFORM, CLIENT or MANUAL. */
  const rowsOf = (management: string) =>
    Array.from(element().querySelectorAll(`[data-peer-list="${management}"] tbody tr`));

  async function render(edge: 'recorded' | 404 = 'recorded') {
    fixture = TestBed.createComponent(NetworkAccessPage);
    fixture.detectChanges();
    await settle();
    const { peers, nodes } = deviceAndNode();
    http.expectOne(PEERS).flush(peers);
    http.expectOne(NODES).flush(nodes);
    const request = http.expectOne(PRIVATE_EDGE);
    if (edge === 404) request.flush(null, { status: 404, statusText: 'Not Found' });
    else request.flush(networkAccessGoldenMaster(EDGE, 'getPrivateEdge'));
    await redraw();
  }

  it('offers no token of qits-onboarding (qits-5480)', async () => {
    await render();
    expect(element().textContent).not.toMatch(/onboarding|device token/i);
    expect(element().querySelector('a[href*="onboarding"]')).toBeNull();
  });

  it('lists the peers in three lists, with tunnel IP, owner, status, config and created', async () => {
    await render();
    expect(rows()).toHaveLength(2);
    const [node] = rowsOf('PLATFORM');
    const [device] = rowsOf('MANUAL');
    expect(rowsOf('PLATFORM')).toHaveLength(1);
    expect(rowsOf('CLIENT')).toHaveLength(0);
    expect(rowsOf('MANUAL')).toHaveLength(1);
    expect(element().querySelector('[data-peer-list="CLIENT"]')?.textContent).toContain(
      'No peers match this filter.',
    );
    expect(device.textContent).toContain('laptop');
    expect(device.textContent).toContain('100.96.0.10');
    expect(device.textContent).toContain('operator');
    expect(device.querySelector('ui-chip')?.textContent?.trim()).toBe('active');
    expect(device.querySelector('[data-config-state]')?.textContent).toContain('current');
    expect(device.textContent).toContain('2026-01-01 00:00 UTC');
    expect(node.textContent).toContain('node-a');
    // A row managed by hand downloads its config; a node row does not.
    expect(button('Download WireGuard config', device)).toBeTruthy();
    expect(button('Download WireGuard config', node)).toBeUndefined();
    expect(button('Revoke', device)).toBeTruthy();
    expect(button('Revoke', node)).toBeTruthy();
  });

  it('asks for a download again only on a row managed by hand (qits-3503)', async () => {
    fixture = TestBed.createComponent(NetworkAccessPage);
    fixture.detectChanges();
    await settle();
    const [recorded] = networkAccessGoldenMaster<Record<string, unknown>[]>(DEVICE, 'getPeers');
    const stale = { ...recorded, configCurrent: false };
    http.expectOne(PEERS).flush([
      { ...stale, id: '00000000-0000-4000-8000-00000000000a', name: 'phone', management: 'MANUAL' },
      { ...stale, id: '00000000-0000-4000-8000-00000000000b', name: 'desk', management: 'CLI' },
      { ...stale, id: '00000000-0000-4000-8000-00000000000d', name: 'pixel', management: 'CLIENT' },
      {
        ...stale,
        id: '00000000-0000-4000-8000-00000000000c',
        name: 'node-b',
        kind: 'NODE',
        management: 'PLATFORM',
      },
    ]);
    http.expectOne(NODES).flush([]);
    http.expectOne(PRIVATE_EDGE).flush(networkAccessGoldenMaster(EDGE, 'getPrivateEdge'));
    await redraw();

    const hint = (row: Element) => row.querySelector('[data-config-hint]')?.textContent?.trim();
    const [manual] = rowsOf('MANUAL');
    const [cli, pixel] = rowsOf('CLIENT');
    const [node] = rowsOf('PLATFORM');
    expect(manual.querySelector('[data-config-state] ui-chip')?.textContent?.trim()).toBe(
      'not current',
    );
    expect(hint(manual)).toBe('Download the config again.');
    // A peer answered as CLI (an older service) and one answered as CLIENT share the one list.
    expect(rowsOf('CLIENT')).toHaveLength(2);
    expect(hint(cli)).toBe('The qits client on that device brings it up to date.');
    expect(hint(pixel)).toBe('The qits client on that device brings it up to date.');
    expect(hint(node)).toBe('Its runner brings it up to date.');
    expect(
      element().textContent?.match(/download it again|Download the config again/gi),
    ).toHaveLength(2);
    // Only the row managed by hand offers its config: the CLI and the runners fetch their own.
    expect(button('Download WireGuard config', manual)).toBeTruthy();
    expect(button('Download WireGuard config', cli)).toBeUndefined();
    expect(button('Download WireGuard config', pixel)).toBeUndefined();
    expect(button('Download WireGuard config', node)).toBeUndefined();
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

  it('narrows the lists by filter, and reads Mine with owner=me', async () => {
    await render();
    button('Revoked')?.click();
    await redraw();
    expect(rows()).toHaveLength(0);
    expect(element().querySelectorAll('[data-no-peers]')).toHaveLength(3);
    button('All')?.click();
    await redraw();
    expect(rows()).toHaveLength(2);

    button('Mine')?.click();
    await redraw();
    http.expectOne(`${PEERS}?owner=me`).flush(networkAccessGoldenMaster(DEVICE, 'getPeers'));
    await redraw();
    expect(rows()).toHaveLength(1);
    expect(rowsOf('MANUAL')).toHaveLength(1);
    expect(button('Mine')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('revokes an ACTIVE peer after a confirmation, then reads the lists again', async () => {
    await render();
    const [device] = rowsOf('MANUAL');
    button('Revoke', device)?.click();
    await redraw();
    expect(button('Confirm revoke?', rowsOf('MANUAL')[0])).toBeTruthy();
    http.expectNone(`${PEERS}/00000000-0000-4000-8000-000000000001/revoke`);
    button('Confirm revoke?', rowsOf('MANUAL')[0])?.click();
    await redraw();
    http
      .expectOne(`${PEERS}/00000000-0000-4000-8000-000000000001/revoke`)
      .flush(networkAccessGoldenMaster(DEVICE, 'revokePeer'));
    await redraw();
    // The device's row as revoked, in the recorded list (the revoke's recorded answer).
    http.expectOne(PEERS).flush([networkAccessGoldenMaster(DEVICE, 'revokePeer')]);
    http.expectOne(NODES).flush(networkAccessGoldenMaster(NODE, 'getNodes'));
    await redraw();
    expect(rows()).toHaveLength(1);
    expect(rowsOf('MANUAL')[0].querySelector('ui-chip')?.textContent?.trim()).toBe('revoked');
    expect(button('Revoke', rowsOf('MANUAL')[0])).toBeUndefined();
  });

  it('says the credential may not revoke peers on a 403', async () => {
    await render();
    button('Revoke', rowsOf('MANUAL')[0])?.click();
    await redraw();
    button('Confirm revoke?', rowsOf('MANUAL')[0])?.click();
    await redraw();
    http
      .expectOne(`${PEERS}/00000000-0000-4000-8000-000000000001/revoke`)
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(element().querySelector('[data-refusal]')?.textContent?.trim()).toBe(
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
      button('Download WireGuard config', rowsOf('MANUAL')[0])?.click();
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
    const CREATED = 'an announced private edge';
    const DEVICE_ID = '00000000-0000-4000-8000-000000000001';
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
      answer(http.expectOne({ method: 'POST', url: PEERS }));
      await redraw();
    }

    /** Answers the lists the add reads again, and gives the config read. */
    async function afterAdd() {
      http.expectOne(PEERS).flush(networkAccessGoldenMaster(DEVICE, 'getPeers'));
      await redraw();
      return http.expectOne(`${PEERS}/${DEVICE_ID}/app-config`);
    }

    const created = (request: TestRequest) =>
      request.flush(networkAccessGoldenMaster(CREATED, 'createPeer'), {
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
      await render();
      const note = section().querySelector('[data-keepalive-note]');
      expect(note?.textContent).toContain('no longer keep the tunnel awake with a keepalive');
      expect(note?.textContent).toContain('clear Persistent keepalive');
      expect(note?.textContent).toContain('PersistentKeepalive');
    });

    it('sends the name and the public key, then shows the config once with the private key', async () => {
      await render();
      expect(button('Add', section())?.disabled).toBe(true);
      await addAnswered('laptop', (request) => {
        expect(request.request.body).toEqual({
          name: 'laptop',
          publicKey: FIXED_WIREGUARD_KEYS.publicKey,
        });
        created(request);
      });
      (await afterAdd()).flush(networkAccessGoldenMaster<string>(DEVICE, 'getPeerAppConfig'));
      await redraw();

      const shown = section().querySelector('[data-device-config]') as HTMLElement;
      expect(shown.textContent).toContain('laptop is added at 100.96.0.10');
      expect(shown.textContent).toContain('It is shown once and stored nowhere');
      expect(shown.textContent).toContain('revoke this device and add it again');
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
      await render();
      await addAnswered('laptop', created);
      (await afterAdd()).flush(networkAccessGoldenMaster<string>(DEVICE, 'getPeerAppConfig'));
      await redraw();
      const page = fixture.componentInstance as unknown as { added(): unknown };
      expect(page.added()).not.toBeNull();
      fixture.destroy();
      expect(page.added()).toBeNull();
    });

    it('waits for a private edge: nothing can be added without one', async () => {
      await render(404);
      await type('laptop');
      expect(input().disabled).toBe(true);
      expect(button('Add', section())?.disabled).toBe(true);
      expect(section().querySelector('[data-add-blocked]')?.textContent).toContain(
        'No private edge has announced itself yet',
      );
    });

    it('checks the name as the service does, before anything is sent', async () => {
      await render();
      await type('My_Phone');
      expect(section().querySelector('[data-name-rule]')?.textContent?.trim()).toBe(
        'name must be a DNS label: lower-case letters, digits and inner dashes, at most 63',
      );
      expect(button('Add', section())?.disabled).toBe(true);
      http.expectNone({ method: 'POST', url: PEERS });
    });

    it('shows a 400’s or a 409’s own words, and reads no config', async () => {
      await render();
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
      http.expectNone(`${PEERS}/${DEVICE_ID}/app-config`);
      expect(section().querySelector('[data-device-config]')).toBeNull();
    });

    it('says the credential may not add devices on a 403', async () => {
      await render();
      await addAnswered('laptop', (request) =>
        request.flush(null, { status: 403, statusText: 'Forbidden' }),
      );
      expect(section().querySelector('[data-add-refusal]')?.textContent?.trim()).toBe(
        'Your credential may not add devices.',
      );
    });

    it('says to revoke and add again when the config cannot be read after the add', async () => {
      await render();
      await addAnswered('laptop', created);
      (await afterAdd()).flush(null, { status: 409, statusText: 'Conflict' });
      await redraw();
      expect(section().querySelector('[data-add-refusal]')?.textContent?.trim()).toBe(
        'laptop was added, but its config could not be read, and its private key is gone with ' +
          'it. Revoke it and add it again.',
      );
      expect(section().querySelector('[data-device-config]')).toBeNull();
      expect(element().textContent).not.toContain(FIXED_WIREGUARD_KEYS.privateKey);
    });

    it('sends nothing where the browser cannot make X25519 keys', async () => {
      makeKeys = noX25519;
      await render();
      await type('laptop');
      button('Add', section())?.click();
      await redraw();
      http.expectNone({ method: 'POST', url: PEERS });
      expect(section().querySelector('[data-add-refusal]')?.textContent?.trim()).toBe(NO_X25519);
    });
  });

  describe('the link that connects a device (qits-5480)', () => {
    const DEVICE_TOKENS = '/idp/api/device-tokens';
    const PUBLIC = 'https://public.qits.example.test:8443/connect/?k=key#t=qits_idp_key~secret';
    const PRIVATE = 'https://idp.qits.example.test/idp/join/#t=qits_idp_key~secret';
    const section = () => element().querySelector('[data-device-link]')!;

    async function ask(edge: 'recorded' | 404 = 'recorded') {
      await render(edge);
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
