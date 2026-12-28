import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { commands, page, userEvent } from 'vitest/browser';
import { ANDROID_APP_FETCH } from '$core/network-access/android-app';
import { WIREGUARD_KEYS } from '$core/network-access/wireguard-keys';
import { goldenMaster, goldenMasterString } from '../../../testing/browser/golden-master';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';
import { openRoute, provideAppRoute, type OpenedRoute } from '../../../testing/browser/app-route';
import { shootShellMenus } from '../../../testing/browser/shell-menus';
import { signedInAs, signOut } from '../../../testing/browser/signed-in-as';
import { fixedWireGuardKeys } from '../../../testing/wireguard-keys';

/** nodes-control's recorded states (qits-5348): the entrance for devices on, and off. */
const OPEN = 'an entrance for devices, asked by the person';
const CLOSED = 'a person without devices, asked by the person';
/** A device in use, with the same recorded id as the old VPN's: a phone that moved. */
const MOVED = 'a device of a person, asked by an admin';

const NODES_CONTROL = 'nodes-control';

/**
 * Screenshots of the Network access pane inside the shell (`openRoute`), with no project open.
 * Every answer is qits-network-access' golden master: the recorded device peer, the recorded node
 * and the announced private edge; the edge's 404 (none announced yet, as live today) is a status
 * only. The new network's devices and entrance (qits-5348) are nodes-control's: off and without a
 * device, as today, unless a test says otherwise.
 *
 * Add device (qits-2262) makes its keys with a fixed pair (`WIREGUARD_KEYS`, the recorded
 * `createPeer`'s public key), so its QR code is the same every run. Its add answers with the
 * recorded `createPeer` ("an announced private edge"), whose peer is the recorded device peer (the
 * same frozen id), so the config read answers with that peer's recorded `getPeerAppConfig` ("a
 * device peer behind an announced private edge"), a JSON string read as text (`goldenMasterString`). A refusal is a status and the service's
 * `{ message }`.
 */
describe('NetworkAccessPage (screenshots)', () => {
  let http: HttpTestingController;
  /** qits-artifacts' `latest.json`: a 404 (no version shown, the link still is), unless a test says so. */
  let latest: () => Response;

  /** Sets the page up, for `subject` if a test needs somebody signed in. */
  function setUp(subject?: string) {
    latest = () => new Response('not found', { status: 404 });
    TestBed.configureTestingModule({
      providers: [
        ...(subject ? signedInAs(subject) : []),
        provideAppRoute(),
        { provide: WIREGUARD_KEYS, useValue: fixedWireGuardKeys },
        { provide: ANDROID_APP_FETCH, useValue: async () => latest() },
        // The page origins, so the Android block has a link to offer (artifacts, qits-5197);
        // provided after provideAppRoute's, which names idp and artifacts only.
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
  }

  beforeEach(() => setUp());

  afterEach(async () => {
    http.verify();
    signOut();
    await page.viewport(800, 600);
  });

  interface NewNetwork {
    readonly entrance?: string;
    /** The state whose devices are listed; null when the list cannot be read. */
    readonly devices?: string | null;
  }

  /** Answers the reads of the new network. */
  async function answerNew({ entrance = CLOSED, devices = CLOSED }: NewNetwork = {}) {
    const list = http.expectOne('/nodes/api/devices?removed=true');
    if (devices === null) list.flush(null, { status: 502, statusText: 'Bad Gateway' });
    else list.flush(await goldenMaster(devices, 'listDevices', NODES_CONTROL));
    http
      .expectOne('/nodes/api/device-entrance')
      .flush(await goldenMaster(entrance, 'getDeviceEntrance', NODES_CONTROL));
  }

  async function render(edge: 'announced' | 'none', now: NewNetwork = {}) {
    await page.viewport(1140, 900);
    const opened = await openRoute('/network-access');
    http
      .expectOne('/network-access/api/peers')
      .flush(
        await goldenMaster(
          'a device peer behind an announced private edge',
          'getPeers',
          'qits-network-access',
        ),
      );
    http
      .expectOne('/network-access/api/nodes')
      .flush(await goldenMaster('a joined node', 'getNodes', 'qits-network-access'));
    await answerNew(now);
    const request = http.expectOne('/network-access/api/private-edge');
    if (edge === 'none') request.flush(null, { status: 404, statusText: 'Not Found' });
    else {
      request.flush(
        await goldenMaster('an announced private edge', 'getPrivateEdge', 'qits-network-access'),
      );
    }
    await opened.settled();
    // The people's names, while a device of somebody else shows.
    for (const names of http.match('/idp/api/user-subjects')) {
      names.flush(
        await goldenMaster('an admin signed in to the CLI', 'listUserSubjects', 'qits-idp'),
      );
    }
    await opened.settled();
    return opened;
  }

  it.each(['loaded', 'shell menus'])(
    'lists the devices, the private edge and the connect line (%s)',
    async (picture) => {
      const opened = await render('announced');
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('list', { name: 'Devices' }))
        .toMatchTextContent('laptop');
      await expect.element(view).toMatchTextContent('46.224.171.33:47812');
      await expect.element(view).toMatchTextContent('qits network-access up');
      await expect
        .element(view.getByRole('button', { name: 'Download WireGuard config' }))
        .toBeVisible();
      if (picture === 'loaded') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loaded', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'loaded');
      }
    },
  );

  it('lists only the visitor’s own devices when Mine is chosen', async () => {
    TestBed.resetTestingModule();
    setUp('operator');
    const opened = await render('announced');
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Mine' }).click();
    await commands.parkPointer();
    await opened.settled();
    await expect.element(view).toMatchTextContent('Owner: you');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('mine', { kind: 'DATA' });
  });

  it('lists only removed devices when Removed is chosen', async () => {
    const opened = await render('announced');
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Removed' }).click();
    await commands.parkPointer();
    await opened.settled();
    await expect.element(view).toMatchTextContent('No device was removed.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('removed', { kind: 'NO_DATA' });
  });

  it('shows who is still on the old VPN, and what Remove does (qits-5348)', async () => {
    const opened = await render('announced', { entrance: OPEN });
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Remove', exact: true }));
    await commands.parkPointer();
    await expect.element(view).toMatchTextContent('still on the old VPN');
    await expect.element(view).toMatchTextContent('laptop goes offline within seconds');
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('remove-device', { kind: 'DATA' });
  });

  it('shows a phone that moved to the new network once (qits-5348)', async () => {
    const opened = await render('announced', { entrance: OPEN, devices: MOVED });
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('new network');
    await expect.element(view).toMatchTextContent('It can still use the old VPN too.');
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('new-network', { kind: 'DATA' });
  });

  it('says that the new network is closed for its devices (qits-5348)', async () => {
    const opened = await render('announced', { devices: MOVED });
    await expect
      .element(page.elementLocator(opened.page).getByRole('alert'))
      .toHaveTextContent('The new network is closed, so its devices cannot connect.');
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('new-network-closed', { kind: 'DATA' });
  });

  it('shows the old VPN’s devices when the new network’s cannot be read (qits-5348)', async () => {
    const opened = await render('announced', { devices: null });
    const view = page.elementLocator(opened.page);
    await expect
      .element(view)
      .toMatchTextContent('The devices of the new network could not be read.');
    await expect.element(view).toMatchTextContent('laptop');
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('devices-not-read', { kind: 'ERROR' });
  });

  it('says no private edge has announced itself', async () => {
    const opened = await render('none');
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('No private edge has announced itself yet.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('no-private-edge', { kind: 'NO_DATA' });
  });

  it('offers the Android app with its version when latest.json is read', async () => {
    latest = () => new Response(JSON.stringify({ name: 'qits.apk', version: '2026.1218.1' }));
    const opened = await render('announced');
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { name: 'Android app' })).toBeVisible();
    await expect
      .element(view)
      .toMatchTextContent('Install, then connect it with the link that Add device shows.');
    await expect.element(view).toMatchTextContent('Version 2026.1218.1.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('android-app', { kind: 'DATA' });
  });

  it('offers the Android app without a version when latest.json cannot be read', async () => {
    const opened = await render('announced');
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { name: 'Android app' })).toBeVisible();
    await expect.element(view).toMatchTextContent('The newest version downloads from this link.');
  });

  /**
   * Makes the viewport tall enough for the whole page, so a screenshot holds all of it at every
   * width it is shot at: measured at the phone's width, where the page is tallest and the frame
   * grows with it (the shell's `<main>` scrolls on its own from 768px up only).
   */
  async function fitWholePage(opened: OpenedRoute) {
    const width = window.innerWidth;
    await page.viewport(390, 844);
    await opened.settled();
    const height = opened.frame.scrollHeight;
    await page.viewport(width, Math.max(height, 900) + 40);
    await opened.settled();
  }

  /** Types `name` into Add device and presses Add; gives the add's request. */
  async function add(opened: OpenedRoute, name: string) {
    const view = page.elementLocator(opened.page);
    await userEvent.fill(view.getByRole('textbox', { name: 'Device name' }), name);
    await userEvent.click(view.getByRole('button', { name: 'Add', exact: true }));
    await opened.settled();
    return http.expectOne({ method: 'POST', url: '/network-access/api/peers' });
  }

  it('offers Add device with a name typed', async () => {
    const opened = await render('announced');
    const view = page.elementLocator(opened.page);
    await userEvent.fill(view.getByRole('textbox', { name: 'Device name' }), 'phone');
    await expect.element(view.getByRole('button', { name: 'Add', exact: true })).toBeEnabled();
    await expect.element(view).toMatchTextContent('only its public key is sent');
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('add-device', { kind: 'DATA' });
  });

  it('shows a new device’s config once, as a QR code, a file and its text', async () => {
    const opened = await render('announced');
    const view = page.elementLocator(opened.page);
    (await add(opened, 'laptop')).flush(
      await goldenMaster('an announced private edge', 'createPeer', 'qits-network-access'),
      { status: 201, statusText: 'Created' },
    );
    await opened.settled();
    // The add reads the list again, so the new row shows.
    http
      .expectOne('/network-access/api/peers')
      .flush(
        await goldenMaster(
          'a device peer behind an announced private edge',
          'getPeers',
          'qits-network-access',
        ),
      );
    await opened.settled();
    http
      .expectOne('/network-access/api/peers/00000000-0000-4000-8000-000000000001/app-config')
      .flush(
        await goldenMasterString(
          'a device peer behind an announced private edge',
          'getPeerAppConfig',
          'qits-network-access',
        ),
      );
    await opened.settled();
    await expect
      .element(view.getByRole('img', { name: 'WireGuard config of laptop' }))
      .toBeVisible();
    await expect.element(view).toMatchTextContent('It is shown once and stored nowhere');
    await expect.element(view.getByRole('button', { name: 'Download .conf' })).toBeVisible();
    await expect.element(view.getByRole('button', { name: 'Done' })).toBeVisible();
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('device-config', { kind: 'DATA' });
  });

  it('shows the config of a device added to the new network once (qits-5348)', async () => {
    const opened = await render('announced', { entrance: OPEN });
    const view = page.elementLocator(opened.page);
    await userEvent.fill(view.getByRole('textbox', { name: 'Device name' }), 'tablet');
    await userEvent.click(view.getByRole('button', { name: 'Add', exact: true }));
    await opened.settled();
    http
      .expectOne({ method: 'POST', url: '/nodes/api/devices' })
      .flush(await goldenMaster(OPEN, 'createDevice', NODES_CONTROL), {
        status: 201,
        statusText: 'Created',
      });
    await opened.settled();
    http
      .expectOne('/nodes/api/devices?removed=true')
      .flush(await goldenMaster(CLOSED, 'listDevices', NODES_CONTROL));
    http
      .expectOne((request) => request.url.endsWith('/connection'))
      .flush(await goldenMaster(OPEN, 'getDeviceConnection', NODES_CONTROL));
    await opened.settled();
    await expect
      .element(view.getByRole('img', { name: 'WireGuard config of tablet' }))
      .toBeVisible();
    await userEvent.click(view.getByRole('checkbox'));
    await commands.parkPointer();
    await expect.element(view).not.toMatchTextContent('DNS = ');
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('new-network-config', { kind: 'DATA' });
  });

  it('shows a link that connects a device, as a QR code and its text (qits-5480)', async () => {
    const opened = await render('announced');
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Show a link' }));
    await opened.settled();
    http
      .expectOne({ method: 'POST', url: '/idp/api/device-tokens' })
      .flush(
        await goldenMaster(
          'a token for a device, read by its user signed in to the CLI',
          'mintDeviceToken',
          'qits-idp',
        ),
        { status: 201, statusText: 'Created' },
      );
    await opened.settled();
    await expect
      .element(view.getByRole('img', { name: 'Link that connects a device' }))
      .toBeVisible();
    await expect.element(view).toMatchTextContent('In the qits app, tap Scan QR code');
    // Recorded without a public host: the page says so.
    await expect.element(view).toMatchTextContent('The public page did not open');
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('device-link', { kind: 'DATA' });
  });

  it('shows the service’s words when it refuses a device', async () => {
    const opened = await render('announced');
    const view = page.elementLocator(opened.page);
    (await add(opened, 'laptop')).flush(
      { message: 'you already have an active peer of this name' },
      { status: 409, statusText: 'Conflict' },
    );
    await opened.settled();
    await expect
      .element(view.getByRole('alert'))
      .toHaveTextContent('you already have an active peer of this name');
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('add-device-refused', { kind: 'ERROR' });
  });
});
