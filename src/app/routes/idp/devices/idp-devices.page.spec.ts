import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { QITS_SIGN_IN, QITS_SIGN_IN_FETCH, QitsTokens } from '@qits/angular';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { client as idpClient } from '../../../api/idp/client.gen';
import { provideHeyApiClient } from '../../../api/idp/client/client.gen';
import { IDP_SIGN_OUT_ASSIGN } from '$core/idp/idp-sign-out';
import { SOFTWARE_KEY_AAGUID } from '$core/idp/idp-admin';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { IdpDevicesPage } from './idp-devices.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));
const DEVICES = '/idp/api/devices';
const REMEMBERED = '/idp/api/remembered-devices';
const PASSKEYS = '/idp/api/passkeys';
const IDP_ORIGIN = 'https://idp.qits.example.test';

const SAMPLE_DEVICES = [
  {
    id: 'fam-cli',
    clientId: 'qits-cli',
    kind: 'cli',
    createdAt: '2026-01-01T00:00:00Z',
    expiresAt: '2026-02-01T00:00:00Z',
    revokedAt: null,
    peerId: null,
  },
  {
    id: 'fam-workstation',
    clientId: 'qits-git-workstation',
    kind: 'workstation',
    createdAt: '2026-01-01T00:00:00Z',
    expiresAt: '2026-02-01T00:00:00Z',
    revokedAt: '2026-01-05T00:00:00Z',
    peerId: null,
  },
  {
    id: 'fam-android',
    clientId: 'qits-android',
    kind: 'android',
    createdAt: '2026-01-01T00:00:00Z',
    expiresAt: '2026-02-01T00:00:00Z',
    revokedAt: null,
    peerId: null,
  },
  {
    id: 'fam-spa',
    clientId: 'qits-spa',
    kind: 'spa',
    createdAt: '2026-01-01T00:00:00Z',
    expiresAt: '2026-02-01T00:00:00Z',
    revokedAt: null,
    peerId: null,
  },
  {
    id: 'fam-unknown',
    clientId: 'custom-client',
    kind: 'other',
    createdAt: '2026-01-01T00:00:00Z',
    expiresAt: '2026-02-01T00:00:00Z',
    revokedAt: null,
    peerId: null,
  },
];

const SAMPLE_REMEMBERED = [
  {
    id: 'rem-1',
    label: 'Firefox on Linux',
    createdAt: '2026-01-01T00:00:00Z',
    lastUsedAt: '2026-01-02T00:00:00Z',
    expiresAt: '2026-02-01T00:00:00Z',
    absoluteExpiresAt: '2026-03-01T00:00:00Z',
    current: true,
  },
];

const SAMPLE_PASSKEYS = [
  {
    credentialId: 'cred-1234567890abcdef',
    aaguid: SOFTWARE_KEY_AAGUID,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    credentialId: 'cred/with+chars',
    aaguid: '11111111-2222-3333-4444-555555555555',
    createdAt: '2026-01-02T00:00:00Z',
  },
];

describe('IdpDevicesPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<IdpDevicesPage>;
  let fetchSpy: ReturnType<typeof vi.fn>;
  let assignSpy: ReturnType<typeof vi.fn>;
  let tokensSpy: { logout: ReturnType<typeof vi.fn>; forgetUser: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    fetchSpy = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    assignSpy = vi.fn();
    tokensSpy = { logout: vi.fn(), forgetUser: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(idpClient),
        { provide: QITS_SIGN_IN, useValue: {} },
        { provide: QitsTokens, useValue: tokensSpy },
        { provide: QITS_SIGN_IN_FETCH, useValue: fetchSpy },
        { provide: IDP_SIGN_OUT_ASSIGN, useValue: assignSpy },
        provideTestPlatformOrigins({}, { idp: IDP_ORIGIN }),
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
      remembered?: object[] | null;
      passkeys?: object[] | null;
    } = {},
  ): Promise<HTMLElement> {
    fixture = TestBed.createComponent(IdpDevicesPage);
    fixture.detectChanges();
    await settle();

    const d = http.expectOne(DEVICES);
    if (options.devices === null) d.flush(null, { status: 500, statusText: 'Error' });
    else d.flush(options.devices ?? SAMPLE_DEVICES);

    const r = http.expectOne(REMEMBERED);
    if (options.remembered === null) r.flush(null, { status: 500, statusText: 'Error' });
    else r.flush(options.remembered ?? SAMPLE_REMEMBERED);

    const p = http.expectOne(PASSKEYS);
    if (options.passkeys === null) p.flush(null, { status: 500, statusText: 'Error' });
    else p.flush(options.passkeys ?? SAMPLE_PASSKEYS);

    await settle();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('renders credential families, remembered browsers, and passkeys without any iframe', async () => {
    const el = await mount();
    expect(el.querySelector('iframe')).toBeNull();

    expect(el.textContent).toContain('Command line');
    expect(el.textContent).toContain('Git workstation');
    expect(el.textContent).toContain('Android app');
    expect(el.textContent).toContain('Web browser');
    expect(el.textContent).toContain('custom-client');

    const revokedRow = el.querySelector('[data-device="fam-workstation"]')!;
    expect(revokedRow.classList.contains('text-fg-muted')).toBe(true);
    expect(revokedRow.textContent).toContain('Revoked');
    expect(revokedRow.querySelector('button')).toBeNull();

    const remRow = el.querySelector('[data-remembered="rem-1"]')!;
    expect(remRow.textContent).toContain('Firefox on Linux');
    expect(remRow.textContent).toContain('This device');

    const pk0 = el.querySelector('[data-passkey="cred-1234567890abcdef"]')!;
    expect(pk0.textContent).toContain('Software key');
    expect(pk0.textContent).toContain('cred-1234567…');
    expect(pk0.querySelector('[title="cred-1234567890abcdef"]')).toBeTruthy();

    const pk1 = el.querySelector('[data-passkey="cred/with+chars"]')!;
    expect(pk1.textContent).toContain('11111111-2222-3333-4444-555555555555');
  });

  it('shows empty states and load failures across all three sections', async () => {
    const el = await mount({ devices: [], remembered: [], passkeys: [] });
    expect(el.querySelector('[data-devices-empty]')?.textContent).toContain(
      'Nothing is signed in.',
    );
    expect(el.querySelector('[data-remembered-empty]')?.textContent).toContain(
      'No remembered browsers.',
    );
    expect(el.querySelector('[data-passkeys-empty]')?.textContent).toContain('No passkeys.');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(idpClient),
        { provide: QITS_SIGN_IN, useValue: {} },
        { provide: QitsTokens, useValue: tokensSpy },
        { provide: QITS_SIGN_IN_FETCH, useValue: fetchSpy },
        { provide: IDP_SIGN_OUT_ASSIGN, useValue: assignSpy },
        provideTestPlatformOrigins({}, { idp: IDP_ORIGIN }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const failed = await mount({ devices: null, remembered: null, passkeys: null });
    expect(failed.textContent).toContain('The list of devices could not be read.');
    expect(failed.textContent).toContain('The list of remembered browsers could not be read.');
    expect(failed.textContent).toContain('The list of passkeys could not be read.');
  });

  it('disables all family revoke buttons while one is in flight and reloads on success', async () => {
    const el = await mount();
    const families = el.querySelector('[data-families-section]')!;
    const buttons = Array.from(families.querySelectorAll('button'));
    buttons[0].click();
    fixture.detectChanges();

    for (const btn of Array.from(families.querySelectorAll('button'))) {
      expect(btn.disabled).toBe(true);
    }

    await settle();
    http
      .expectOne({ method: 'DELETE', url: `${DEVICES}/fam-cli` })
      .flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    fixture.detectChanges();
    await settle();
    http.expectOne(DEVICES).flush(SAMPLE_DEVICES);
    await settle();
    fixture.detectChanges();

    expect(el.querySelector('[data-device-revoke-failure]')).toBeNull();
  });

  it('relays 409 error_description on passkey removal and falls back when absent', async () => {
    const el = await mount();
    const pk0Btn = el.querySelector(
      '[data-passkey="cred-1234567890abcdef"] button',
    ) as HTMLButtonElement;
    pk0Btn.click();
    await settle();

    http.expectOne({ method: 'DELETE', url: `${PASSKEYS}/cred-1234567890abcdef` }).flush(
      {
        error: 'conflict',
        error_description: "this is the account's only way to sign in: set a password first",
      },
      { status: 409, statusText: 'Conflict' },
    );
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[data-passkey-remove-failure]')?.textContent).toContain(
      "this is the account's only way to sign in: set a password first",
    );

    const pk1Btn = el.querySelector('[data-passkey="cred/with+chars"] button') as HTMLButtonElement;
    pk1Btn.click();
    await settle();
    http
      .expectOne({ method: 'DELETE', url: `${PASSKEYS}/cred%2Fwith%2Bchars` })
      .flush({ error: 'conflict' }, { status: 409, statusText: 'Conflict' });
    await settle();
    fixture.detectChanges();
    expect(el.querySelector('[data-passkey-remove-failure]')?.textContent).toContain(
      'This is your only way to sign in. Set a password or add another passkey first.',
    );
  });

  it('signs out via cookie-only POST, clears tokens, and navigates to /idp/login even if POST fails', async () => {
    const el = await mount({ devices: [], remembered: [], passkeys: [] });
    const signOutBtn = Array.from(el.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Sign out',
    )!;
    signOutBtn.click();
    await settle();

    expect(fetchSpy).toHaveBeenCalledWith(`${IDP_ORIGIN}/idp/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    });
    expect(tokensSpy.logout).toHaveBeenCalledTimes(1);
    expect(tokensSpy.forgetUser).toHaveBeenCalledTimes(1);
    expect(assignSpy).toHaveBeenCalledWith(`${IDP_ORIGIN}/idp/login`);

    fetchSpy.mockRejectedValueOnce(new Error('offline'));
    signOutBtn.click();
    await settle();

    expect(tokensSpy.logout).toHaveBeenCalledTimes(2);
    expect(tokensSpy.forgetUser).toHaveBeenCalledTimes(2);
    expect(assignSpy).toHaveBeenCalledTimes(2);
  });
});
