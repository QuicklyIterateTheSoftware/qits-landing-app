import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { commands, page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';

const DEVICES = '/idp/api/devices';
const REMEMBERED = '/idp/api/remembered-devices';
const PASSKEYS = '/idp/api/passkeys';

const DEVICES_BEARER = 'a person signed in to the CLI and to git, read with a bearer';
const REMEMBERED_BEARER = 'a remembered device, read with a bearer';
const PASSKEYS_BEARER = 'a registered passkey, read with a bearer';
const LAST_PASSKEY_BEARER = 'a person whose only sign-in is one passkey, calling with a bearer';

/**
 * Screenshots of the native IdP Signed-in devices page (`/idp/devices`, qits-6073) inside the shell
 * (`openRoute`), with no project open. Every answer is qits-idp's golden master, with no iframe.
 */
describe('IdpDevicesPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  async function open(): Promise<OpenedRoute> {
    await page.viewport(1140, 900);
    return openRoute('/idp/devices');
  }

  async function render() {
    const opened = await open();
    http.expectOne(DEVICES).flush(await goldenMaster(DEVICES_BEARER, 'listDevices', 'qits-idp'));
    http
      .expectOne(REMEMBERED)
      .flush(await goldenMaster(REMEMBERED_BEARER, 'listRememberedDevices', 'qits-idp'));
    http.expectOne(PASSKEYS).flush(await goldenMaster(PASSKEYS_BEARER, 'listPasskeys', 'qits-idp'));
    await opened.settled();
    return { opened, view: page.elementLocator(opened.page) };
  }

  it.each(['devices', 'shell menus'])(
    'lists credential families, remembered browsers, and passkeys natively (%s)',
    async (picture) => {
      const { opened, view } = await render();
      expect(opened.page.querySelector('iframe')).toBeNull();
      await expect
        .element(view.getByRole('heading', { name: 'Signed-in devices', exact: true }))
        .toBeVisible();
      await expect.element(view.getByRole('table', { name: 'Credential families' })).toBeVisible();
      await expect.element(view.getByRole('table', { name: 'Remembered browsers' })).toBeVisible();
      await expect.element(view.getByRole('table', { name: 'Passkeys' })).toBeVisible();
      const navigation = page
        .elementLocator(opened.frame)
        .getByRole('navigation', { name: 'qits' });
      await expect
        .element(navigation.getByRole('link', { name: 'IdP admin', exact: true }))
        .toHaveAttribute('aria-current', 'true');
      await expect
        .element(navigation.getByRole('link', { name: 'Signed-in devices', exact: true }))
        .toHaveAttribute('aria-current', 'page');
      if (picture === 'devices') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('devices', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'devices');
      }
    },
  );

  it('shows the server 409 explanation when removing the last passkey is refused', async () => {
    const { opened, view } = await render();
    await userEvent.click(view.getByRole('button', { name: 'Remove' }).first());
    await opened.settled();
    http
      .expectOne((req) => req.method === 'DELETE' && req.url.startsWith(`${PASSKEYS}/`))
      .flush(await goldenMaster(LAST_PASSKEY_BEARER, 'deletePasskey', 'qits-idp'), {
        status: 409,
        statusText: 'Conflict',
      });
    await opened.settled();
    await commands.parkPointer();
    await expect
      .element(view.getByRole('alert'))
      .toMatchTextContent("this is the account's only way to sign in");
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('devices-last-passkey', { kind: 'ERROR' });
  });

  it('fits within 390px phone viewport with zero horizontal overflow', async () => {
    const { opened } = await render();
    await page.viewport(390, 844);
    await opened.settled();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });
});
