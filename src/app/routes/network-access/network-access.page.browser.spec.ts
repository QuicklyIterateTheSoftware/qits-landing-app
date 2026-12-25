import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { ANDROID_APP_FETCH } from '$core/network-access/android-app';
import { WIREGUARD_KEYS } from '$core/network-access/wireguard-keys';
import { goldenMaster, goldenMasterString } from '../../../testing/browser/golden-master';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';
import { openRoute, provideAppRoute, type OpenedRoute } from '../../../testing/browser/app-route';
import { shootShellMenus } from '../../../testing/browser/shell-menus';
import { fixedWireGuardKeys } from '../../../testing/wireguard-keys';

/**
 * Screenshots of the Network access pane inside the shell (`openRoute`), with no project open.
 * Every answer is qits-network-access' golden master: the recorded device peer, the recorded node
 * and the announced private edge; the edge's 404 (none announced yet, as live today) is a status
 * only.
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

  beforeEach(() => {
    latest = () => new Response('not found', { status: 404 });
    TestBed.configureTestingModule({
      providers: [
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
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  async function render(edge: 'announced' | 'none') {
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
    const request = http.expectOne('/network-access/api/private-edge');
    if (edge === 'none') request.flush(null, { status: 404, statusText: 'Not Found' });
    else {
      request.flush(
        await goldenMaster('an announced private edge', 'getPrivateEdge', 'qits-network-access'),
      );
    }
    await opened.settled();
    return opened;
  }

  it.each(['loaded', 'shell menus'])(
    'lists the peers, the private edge and the connect line (%s)',
    async (picture) => {
      const opened = await render('announced');
      const view = page.elementLocator(opened.page);
      await expect
        .element(view.getByRole('table', { name: 'Managed by hand' }))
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

  it('open-onboarding-from-network-access open: the onboarding link beside Add device opens the Onboarding page', async () => {
    const opened = await render('announced');
    const view = page.elementLocator(opened.page);
    const link = view.getByRole('link', {
      name: 'A device without a tunnel? Mint an onboarding token',
    });
    await expect.element(link).toHaveAttribute('href', '/onboarding');
    await link.click();
    // The Onboarding page's own reads are its spec's: answered here with a 404, a status only.
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-onboarding-from-network-access:open',
    ]);
    expect(TestBed.inject(Router).url).toBe('/onboarding');
  });

  it('lists only the visitor’s own peers when Mine is chosen', async () => {
    const opened = await render('announced');
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Mine' }).click();
    await commands.parkPointer();
    await opened.idle();
    http
      .expectOne('/network-access/api/peers?owner=me')
      .flush(
        await goldenMaster(
          'a device peer behind an announced private edge',
          'getPeers',
          'qits-network-access',
        ),
      );
    await opened.settled();
    await expect.element(view).toMatchTextContent('laptop');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('mine', { kind: 'DATA' });
  });

  it('lists only revoked peers when Revoked is chosen', async () => {
    const opened = await render('announced');
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'Revoked' }).click();
    await commands.parkPointer();
    await opened.settled();
    await expect.element(view.getByRole('cell', { name: 'laptop' })).not.toBeInTheDocument();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('revoked', { kind: 'NO_DATA' });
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
      .toMatchTextContent('Install, then enroll the app with a device token.');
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
