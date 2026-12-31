import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { client as idpClient } from '../../../api/idp/client.gen';
import { provideHeyApiClient } from '../../../api/idp/client/client.gen';
import { IdpUsersPage } from './idp-users.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));
const USERS = '/idp/api/users';
const INVITATIONS = '/idp/api/register-tokens';

const SAMPLE_USERS = [
  { username: 'alice', createdAt: '2026-01-01T00:00:00Z', roles: ['qits:admin'] },
  { username: 'bob', createdAt: '2026-01-02T00:00:00Z', roles: [] },
];

const SAMPLE_INVITATIONS = [
  {
    id: 'inv-open',
    state: 'OPEN',
    purpose: 'INVITATION',
    userId: 'u-1',
    username: null,
    deviceName: null,
    joinedAt: null,
    mintedBy: 'user:alice',
    mintedByName: 'alice',
    createdAt: '2026-01-01T00:00:00Z',
    expiresAt: '2026-01-02T00:00:00Z',
    consumedAt: null,
    createdUserId: null,
    createdUsername: null,
    revokedAt: null,
    revokedBy: null,
    revokedByName: null,
  },
  {
    id: 'inv-used',
    state: 'USED',
    purpose: 'INVITATION',
    userId: 'u-2',
    username: null,
    deviceName: 'laptop',
    joinedAt: '2026-01-01T01:00:00Z',
    mintedBy: 'user:alice',
    mintedByName: 'alice',
    createdAt: '2026-01-01T00:00:00Z',
    expiresAt: '2026-01-02T00:00:00Z',
    consumedAt: '2026-01-01T02:00:00Z',
    createdUserId: 'u-2',
    createdUsername: 'bob',
    revokedAt: null,
    revokedBy: null,
    revokedByName: null,
  },
  {
    id: 'inv-device-revoked',
    state: 'REVOKED',
    purpose: 'DEVICE',
    userId: 'u-3',
    username: null,
    deviceName: 'phone',
    joinedAt: null,
    mintedBy: 'user:alice',
    mintedByName: 'alice',
    createdAt: '2026-01-01T00:00:00Z',
    expiresAt: '2026-01-02T00:00:00Z',
    consumedAt: null,
    createdUserId: null,
    createdUsername: null,
    revokedAt: '2026-01-01T03:00:00Z',
    revokedBy: 'user:alice',
    revokedByName: 'alice',
  },
];

describe('IdpUsersPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<IdpUsersPage>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideHeyApiClient(idpClient)],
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
    users: object[] | number = SAMPLE_USERS,
    invitations: object[] | number = SAMPLE_INVITATIONS,
  ): Promise<HTMLElement> {
    fixture = TestBed.createComponent(IdpUsersPage);
    fixture.detectChanges();
    await settle();

    const usersReq = http.expectOne(USERS);
    if (typeof users === 'number') {
      usersReq.flush(
        users === 403 ? { error: 'access_denied', error_description: 'qits:admin required' } : null,
        { status: users, statusText: 'Error' },
      );
    } else {
      usersReq.flush(users);
    }

    const invReq = http.expectOne(INVITATIONS);
    if (typeof invitations === 'number') {
      invReq.flush(
        invitations === 403
          ? { error: 'access_denied', error_description: 'qits:admin required' }
          : null,
        { status: invitations, statusText: 'Error' },
      );
    } else {
      invReq.flush(invitations);
    }

    await settle();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function button(el: HTMLElement, label: string): HTMLButtonElement {
    const found = Array.from(el.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === label,
    );
    if (!found) throw new Error(`Button "${label}" not found`);
    return found;
  }

  it('renders users and invitations natively without any iframe', async () => {
    const el = await mount();
    expect(el.querySelector('iframe')).toBeNull();
    expect(el.textContent).toContain('alice');
    expect(el.textContent).toContain('qits:admin');
    expect(el.textContent).toContain('bob');
    expect(el.textContent).toContain('qits users delete');

    const openRow = el.querySelector('[data-invitation="inv-open"]')!;
    expect(openRow.classList.contains('text-fg-muted')).toBe(false);
    expect(openRow.textContent).toContain('Open');
    expect(openRow.textContent).toContain('A new person');
    expect(openRow.querySelector('button')?.textContent?.trim()).toBe('Revoke');

    const usedRow = el.querySelector('[data-invitation="inv-used"]')!;
    expect(usedRow.classList.contains('text-fg-muted')).toBe(true);
    expect(usedRow.textContent).toContain('A new person (laptop)');
    expect(usedRow.textContent).toContain('bob');
    expect(usedRow.querySelector('button')).toBeNull();

    const revokedRow = el.querySelector('[data-invitation="inv-device-revoked"]')!;
    expect(revokedRow.classList.contains('text-fg-muted')).toBe(true);
    expect(revokedRow.textContent).toContain('A device of a deleted user (phone)');
    expect(revokedRow.textContent).toContain('by alice');
  });

  it('shows empty states when both lists are empty', async () => {
    const el = await mount([], []);
    expect(el.querySelector('[data-users-empty]')?.textContent).toContain('There are no users.');
    expect(el.querySelector('[data-invitations-empty]')?.textContent).toContain(
      'Nobody has been invited yet.',
    );
  });

  it('shows 403 permission messages for non-admin accounts', async () => {
    const el = await mount(403, 403);
    expect(el.querySelector('[data-users-forbidden]')?.textContent).toContain(
      'Only an account with the qits:admin role can see the users.',
    );
    expect(el.querySelector('[data-invitations-forbidden]')?.textContent).toContain(
      'Only an account with the qits:admin role can see the invitations.',
    );
  });

  it('reloads both users and invitations on Refresh', async () => {
    const el = await mount([], []);
    button(el, 'Refresh').click();
    await settle();
    http.expectOne(USERS).flush(SAMPLE_USERS);
    http.expectOne(INVITATIONS).flush(SAMPLE_INVITATIONS);
    await settle();
    fixture.detectChanges();
    expect(el.textContent).toContain('alice');
  });

  it('mints a public invitation link with CLI SHA-256 hashes, never as <a href>, and clears on Done', async () => {
    const sha256 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const el = await mount(SAMPLE_USERS, []);

    button(el, 'Invite a person').click();
    await settle();

    const post = http.expectOne({ method: 'POST', url: INVITATIONS });
    expect(post.request.body).toEqual({ connect: true });
    post.flush(
      {
        id: 'inv-new',
        token: 'secret-token',
        createdAt: '2026-01-01T00:00:00Z',
        expiresAt: '2026-01-02T00:00:00Z',
        privateUrl: 'https://idp.private.test/connect#secret',
        publicUrl: 'https://idp.public.test/connect#secret',
        publicOpen: true,
        cliDownloads: [{ platform: 'linux-amd64', version: '2026.1231.1', sha256 }],
      },
      { status: 201, statusText: 'Created' },
    );
    await settle();
    fixture.detectChanges();
    await settle();
    http.expectOne(INVITATIONS).flush(SAMPLE_INVITATIONS);
    await settle();
    fixture.detectChanges();

    expect(el.querySelector('[data-invitation-warning]')?.getAttribute('role')).toBe('note');
    const linkBox = el.querySelector('[data-invitation-link]')!;
    expect(linkBox.querySelector('a')).toBeNull();
    expect(linkBox.textContent).toContain('https://idp.public.test/connect#secret');
    expect(linkBox.textContent).toContain('Copy the link');
    expect(el.querySelector('[data-invitation-private]')).toBeNull();
    expect(el.querySelector('[data-cli-downloads]')?.textContent).toContain(sha256);

    button(el, 'Done').click();
    fixture.detectChanges();
    expect(el.querySelector('[data-invitation-link]')).toBeNull();
  });

  it('falls back to privateUrl with danger alert when publicOpen is false and clears on destroy', async () => {
    const el = await mount(SAMPLE_USERS, []);
    button(el, 'Invite a person').click();
    await settle();

    http.expectOne({ method: 'POST', url: INVITATIONS }).flush(
      {
        id: 'inv-priv',
        token: 'secret-token',
        createdAt: '2026-01-01T00:00:00Z',
        expiresAt: '2026-01-02T00:00:00Z',
        privateUrl: 'https://idp.private.test/connect#priv',
        publicUrl: 'https://idp.public.test/connect#priv',
        publicOpen: false,
      },
      { status: 201, statusText: 'Created' },
    );
    await settle();
    fixture.detectChanges();
    await settle();
    http.expectOne(INVITATIONS).flush([]);
    await settle();
    fixture.detectChanges();

    expect(el.querySelector('[data-invitation-link]')?.textContent).toContain(
      'https://idp.private.test/connect#priv',
    );
    expect(el.querySelector('[data-invitation-private]')?.getAttribute('role')).toBe('alert');
    expect(el.querySelector('[data-invitation-private]')?.textContent).toContain(
      'The public page does not answer now',
    );

    const instance = fixture.componentInstance as unknown as { invited: () => unknown };
    expect(instance.invited()).not.toBeNull();
    fixture.destroy();
    expect(instance.invited()).toBeNull();
  });

  it('shows 403 and generic error messages when minting an invitation fails', async () => {
    const el = await mount(SAMPLE_USERS, []);
    button(el, 'Invite a person').click();
    await settle();

    http
      .expectOne({ method: 'POST', url: INVITATIONS })
      .flush(
        { error: 'access_denied', error_description: 'qits:admin required' },
        { status: 403, statusText: 'Forbidden' },
      );
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[data-invite-failure]')?.textContent).toContain(
      'Only an account with the qits:admin role can invite a person.',
    );

    button(el, 'Invite a person').click();
    await settle();
    http
      .expectOne({ method: 'POST', url: INVITATIONS })
      .flush(null, { status: 500, statusText: 'Internal Server Error' });
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[data-invite-failure]')?.textContent).toContain(
      'No invitation could be made. Try again in a minute.',
    );
  });

  it('asks inline confirmation before revoking an open invitation and handles 409 conflict', async () => {
    const el = await mount();
    button(el, 'Revoke').click();
    fixture.detectChanges();

    const question = el.querySelector<HTMLElement>('[data-revoke-question]')!;
    expect(question.getAttribute('role')).toBe('group');
    expect(question.textContent).toContain('alice');
    expect(document.activeElement).toBe(question);

    button(el, 'Keep it').click();
    fixture.detectChanges();
    expect(el.querySelector('[data-revoke-question]')).toBeNull();

    button(el, 'Revoke').click();
    fixture.detectChanges();
    button(el, 'Yes, revoke it').click();
    await settle();

    http
      .expectOne({ method: 'DELETE', url: `${INVITATIONS}/inv-open` })
      .flush(
        { error: 'conflict', error_description: 'the register token is not open any more' },
        { status: 409, statusText: 'Conflict' },
      );
    await settle();
    fixture.detectChanges();
    await settle();
    http.expectOne(INVITATIONS).flush(SAMPLE_INVITATIONS.slice(1));
    await settle();
    fixture.detectChanges();

    expect(el.querySelector('[data-revoke-failure]')?.textContent).toContain(
      'That invitation was not open any more. Nothing was revoked.',
    );
  });
});
