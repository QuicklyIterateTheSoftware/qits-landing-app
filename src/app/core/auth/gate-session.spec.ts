import { DOCUMENT } from '@angular/common';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_SIGN_IN_FETCH } from '@qits/angular';
import { firstValueFrom } from 'rxjs';
import { PlatformOrigins } from '$core/platform/platform-origins';
import {
  GATE_CHECK_EVERY_MS,
  GATE_PROBE_PATH,
  gateRefusal,
  GateSession,
  gateSessionInterceptor,
  loginHref,
  RESUME_PATH,
} from './gate-session';

const IDP = 'https://idp.qits.example';
const LOGIN = `${IDP}/idp/login?return_host=qits.example&return_path=%2Flanding%2Fhealth`;
const REFUSAL = { error: 'authentication required', login: LOGIN } as const;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('gateRefusal', () => {
  it("reads the gate's 401 body, and nothing else", () => {
    expect(gateRefusal(401, REFUSAL)).toEqual(REFUSAL);
    expect(gateRefusal(403, REFUSAL)).toBeNull();
    expect(gateRefusal(401, { error: 'invalid_token' })).toBeNull();
    expect(gateRefusal(401, 'authentication required')).toBeNull();
    expect(gateRefusal(401, null)).toBeNull();
  });
});

describe('loginHref', () => {
  const location = { host: 'qits.example', pathname: '/projects/qits', search: '?a=1', hash: '#x' };

  it("keeps the gate's login page and returns to the page the visitor is on", () => {
    const href = new URL(loginHref(LOGIN, IDP, location)!);
    expect(href.origin + href.pathname).toBe(`${IDP}/idp/login`);
    expect(href.searchParams.get('return_host')).toBe('qits.example');
    expect(href.searchParams.get('return_path')).toBe('/projects/qits?a=1#x');
  });

  it("follows only the idp's own login page", () => {
    const href = new URL(loginHref('https://evil.example/idp/login', IDP, location)!);
    expect(href.origin).toBe(IDP);
    expect(href.searchParams.get('return_host')).toBe('qits.example');
  });

  it('answers nothing without an idp', () => {
    expect(loginHref(LOGIN, '', location)).toBeNull();
  });
});

describe('GateSession', () => {
  let fetch: ReturnType<typeof vi.fn>;
  let assign: ReturnType<typeof vi.fn>;
  let visibility: DocumentVisibilityState;

  function setUp(answers: (url: string) => Response | Promise<Response>): GateSession {
    fetch = vi.fn((input: string) => Promise.resolve(answers(input)));
    assign = vi.fn();
    visibility = 'visible';
    const document = {
      location: { assign, host: 'qits.example', pathname: '/projects/qits', search: '', hash: '' },
      get visibilityState() {
        return visibility;
      },
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: document },
        { provide: QITS_SIGN_IN_FETCH, useValue: fetch },
        { provide: PlatformOrigins, useValue: { api: () => IDP, page: () => IDP } },
        provideHttpClient(withInterceptors([gateSessionInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    return TestBed.inject(GateSession);
  }

  const urls = () => fetch.mock.calls.map(([url]) => url as string);

  it('renews a refused session silently, without leaving the page', async () => {
    const gate = setUp((url) =>
      url === GATE_PROBE_PATH ? json(401, REFUSAL) : new Response(null, { status: 204 }),
    );
    await gate.check();
    expect(urls()).toEqual([GATE_PROBE_PATH, `${IDP}${RESUME_PATH}`]);
    expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin' });
    expect(assign).not.toHaveBeenCalled();
  });

  it('does nothing while the gate lets the probe through, and asks at most once a while', async () => {
    const gate = setUp(() => json(200, { status: 'UP' }));
    await gate.check();
    await gate.check();
    expect(urls()).toEqual([GATE_PROBE_PATH]);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + GATE_CHECK_EVERY_MS + 1);
    await gate.check();
    expect(urls()).toEqual([GATE_PROBE_PATH, GATE_PROBE_PATH]);
    vi.restoreAllMocks();
  });

  it('follows the login back to this page when the idp refuses the renewal', async () => {
    const gate = setUp((url) =>
      url === GATE_PROBE_PATH ? json(401, REFUSAL) : json(401, { error: 'invalid_credentials' }),
    );
    await gate.check();
    expect(assign).toHaveBeenCalledTimes(1);
    const href = new URL(assign.mock.calls[0][0] as string);
    expect(href.origin + href.pathname).toBe(`${IDP}/idp/login`);
    expect(href.searchParams.get('return_path')).toBe('/projects/qits');
  });

  it('leaves a hidden tab where it is', async () => {
    const gate = setUp((url) =>
      url === GATE_PROBE_PATH ? json(401, REFUSAL) : json(401, { error: 'invalid_credentials' }),
    );
    visibility = 'hidden';
    expect(await gate.renew(REFUSAL)).toBe('refused');
    expect(assign).not.toHaveBeenCalled();
  });

  it('neither redirects nor gives up when the idp does not answer', async () => {
    const gate = setUp((url) => {
      if (url === GATE_PROBE_PATH) return json(401, REFUSAL);
      throw new TypeError('Failed to fetch');
    });
    expect(await gate.renew(REFUSAL)).toBe('unavailable');
    fetch.mockImplementation(() => Promise.resolve(new Response(null, { status: 502 })));
    expect(await gate.renew(REFUSAL)).toBe('unavailable');
    expect(assign).not.toHaveBeenCalled();
  });

  it('runs one renewal at a time', async () => {
    const gate = setUp(() => new Response(null, { status: 204 }));
    const [a, b] = await Promise.all([gate.renew(REFUSAL), gate.renew(REFUSAL)]);
    expect([a, b]).toEqual(['renewed', 'renewed']);
    expect(urls()).toEqual([`${IDP}${RESUME_PATH}`]);
  });

  describe('gateSessionInterceptor', () => {
    it('retries a call the gate refused once, after a silent renewal', async () => {
      setUp(() => new Response(null, { status: 204 }));
      const http = TestBed.inject(HttpTestingController);
      const answer = firstValueFrom(TestBed.inject(HttpClient).get('/api/config.json'));
      http
        .expectOne('/api/config.json')
        .flush(REFUSAL, { status: 401, statusText: 'Unauthorized' });
      await vi.waitFor(() => http.expectOne('/api/config.json').flush({ ok: true }));
      expect(await answer).toEqual({ ok: true });
      expect(urls()).toEqual([`${IDP}${RESUME_PATH}`]);
      http.verify();
    });

    it('passes the refusal on when the renewal is refused, and retries nothing', async () => {
      setUp(() => json(401, { error: 'invalid_credentials' }));
      const http = TestBed.inject(HttpTestingController);
      const answer = firstValueFrom(TestBed.inject(HttpClient).get('/api/config.json'));
      http
        .expectOne('/api/config.json')
        .flush(REFUSAL, { status: 401, statusText: 'Unauthorized' });
      await expect(answer).rejects.toMatchObject({ status: 401 });
      expect(assign).toHaveBeenCalledTimes(1);
      http.verify();
    });

    it('leaves any other 401 alone', async () => {
      setUp(() => new Response(null, { status: 204 }));
      const http = TestBed.inject(HttpTestingController);
      const answer = firstValueFrom(TestBed.inject(HttpClient).get('/api/x'));
      http.expectOne('/api/x').flush({ error: 'invalid_token' }, { status: 401, statusText: 'No' });
      await expect(answer).rejects.toMatchObject({ status: 401 });
      expect(fetch).not.toHaveBeenCalled();
      http.verify();
    });
  });
});
