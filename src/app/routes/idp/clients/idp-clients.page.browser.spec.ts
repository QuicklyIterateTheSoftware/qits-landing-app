import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';

const CLIENTS = '/idp/api/service-clients';
const ADMIN_CLIENT = 'a database service client, read by an admin signed in to the CLI';
const NOT_AN_ADMIN = 'a person without the admin role signed in to the CLI';

/**
 * Screenshots of the native IdP Clients page (`/idp/clients`, qits-6073) inside the shell
 * (`openRoute`), with no project open. Every answer is qits-idp's golden master, with no iframe.
 */
describe('IdpClientsPage (screenshots)', () => {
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
    return openRoute('/idp/clients');
  }

  async function render() {
    const opened = await open();
    http
      .expectOne(CLIENTS)
      .flush(await goldenMaster(ADMIN_CLIENT, 'listServiceClients', 'qits-idp'));
    await opened.settled();
    return { opened, view: page.elementLocator(opened.page) };
  }

  it.each(['clients', 'shell menus'])(
    'lists the service clients natively with Clients current below IdP admin (%s)',
    async (picture) => {
      const { opened, view } = await render();
      expect(opened.page.querySelector('iframe')).toBeNull();
      await expect
        .element(view.getByRole('heading', { name: 'Clients', exact: true }))
        .toBeVisible();
      await expect.element(view.getByRole('table', { name: 'Service clients' })).toBeVisible();
      const navigation = page
        .elementLocator(opened.frame)
        .getByRole('navigation', { name: 'qits' });
      await expect
        .element(navigation.getByRole('link', { name: 'IdP admin', exact: true }))
        .toHaveAttribute('aria-current', 'true');
      await expect
        .element(navigation.getByRole('link', { name: 'Clients', exact: true }))
        .toHaveAttribute('aria-current', 'page');
      if (picture === 'clients') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('clients', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'clients');
      }
    },
  );

  it('fits within 390px phone viewport with zero horizontal overflow', async () => {
    const { opened } = await render();
    await page.viewport(390, 844);
    await opened.settled();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });

  it('shows the 403 permission message for non-admin accounts', async () => {
    const opened = await open();
    http
      .expectOne(CLIENTS)
      .flush(await goldenMaster(NOT_AN_ADMIN, 'listServiceClients', 'qits-idp'), {
        status: 403,
        statusText: 'Forbidden',
      });
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect
      .element(view.getByRole('alert'))
      .toMatchTextContent('Only an account with the qits:admin role can see the service clients.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('clients-forbidden', { kind: 'ERROR' });
  });

  it('shows a load failure on 500 with Retry', async () => {
    const opened = await open();
    http.expectOne(CLIENTS).flush(null, { status: 500, statusText: 'Internal Server Error' });
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('button', { name: 'Retry' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('clients-unavailable', { kind: 'ERROR' });
  });
});
