import type { IncomingHttpHeaders } from 'node:http';
import type { Request, RequestHandler, Response } from 'express';
import { carriesCredential, Credentials, isServiceBearer, NO_CREDENTIAL } from './credentials';
import { IdpCalls, IdpKeys, IdpUnreachable, type IdpSettings, type IdpTimings } from './idp';
import {
  admitsOrigin,
  callerOrigin,
  isLoopback,
  isNavigation,
  loginLocation,
  safeAuthority,
} from './origins';
import { ambiguous, matches, rawPath } from './paths';
import { cookieValue, SESSION_COOKIE, Sessions } from './sessions';

/**
 * The gate, ported from qits-ingress-core's `IngressFilter` (qits-3260). It denies by default; a
 * request passes when:
 *
 * 1. it carries a credential idp vouches for (see `Credentials`), handed on as `Bearer <JWT>`;
 * 2. it carries none and its path is anonymous (the health path);
 * 3. it carries none, its path is a session path, and its `qits-session` cookie is live at idp. A
 *    write or a WebSocket upgrade on the cookie alone also needs its page under the domain (403).
 *
 * Without either, a browser navigation goes to idp's login page (302) and anything else gets 401.
 * idp out of reach is 503 for a credential, never 401. A path with a dot segment or an escaped
 * backslash is 400, and so is one with an escaped slash outside the page prefixes. Every passing
 * request loses its `X-Qits-*` headers unless the caller presented a `qits:system` JWT itself.
 */

export interface GateOptions {
  /** The platform domain, lower case: the login page, the cookie and origin rules. */
  readonly domain: string;
  readonly idp: IdpSettings;
  /** Paths open without a credential: exact, or `/prefix/*`. */
  readonly anonymousPaths: readonly string[];
  /** Paths a live session cookie opens. */
  readonly sessionPaths: readonly string[];
  /** Page path prefixes below which an escaped slash is allowed. */
  readonly pagePrefixes: readonly string[];
  readonly fetchFn?: typeof fetch;
  readonly timings?: IdpTimings;
  readonly now?: () => number;
}

const LOGIN_PATH = '/idp/login';
const BEARER_MARKER = 'qits.bearer';

/** What a `qits:system` caller may state about its own call (qits-auth-core reads them). */
const SERVICE_ATTRIBUTION = [
  'x-qits-causation-id',
  'x-qits-caller',
  'x-qits-environment',
  'x-qits-origin-trace-id',
  'x-qits-on-behalf-of',
];

function header(headers: IncomingHttpHeaders, name: string): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value.join(', ') : value;
}

/** Strips the `X-Qits-*` namespace, keeps a service bearer's attribution, names the page. */
function applyReservedHeaders(req: Request, serviceBearer: boolean): void {
  const kept = new Map<string, string | string[]>();
  if (serviceBearer) {
    for (const name of SERVICE_ATTRIBUTION) {
      const value = req.headers[name];
      if (value !== undefined) kept.set(name, value);
    }
  }
  for (const name of Object.keys(req.headers)) {
    if (name.length > 'x-qits-'.length && name.startsWith('x-qits-')) delete req.headers[name];
  }
  for (const [name, value] of kept) req.headers[name] = value;
  const caller = callerOrigin(header(req.headers, 'origin'), header(req.headers, 'referer'));
  if (caller && req.headers['x-qits-caller'] === undefined) req.headers['x-qits-caller'] = caller;
}

function isUpgrade(req: Request): boolean {
  return (header(req.headers, 'upgrade') ?? '').toLowerCase() === 'websocket';
}

function offered(req: Request): string[] {
  return (header(req.headers, 'sec-websocket-protocol') ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** Moves the token after `qits.bearer` into `Authorization`; the marker stays offered. */
function moveToAuthorization(req: Request): boolean {
  const list = offered(req);
  const at = list.indexOf(BEARER_MARKER);
  if (at < 0 || at + 1 >= list.length || list[at + 1] === BEARER_MARKER) return false;
  const token = list[at + 1];
  req.headers['sec-websocket-protocol'] = [...list.slice(0, at + 1), ...list.slice(at + 2)].join(
    ', ',
  );
  req.headers.authorization = `Bearer ${token}`;
  return true;
}

function errors(code: string, message: string): string {
  return JSON.stringify({ errors: [{ code, message, detail: null }] });
}

/** The 401 for a caller without a good credential: a Bearer and a Basic challenge. */
function challenge(req: Request, res: Response, reason: string): void {
  const authority = safeAuthority(header(req.headers, 'host'));
  const bearer =
    `Bearer realm="${authority}"` + (reason === NO_CREDENTIAL ? '' : ',error="invalid_token"');
  res
    .status(401)
    .set('WWW-Authenticate', [bearer, `Basic realm="${authority}"`])
    .type('application/json; charset=utf-8')
    .send(errors('UNAUTHORIZED', 'authentication required'));
}

/** The 503 for a credential idp could not vouch for. */
function unavailable(res: Response): void {
  res
    .status(503)
    .set('Retry-After', '1')
    .type('application/json; charset=utf-8')
    .send(errors('UNAVAILABLE', 'the identity provider could not be reached'));
}

function plain(res: Response, status: number, text: string): void {
  res.status(status).type('text/plain; charset=utf-8').send(text);
}

export function ingressGate(options: GateOptions): RequestHandler {
  const fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
  const calls = new IdpCalls(options.idp, fetchFn, options.timings);
  const keys = new IdpKeys(calls, options.timings, options.now);
  const credentials = new Credentials(calls, keys, options.now);
  const sessions = new Sessions(calls, options.now);
  const loginOrigin = `https://idp.qits.${options.domain}`;

  /** A browser on a session path gets the login page or a 401 naming it; else the challenge. */
  const refuse = (req: Request, res: Response): void => {
    const fetchMode = header(req.headers, 'sec-fetch-mode');
    const accept = header(req.headers, 'accept');
    if (
      options.sessionPaths.length > 0 &&
      (fetchMode !== undefined || isNavigation(req.method, undefined, accept))
    ) {
      const location = loginLocation(
        loginOrigin,
        LOGIN_PATH,
        options.domain,
        header(req.headers, 'host'),
        req.originalUrl,
      );
      res.set('Cache-Control', 'no-store');
      if (isNavigation(req.method, fetchMode, accept)) {
        res.redirect(302, location);
        return;
      }
      res
        .status(401)
        .type('application/json; charset=utf-8')
        .send(JSON.stringify({ error: 'authentication required', login: location }));
      return;
    }
    challenge(req, res, NO_CREDENTIAL);
  };

  /** A safe read may rely on the cookie; a write or an upgrade only from a page under the domain. */
  const cookieMayAct = (req: Request): boolean => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !isUpgrade(req)) return true;
    const page = callerOrigin(header(req.headers, 'origin'), header(req.headers, 'referer'));
    return admitsOrigin(page, options.domain);
  };

  return (req, res, next) => {
    const path = rawPath(req.originalUrl);
    if (ambiguous(path, options.pagePrefixes)) {
      plain(res, 400, 'The path holds a dot segment or an escaped slash.\n');
      return;
    }
    if (isUpgrade(req) && offered(req).includes(BEARER_MARKER)) {
      const origin = header(req.headers, 'origin');
      if (!isLoopback(origin) && !admitsOrigin(origin, options.domain)) {
        plain(
          res,
          403,
          `The ${BEARER_MARKER} subprotocol is accepted from a loopback page or a page under the platform domain only.\n`,
        );
        return;
      }
      if (!moveToAuthorization(req)) {
        challenge(req, res, `no bearer token after ${BEARER_MARKER}`);
        return;
      }
    }
    const presented = req.headers.authorization;
    if (carriesCredential(presented)) {
      credentials.check(presented as string).then(
        (verdict) => {
          if ('refusal' in verdict) {
            challenge(req, res, verdict.refusal);
            return;
          }
          req.headers.authorization = `Bearer ${verdict.jwt}`;
          applyReservedHeaders(req, isServiceBearer(presented));
          next();
        },
        (error: unknown) => {
          if (error instanceof IdpUnreachable) {
            console.warn(`qits-landing ingress: ${error.message}; answered 503`);
            unavailable(res);
            return;
          }
          console.error('qits-landing ingress: could not check a credential', error);
          challenge(req, res, 'the credential could not be checked');
        },
      );
      return;
    }
    if (matches(path, options.anonymousPaths)) {
      applyReservedHeaders(req, false);
      next();
      return;
    }
    const cookie = matches(path, options.sessionPaths, options.pagePrefixes)
      ? cookieValue(header(req.headers, 'cookie'), SESSION_COOKIE)
      : null;
    if (cookie === null) {
      refuse(req, res);
      return;
    }
    if (!cookieMayAct(req)) {
      plain(
        res,
        403,
        'A session cookie opens a WebSocket or a write only for a page under the platform domain.\n',
      );
      return;
    }
    sessions.live(cookie).then(
      (live) => {
        if (!live) {
          refuse(req, res);
          return;
        }
        applyReservedHeaders(req, false);
        next();
      },
      (error: unknown) => {
        console.warn(`qits-landing ingress: could not introspect a session: ${String(error)}`);
        refuse(req, res);
      },
    );
  };
}
