import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { commands, page, userEvent } from 'vitest/browser';
import { ANDROID_APP_FETCH } from '$core/network-access/android-app';
import { WIREGUARD_KEYS } from '$core/network-access/wireguard-keys';
import { goldenMaster } from '../../../../../testing/browser/golden-master';
import { provideTestPlatformOrigins } from '../../../../../testing/platform-origins';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../testing/browser/shell-menus';
import { signedInAs, signOut } from '../../../../../testing/browser/signed-in-as';
import { fixedWireGuardKeys } from '../../../../../testing/wireguard-keys';

/** nodes-control's recorded states: the entrance for devices on, and off. */
const OPEN = 'an entrance for devices, asked by the person';
const CLOSED = 'a person without devices, asked by the person';
const DEVICES = 'a device of a person, asked by an admin';

const NODES_CONTROL = 'nodes-control';

/**
 * Screenshots of the Network access page inside the shell (`openRoute`), in the Nodes UI
 * (`/nodes/-/network-access`, qits-6223). Every answer is nodes-control's (or qits-idp's for user
 * subjects and device tokens) golden master.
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

  interface NetworkState {
    readonly entrance?: string;
    /** The state whose devices are listed; null when the list cannot be read. */
    readonly devices?: string | null;
    /** The frame's `listNodes` state (`ActiveSwarmNodes`); `'refused'` tests a non-admin 403. */
    readonly nodeList?: string;
  }

  async function render({ entrance = OPEN, devices = DEVICES, nodeList }: NetworkState = {}) {
    await page.viewport(1140, 900);
    const opened = await openRoute('/nodes/-/network-access', nodeList ? { nodeList } : {});
    const list = http.expectOne('/nodes/api/devices?removed=true');
    if (devices === null) list.flush(null, { status: 502, statusText: 'Bad Gateway' });
    else list.flush(await goldenMaster(devices, 'listDevices', NODES_CONTROL));
    http
      .expectOne('/nodes/api/device-entrance')
      .flush(await goldenMaster(entrance, 'getDeviceEntrance', NODES_CONTROL));
    await opened.settled();
    for (const names of http.match('/idp/api/user-subjects')) {
      names.flush(
        await goldenMaster('an admin signed in to the CLI', 'listUserSubjects', 'qits-idp'),
      );
    }
    await opened.settled();
    return opened;
  }

  it.each(['loaded', 'shell menus'])(
    'lists the devices and add device form (%s)',
    async (picture) => {
      const opened = await render();
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('list', { name: 'Devices' })).toBeVisible();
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
    const opened = await render();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Mine' }).click();
    await commands.parkPointer();
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('mine', { kind: 'DATA' });
  });

  it('lists only removed devices when Removed is chosen', async () => {
    const opened = await render();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Removed' }).click();
    await commands.parkPointer();
    await opened.settled();
    await expect.element(view).toMatchTextContent('No device was removed.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('removed', { kind: 'NO_DATA' });
  });

  it('asks before removing a device', async () => {
    const opened = await render();
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'Remove', exact: true }));
    await commands.parkPointer();
    await expect.element(view).toMatchTextContent('goes offline within seconds');
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('remove-device', { kind: 'DATA' });
  });

  it('says that the entrance is closed for devices', async () => {
    const opened = await render({ entrance: CLOSED, devices: DEVICES });
    await expect
      .element(
        page
          .elementLocator(opened.page)
          .getByRole('alert')
          .filter({ hasText: 'The entrance for devices is closed, so devices cannot connect.' }),
      )
      .toBeVisible();
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('new-network-closed', { kind: 'DATA' });
  });

  it('shows a load failure when the devices cannot be read', async () => {
    const opened = await render({ devices: null });
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('The devices could not be read.');
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('devices-not-read', { kind: 'ERROR' });
  });

  it('offers the Android app with its version when latest.json is read', async () => {
    latest = () => new Response(JSON.stringify({ name: 'qits.apk', version: '2026.1218.1' }));
    const opened = await render();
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
    const opened = await render();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('heading', { name: 'Android app' })).toBeVisible();
    await expect.element(view).toMatchTextContent('The newest version downloads from this link.');
  });

  async function fitWholePage(opened: OpenedRoute) {
    const width = window.innerWidth;
    await page.viewport(390, 844);
    await opened.settled();
    const height = opened.frame.scrollHeight;
    await page.viewport(width, Math.max(height, 900) + 40);
    await opened.settled();
  }

  it('offers Add device with a name typed', async () => {
    const opened = await render({ entrance: OPEN });
    const view = page.elementLocator(opened.page);
    await userEvent.fill(view.getByRole('textbox', { name: 'Device name' }), 'phone');
    await expect.element(view.getByRole('button', { name: 'Add', exact: true })).toBeEnabled();
    await expect.element(view).toMatchTextContent('only its public key is sent');
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('add-device', { kind: 'DATA' });
  });

  it('shows the config of a device added once', async () => {
    const opened = await render({ entrance: OPEN, devices: CLOSED });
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
    const opened = await render({ entrance: OPEN });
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
    await fitWholePage(opened);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('device-link', { kind: 'DATA' });
  });

  it('renders cleanly for a non-admin when /nodes/api/nodes returns 403 (qits-6223)', async () => {
    const opened = await render({ nodeList: 'refused' });
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('list', { name: 'Devices' })).toBeVisible();
    await expect.element(view.getByRole('heading', { name: 'Add device' })).toBeVisible();
    const sidebar = page.getByRole('navigation', { name: 'qits' });
    await expect
      .element(sidebar.getByRole('link', { name: 'Network access', exact: true }))
      .toHaveAttribute('aria-current', 'page');
    await expect
      .element(sidebar.getByRole('link', { name: 'Overview', exact: true }))
      .not.toHaveAttribute('aria-current');
    await expect.element(view.getByRole('alert', { includeHidden: true })).not.toBeInTheDocument();
  });
});
