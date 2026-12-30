import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { QITS_SIGN_IN, QitsTokens } from '@qits/angular';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import { SIGN_IN_POLL_MS } from '$core/workspaces/harness-logins';
import type { HarnessLoginsAnswer } from '$core/workspaces/harness-logins.consumes';
import { HarnessLogins } from './harness-logins';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const LOGINS_URL = '/workspaces/api/logins';
const SIGN_INS_URL = '/workspaces/api/sign-ins';
const SIGN_IN_ID = '00000000-0000-4000-8000-000000000099';

function jwtWithGroups(groups: readonly string[]): string {
  const header = btoa(JSON.stringify({ alg: 'none' }));
  const payload = btoa(JSON.stringify({ groups }));
  return `${header}.${payload}.sig`;
}

function loginsResponse(overrides?: Partial<HarnessLoginsAnswer>): HarnessLoginsAnswer {
  return {
    logins: [
      {
        harness: 'claude',
        held: true,
        usable: true,
        state: 'OK',
        expiresAt: '2026-12-31T12:00:00Z',
        refreshExpiresAt: null,
        idTokenEmail: 'owner@example.test',
        source: 'oauth',
        updatedAt: '2026-12-30T10:00:00Z',
        lastRefreshAt: null,
        lastRefreshError: null,
        activeSignInId: null,
      },
      {
        harness: 'agy',
        held: false,
        usable: false,
        state: 'MISSING',
        expiresAt: null,
        refreshExpiresAt: null,
        idTokenEmail: null,
        source: null,
        updatedAt: null,
        lastRefreshAt: null,
        lastRefreshError: 'refresh token expired',
        activeSignInId: null,
      },
    ],
    ...overrides,
  };
}

describe('HarnessLogins (qits-5830)', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<HarnessLogins>;

  function configure(groups: readonly string[]) {
    const token = jwtWithGroups(groups);
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
        { provide: QITS_SIGN_IN, useValue: {} },
        {
          provide: QitsTokens,
          useValue: {
            renewals: signal(0),
            subject: signal('user-1'),
            accessToken: () => Promise.resolve(token),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const row = (harness: 'claude' | 'agy') =>
    element().querySelector<HTMLElement>(`[data-harness-login="${harness}"]`)!;
  const redraw = async () => {
    for (let i = 0; i < 3; i++) {
      await settle();
      fixture.detectChanges();
    }
  };

  async function render(groups: readonly string[], answer = loginsResponse()) {
    configure(groups);
    fixture = TestBed.createComponent(HarnessLogins);
    await redraw();
    http.expectOne(LOGINS_URL).flush(answer);
    await redraw();
  }

  it('shows Claude and Antigravity status, email, expiry, and refresh error read-only for non-editors', async () => {
    await render(['qits:agent']);
    expect(row('claude').textContent).toContain('Claude Code');
    expect(row('claude').textContent).toContain('Signed in');
    expect(row('claude').textContent).toContain('owner@example.test');
    expect(row('claude').textContent).toContain('Expires');
    expect(row('claude').querySelector('button')).toBeNull();

    expect(row('agy').textContent).toContain('Antigravity');
    expect(row('agy').textContent).toContain('Signed out');
    expect(row('agy').textContent).toContain('Last refresh failed: refresh token expired');
    expect(row('agy').querySelector('button')).toBeNull();
  });

  it('drives an interactive sign-in for an admin: start, poll, submit code, reload logins on completion', async () => {
    await render(['qits:admin']);
    const agyRow = row('agy');
    const startBtn = Array.from(agyRow.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Sign in to Antigravity'),
    )!;
    expect(startBtn).toBeTruthy();

    vi.useFakeTimers();
    startBtn.click();
    await vi.advanceTimersByTimeAsync(0);
    const startReq = http.expectOne((r) => r.method === 'POST' && r.url === SIGN_INS_URL);
    expect(startReq.request.body).toEqual({ harness: 'agy' });
    startReq.flush(
      {
        signInId: SIGN_IN_ID,
        harness: 'agy',
        state: 'STARTING',
        url: null,
        detail: null,
        startedAt: '2026-12-30T15:00:00Z',
        updatedAt: '2026-12-30T15:00:00Z',
      },
      { status: 202, statusText: 'Accepted' },
    );
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(agyRow.textContent).toContain('Starting the sign-in…');

    await vi.advanceTimersByTimeAsync(SIGN_IN_POLL_MS);
    http.expectOne(`${SIGN_INS_URL}/${SIGN_IN_ID}`).flush({
      signInId: SIGN_IN_ID,
      harness: 'agy',
      state: 'AWAITING_CODE',
      url: 'https://accounts.google.com/o/oauth2/auth?state=abc',
      detail: null,
      startedAt: '2026-12-30T15:00:00Z',
      updatedAt: '2026-12-30T15:00:02Z',
    });
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    const link = agyRow.querySelector<HTMLAnchorElement>('a')!;
    expect(link.href).toContain('accounts.google.com');
    const input = agyRow.querySelector<HTMLInputElement>('input[name="code"]')!;
    input.value = 'auth-code-123';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const submitBtn = Array.from(agyRow.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Submit'),
    )!;
    submitBtn.click();
    await vi.advanceTimersByTimeAsync(0);
    const codeReq = http.expectOne(
      (r) => r.method === 'POST' && r.url === `${SIGN_INS_URL}/${SIGN_IN_ID}/code`,
    );
    expect(codeReq.request.body).toEqual({ code: 'auth-code-123' });
    codeReq.flush(
      {
        signInId: SIGN_IN_ID,
        harness: 'agy',
        state: 'AWAITING_CODE',
        url: 'https://accounts.google.com/o/oauth2/auth?state=abc',
        detail: null,
        startedAt: '2026-12-30T15:00:00Z',
        updatedAt: '2026-12-30T15:00:03Z',
      },
      { status: 202, statusText: 'Accepted' },
    );
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    await vi.advanceTimersByTimeAsync(SIGN_IN_POLL_MS);
    http.expectOne(`${SIGN_INS_URL}/${SIGN_IN_ID}`).flush({
      signInId: SIGN_IN_ID,
      harness: 'agy',
      state: 'COMPLETED',
      url: null,
      detail: null,
      startedAt: '2026-12-30T15:00:00Z',
      updatedAt: '2026-12-30T15:00:05Z',
    });
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();

    // Terminal state triggers a reload of `GET /workspaces/api/logins`.
    http.expectOne(LOGINS_URL).flush(loginsResponse());
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(agyRow.textContent).toContain('Signed in.');
  });

  it('cancels an active sign-in and reloads logins', async () => {
    await render(['qits:desk-admin']);
    const claudeRow = row('claude');
    const startBtn = Array.from(claudeRow.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Sign in to Claude Code again'),
    )!;
    startBtn.click();
    await settle();
    const startReq = http.expectOne((r) => r.method === 'POST' && r.url === SIGN_INS_URL);
    expect(startReq.request.body).toEqual({ harness: 'claude', renew: true });
    startReq.flush(
      {
        signInId: SIGN_IN_ID,
        harness: 'claude',
        state: 'AWAITING_CODE',
        url: 'https://claude.ai/oauth/authorize',
        detail: null,
        startedAt: '2026-12-30T15:00:00Z',
        updatedAt: '2026-12-30T15:00:01Z',
      },
      { status: 202, statusText: 'Accepted' },
    );
    await redraw();

    const cancelBtn = Array.from(claudeRow.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Cancel sign-in'),
    )!;
    cancelBtn.click();
    await settle();
    http
      .expectOne((r) => r.method === 'DELETE' && r.url === `${SIGN_INS_URL}/${SIGN_IN_ID}`)
      .flush(
        {
          signInId: SIGN_IN_ID,
          harness: 'claude',
          state: 'CANCELLED',
          url: null,
          detail: null,
          startedAt: '2026-12-30T15:00:00Z',
          updatedAt: '2026-12-30T15:00:02Z',
        },
        { status: 202, statusText: 'Accepted' },
      );
    await redraw();
    http.expectOne(LOGINS_URL).flush(loginsResponse());
    await redraw();
    expect(claudeRow.textContent).toContain('The sign-in was cancelled.');
  });
});
