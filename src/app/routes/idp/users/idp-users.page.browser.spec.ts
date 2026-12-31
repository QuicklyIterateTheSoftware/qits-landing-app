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

const USERS = '/idp/api/users';
const INVITATIONS = '/idp/api/register-tokens';

const ADMIN = 'an admin signed in to the CLI';
const OPEN_INVITE = 'an open invitation, read by an admin signed in to the CLI';
const MINT_CONNECT = 'an admin signed in to the CLI making an invitation that connects a device';
const NOT_AN_ADMIN = 'a person without the admin role signed in to the CLI';

/**
 * Screenshots of the native IdP Users page (`/idp/users`, qits-6073) inside the shell
 * (`openRoute`), with no project open. Every answer is qits-idp's golden master, with no iframe.
 */
describe('IdpUsersPage (screenshots)', () => {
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
    return openRoute('/idp/users');
  }

  async function render() {
    const opened = await open();
    http.expectOne(USERS).flush(await goldenMaster(ADMIN, 'listUsers', 'qits-idp'));
    http
      .expectOne(INVITATIONS)
      .flush(await goldenMaster(OPEN_INVITE, 'listRegisterTokens', 'qits-idp'));
    await opened.settled();
    return { opened, view: page.elementLocator(opened.page) };
  }

  it.each(['users', 'shell menus'])(
    'lists users and invitations natively with Users current below IdP admin (%s)',
    async (picture) => {
      const { opened, view } = await render();
      expect(opened.page.querySelector('iframe')).toBeNull();
      await expect.element(view.getByRole('heading', { name: 'Users', exact: true })).toBeVisible();
      await expect.element(view.getByRole('table', { name: 'Users' })).toBeVisible();
      await expect.element(view.getByRole('table', { name: 'Invitations' })).toBeVisible();
      const navigation = page
        .elementLocator(opened.frame)
        .getByRole('navigation', { name: 'qits' });
      await expect
        .element(navigation.getByRole('link', { name: 'IdP admin', exact: true }))
        .toHaveAttribute('aria-current', 'true');
      await expect
        .element(navigation.getByRole('link', { name: 'Users', exact: true }))
        .toHaveAttribute('aria-current', 'page');
      if (picture === 'users') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('users', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'users');
      }
    },
  );

  it('mints a one-time invitation link and shows it without a clickable anchor', async () => {
    const { opened, view } = await render();
    await userEvent.click(view.getByRole('button', { name: 'Invite a person' }));
    await opened.settled();
    http
      .expectOne({ method: 'POST', url: INVITATIONS })
      .flush(await goldenMaster(MINT_CONNECT, 'mintRegisterToken', 'qits-idp'), {
        status: 201,
        statusText: 'Created',
      });
    await opened.settled();
    http
      .expectOne(INVITATIONS)
      .flush(await goldenMaster(OPEN_INVITE, 'listRegisterTokens', 'qits-idp'));
    await opened.settled();
    await commands.parkPointer();
    await expect.element(view.getByRole('button', { name: 'Copy the link' })).toBeVisible();
    expect(opened.page.querySelector('[data-invitation-link] a')).toBeNull();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('users-invited', { kind: 'DATA' });
  });

  it('shows inline confirmation before revoking an open invitation', async () => {
    const { opened, view } = await render();
    await userEvent.click(view.getByRole('button', { name: 'Revoke' }));
    await commands.parkPointer();
    await expect.element(view.getByRole('button', { name: 'Yes, revoke it' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('users-revoke-confirm', { kind: 'DATA' });
  });

  it('shows 403 permission messages for non-admin accounts', async () => {
    const opened = await open();
    http.expectOne(USERS).flush(await goldenMaster(NOT_AN_ADMIN, 'listUsers', 'qits-idp'), {
      status: 403,
      statusText: 'Forbidden',
    });
    http
      .expectOne(INVITATIONS)
      .flush(await goldenMaster(NOT_AN_ADMIN, 'listRegisterTokens', 'qits-idp'), {
        status: 403,
        statusText: 'Forbidden',
      });
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect
      .element(view)
      .toMatchTextContent('Only an account with the qits:admin role can see the users.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('users-forbidden', { kind: 'ERROR' });
  });

  it('fits within 390px phone viewport with zero horizontal overflow', async () => {
    const { opened } = await render();
    await page.viewport(390, 844);
    await opened.settled();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });
});
