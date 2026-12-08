import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable, PLATFORM_ID, provideEnvironmentInitializer } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { QITS_SIGN_IN_FETCH } from '@qits/angular';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { environment } from '../../../environments/environment';

/**
 * The door's session gate, kept open (qits-3506).
 *
 * The door (`qits.<domain>`) sits behind the edge's browser gate (`EdgeSessions`): a request with
 * no bearer passes only with a live `qits-session` cookie, and is otherwise answered 401
 * `{"error":"authentication required","login":"…"}` (a navigation gets a 302 instead). The app's
 * calls carry the bearer and live on refresh tokens, but its own files (`sw.js`, `ngsw.json`, the
 * chunks, `index.csr.html`) carry only the cookie, and the cookie dies after the idp's session TTL
 * (12 h) while nothing in the bearer sign-in renews it. The service worker serves the page from its
 * cache, so the first sign was a raw JSON answer.
 *
 * So this asks the gate itself, with a cookie-only probe of the door ({@link GATE_PROBE_PATH}), at
 * start, when the tab becomes visible and on navigation, at most once per
 * {@link GATE_CHECK_EVERY_MS}. A refused probe renews the session silently: the idp's `resume`
 * spends the remembered-device cookie (`qits-device`) for a fresh session, the same thing the idp's
 * login page does on its own. Only when the idp refuses that does the tab follow the gate's `login`,
 * back to the page it is on. An idp that does not answer changes nothing; the next trigger asks
 * again.
 */

/**
 * A path on the door the gate decides and the server answers cheaply. `ngsw-bypass` keeps the
 * service worker out of it, so the answer is the network's.
 */
export const GATE_PROBE_PATH = '/landing/health?ngsw-bypass=true';

/** The idp's silent renewal: spends the `qits-device` cookie for a fresh `qits-session`. */
export const RESUME_PATH = '/idp/api/auth/resume';

/** The idp's login page, where a refused renewal goes. */
export const LOGIN_PATH = '/idp/login';

/** How often the gate is asked at most. */
export const GATE_CHECK_EVERY_MS = 2 * 60_000;

/** The gate's refusal body. */
export interface GateRefusal {
  readonly error: 'authentication required';
  readonly login: string;
}

/** The gate's refusal, when `status` and `body` are one; else null. */
export function gateRefusal(status: number, body: unknown): GateRefusal | null {
  if (status !== 401 || !body || typeof body !== 'object') return null;
  const { error, login } = body as { error?: unknown; login?: unknown };
  return error === 'authentication required' && typeof login === 'string' ? { error, login } : null;
}

/** What a renewal came to. */
export type Renewal = 'renewed' | 'refused' | 'unavailable';

@Injectable({ providedIn: 'root' })
export class GateSession {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);
  private readonly fetch = inject(QITS_SIGN_IN_FETCH);
  private readonly idp = inject(PlatformOrigins).api('idp');

  private lastCheck = Number.NEGATIVE_INFINITY;
  private checking: Promise<void> | null = null;
  private renewing: Promise<Renewal> | null = null;
  private leaving = false;

  /** Asks the gate, unless it was asked within {@link GATE_CHECK_EVERY_MS}; renews when refused. */
  check(): Promise<void> {
    if (!this.browser || this.leaving) return Promise.resolve();
    if (this.checking) return this.checking;
    const now = Date.now();
    if (now - this.lastCheck < GATE_CHECK_EVERY_MS) return Promise.resolve();
    this.lastCheck = now;
    this.checking = this.probe()
      .then(async (refusal) => {
        if (refusal) await this.renew(refusal);
      })
      .finally(() => (this.checking = null));
    return this.checking;
  }

  /**
   * Renews the session silently; when the idp refuses, follows the gate's `login` back to this
   * page. One renewal at a time: a second caller gets the first one's answer.
   */
  renew(refusal: GateRefusal): Promise<Renewal> {
    if (!this.browser) return Promise.resolve('unavailable');
    this.renewing ??= this.resume()
      .then((renewal) => {
        if (renewal === 'refused') this.follow(refusal);
        return renewal;
      })
      .finally(() => (this.renewing = null));
    return this.renewing;
  }

  /** The gate's refusal of a cookie-only request, or null when it let it through (or no answer). */
  private async probe(): Promise<GateRefusal | null> {
    let response: Response;
    try {
      response = await this.fetch(GATE_PROBE_PATH, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
    } catch {
      return null;
    }
    if (response.status !== 401) return null;
    try {
      return gateRefusal(response.status, await response.json());
    } catch {
      return null;
    }
  }

  private async resume(): Promise<Renewal> {
    if (!this.idp) return 'unavailable';
    let response: Response;
    try {
      // No body and no header of its own: a simple request, so no preflight. The idp and the door
      // are the same site, so the idp's host-only `qits-device` cookie goes with it.
      response = await this.fetch(`${this.idp}${RESUME_PATH}`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
      });
    } catch {
      return 'unavailable';
    }
    if (response.ok) return 'renewed';
    return response.status >= 400 && response.status < 500 ? 'refused' : 'unavailable';
  }

  /**
   * Leaves for the login page, back to the page the visitor is on. A hidden tab stays: it asks
   * again when it is shown, and only then would the visitor see the login page anyway.
   */
  private follow(refusal: GateRefusal): void {
    if (this.leaving || this.document.visibilityState === 'hidden') return;
    const href = loginHref(refusal.login, this.idp, this.document.location);
    if (!href) return;
    this.leaving = true;
    this.document.location.assign(href);
  }
}

/**
 * The gate's `login` with `return_path` set to the page the visitor is on. Only the idp's own login
 * page is followed; any other address is replaced by it.
 */
export function loginHref(
  login: string,
  idp: string,
  location: Pick<Location, 'host' | 'pathname' | 'search' | 'hash'>,
): string | null {
  if (!idp) return null;
  let url: URL;
  try {
    url = new URL(login);
  } catch {
    url = new URL(`${idp}${LOGIN_PATH}`);
  }
  if (url.origin !== new URL(idp).origin || url.pathname !== LOGIN_PATH) {
    url = new URL(`${idp}${LOGIN_PATH}`);
  }
  const query = new URLSearchParams({
    return_host: url.searchParams.get('return_host') || location.host,
    return_path: `${location.pathname}${location.search}${location.hash}`,
  });
  return `${url.origin}${url.pathname}?${query}`;
}

/**
 * A call answered with the gate's refusal renews the session silently and is sent once more. Add it
 * after `qitsBearerInterceptor`, so the retry goes out as the bearer interceptor signed it.
 */
export const gateSessionInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isPlatformBrowser(inject(PLATFORM_ID))) return next(req);
  const gate = inject(GateSession);
  return next(req).pipe(
    catchError((error: unknown) => {
      const refusal =
        error instanceof HttpErrorResponse ? gateRefusal(error.status, error.error) : null;
      if (!refusal) return throwError(() => error);
      return from(gate.renew(refusal)).pipe(
        switchMap((renewal) => (renewal === 'renewed' ? next(req) : throwError(() => error))),
      );
    }),
  );
};

/**
 * Asks the gate at start, when the tab is shown again and on navigation (throttled). Deployed only:
 * under `ng serve` the page is not behind the gate.
 */
export function provideGateSession() {
  return provideEnvironmentInitializer(() => {
    if (!isPlatformBrowser(inject(PLATFORM_ID)) || environment.platformDomain) return;
    const gate = inject(GateSession);
    const document = inject(DOCUMENT);
    void gate.check();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void gate.check();
    });
    inject(Router).events.subscribe((event) => {
      if (event instanceof NavigationStart) void gate.check();
    });
  });
}
