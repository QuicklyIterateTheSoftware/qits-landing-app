import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent, QitsTokens } from '@qits/angular';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { client as idpClient } from '../../../../api/idp/client.gen';
import { provideHeyApiClient as provideIdpClient } from '../../../../api/idp/client/client.gen';
import { client as nodesClient } from '../../../../api/nodes/client.gen';
import { provideHeyApiClient as provideNodesClient } from '../../../../api/nodes/client/client.gen';
import { ANDROID_APP_FETCH } from '$core/network-access/android-app';
import { WIREGUARD_KEYS, type WireGuardKeyMaker } from '$core/network-access/wireguard-keys';
import { provideTestPlatformOrigins } from '../../../../../testing/platform-origins';
import { idpGoldenMasters, nodesGoldenMaster } from '../../../../../testing/golden-masters';
import { FIXED_WIREGUARD_KEYS, fixedWireGuardKeys } from '../../../../../testing/wireguard-keys';
import { NetworkAccessPage, NO_X25519 } from './network-access.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const DEVICES = '/nodes/api/devices?removed=true';
const ENTRANCE = '/nodes/api/device-entrance';
const CREATE_DEVICE = '/nodes/api/devices';
const DEVICE_TOKENS = '/idp/api/device-tokens';

const OPEN = 'an entrance for devices, asked by the person';
const CLOSED = 'a person without devices, asked by the person';
const WITH_DEVICE = 'a device of a person, asked by an admin';

describe('NetworkAccessPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NetworkAccessPage>;
  let keyMaker: WireGuardKeyMaker;
  let latest: () => Response;

  beforeEach(() => {
    keyMaker = fixedWireGuardKeys;
    latest = () => new Response('not found', { status: 404 });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideIdpClient(idpClient),
        provideNodesClient(nodesClient),
        {
          provide: QITS_DOMAIN_EVENTS,
          useValue: { on: () => new Subject<QitsDomainEvent>().asObservable() },
        },
        { provide: QitsTokens, useValue: { subject: () => 'operator' } },
        { provide: WIREGUARD_KEYS, useFactory: () => keyMaker },
        { provide: ANDROID_APP_FETCH, useValue: async () => latest() },
        provideTestPlatformOrigins(
          {},
          {
            idp: 'https://idp.qits.example.test',
            artifacts: 'https://registry.qits.example.test',
            public: 'https://public.qits.example.test',
          },
        ),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    try {
      http.verify();
    } finally {
      TestBed.resetTestingModule();
    }
  });

  async function mount(
    options: {
      devices?: object[] | null;
      entrance?: 'open' | 'closed' | object | null;
    } = {},
  ) {
    fixture = TestBed.createComponent(NetworkAccessPage);
    fixture.detectChanges();
    await settle();

    const list = http.expectOne(DEVICES);
    if (options.devices === null) {
      list.flush(null, { status: 502, statusText: 'Bad Gateway' });
    } else if (options.devices !== undefined) {
      list.flush({ devices: options.devices });
    } else {
      list.flush(nodesGoldenMaster(WITH_DEVICE, 'listDevices'));
    }

    const ent = http.expectOne(ENTRANCE);
    if (options.entrance === null) {
      ent.flush(null, { status: 502, statusText: 'Bad Gateway' });
    } else if (options.entrance === 'closed') {
      ent.flush(nodesGoldenMaster(CLOSED, 'getDeviceEntrance'));
    } else if (options.entrance && typeof options.entrance === 'object') {
      ent.flush(options.entrance);
    } else {
      ent.flush(nodesGoldenMaster(OPEN, 'getDeviceEntrance'));
    }

    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    await settle();
    for (const req of http.match('/idp/api/user-subjects')) {
      req.flush(idpGoldenMasters.body('an admin signed in to the CLI', 'listUserSubjects'));
    }
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('lists devices and does not call retired qits-network-access endpoints', async () => {
    const el = await mount();
    expect(el.textContent).toContain('Devices');
    expect(el.textContent).not.toContain('qits network-access up');
    expect(el.textContent).not.toContain('Private edge');
    expect(el.textContent).not.toContain('Machines of the platform');
    expect(el.querySelectorAll('[data-device]').length).toBeGreaterThan(0);
  });

  it('shows closed entrance warning and blocks adding devices', async () => {
    const el = await mount({ entrance: 'closed' });
    expect(el.querySelector('[data-add-shut]')).toBeTruthy();
    expect(el.querySelector('[data-entrance-closed]')).toBeTruthy();
    expect(el.querySelector('[data-add-blocked]')?.textContent).toContain(
      'It works again once new devices can connect.',
    );
  });

  it('shows load failure when devices cannot be read', async () => {
    const el = await mount({ devices: null });
    expect(el.textContent).toContain('The devices could not be read.');
  });

  it('adds a device, fills the private key in memory, and drops it on Done', async () => {
    const el = await mount({ devices: [] });
    const input = el.querySelector<HTMLInputElement>('input[name="device-name"]')!;
    input.value = 'tablet';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const addBtn = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Add')!;
    addBtn.click();
    await settle();
    fixture.detectChanges();

    const post = http.expectOne({ method: 'POST', url: CREATE_DEVICE });
    expect(post.request.body).toEqual({
      name: 'tablet',
      publicKey: FIXED_WIREGUARD_KEYS.publicKey,
    });
    const created = nodesGoldenMaster<{ id: string }>(OPEN, 'createDevice');
    post.flush(created, { status: 201, statusText: 'Created' });
    await settle();
    fixture.detectChanges();
    await settle();

    http.expectOne(DEVICES).flush(nodesGoldenMaster(CLOSED, 'listDevices'));
    http
      .expectOne((r) => r.url.endsWith(`/nodes/api/devices/${created.id}/connection`))
      .flush(nodesGoldenMaster(OPEN, 'getDeviceConnection'));
    await settle();
    fixture.detectChanges();

    const configBlock = el.querySelector('[data-device-config]');
    expect(configBlock).toBeTruthy();
    expect(configBlock?.textContent).toContain(FIXED_WIREGUARD_KEYS.privateKey);

    const doneBtn = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Done',
    )!;
    doneBtn.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-device-config]')).toBeNull();
  });

  it('reports NO_X25519 when WebCrypto key generation fails', async () => {
    keyMaker = vi.fn().mockRejectedValue(new Error('unsupported'));
    const el = await mount({ devices: [] });
    const input = el.querySelector<HTMLInputElement>('input[name="device-name"]')!;
    input.value = 'phone';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const addBtn = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Add')!;
    addBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('[data-add-refusal]')?.textContent).toContain(NO_X25519);
  });

  it('removes a device after confirmation', async () => {
    const el = await mount();
    const removeBtn = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Remove',
    )!;
    removeBtn.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-removal]')?.textContent).toContain(
      'goes offline within seconds',
    );

    const confirmBtn = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Remove it',
    )!;
    confirmBtn.click();
    await settle();

    const del = http.expectOne(
      (r) => r.method === 'DELETE' && r.url.startsWith('/nodes/api/devices/'),
    );
    del.flush(nodesGoldenMaster(OPEN, 'removeDevice'));
    await settle();
    fixture.detectChanges();
    await settle();
    http.expectOne(DEVICES).flush(nodesGoldenMaster(CLOSED, 'listDevices'));
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[data-refusal]')).toBeNull();
  });

  it('shows a device link from the idp', async () => {
    const el = await mount({ devices: [] });
    const linkBtn = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Show a link',
    )!;
    linkBtn.click();
    await settle();

    http
      .expectOne({ method: 'POST', url: DEVICE_TOKENS })
      .flush(
        idpGoldenMasters.body(
          'a token for a device, read by its user signed in to the CLI',
          'mintDeviceToken',
        ),
        { status: 201, statusText: 'Created' },
      );
    await settle();
    fixture.detectChanges();

    expect(el.querySelector('[data-device-link]')?.textContent).toContain('Scan QR code');
    expect(el.querySelector('[data-cli-downloads]')).toBeNull();
  });

  it('shows CLI download SHA-256 hashes alongside the device link when present', async () => {
    const sha256 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const el = await mount({ devices: [] });
    const linkBtn = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Show a link',
    )!;
    linkBtn.click();
    await settle();

    http.expectOne({ method: 'POST', url: DEVICE_TOKENS }).flush(
      {
        ...(idpGoldenMasters.body(
          'a token for a device, read by its user signed in to the CLI',
          'mintDeviceToken',
        ) as object),
        cliDownloads: [{ platform: 'linux-amd64', version: '2026.1230.120000', sha256 }],
      },
      { status: 201, statusText: 'Created' },
    );
    await settle();
    fixture.detectChanges();

    const hashes = el.querySelector('[data-cli-downloads]')?.textContent;
    expect(hashes).toContain('linux-amd64');
    expect(hashes).toContain('2026.1230.120000');
    expect(hashes).toContain(sha256);
  });
});
