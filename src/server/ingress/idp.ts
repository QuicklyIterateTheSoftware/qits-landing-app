import type { KeyObject } from 'node:crypto';
import { parseJwks } from './jwt';

/**
 * The gate's calls to qits-idp, ported from qits-ingress-core's `Idp`, `IdpCalls` and `IdpKeys`
 * (qits-3260): the key set for offline JWT checks, the `client_credentials` grant, token and
 * session introspection. Introspection authenticates with this app's own idp client.
 */

/** Where idp is and who this app is to it. */
export interface IdpSettings {
  /** The base this process dials, without a trailing slash: `https://idp.qits.<domain>/idp`. */
  readonly dialBase: string;
  /** The one accepted `iss`: `https://idp.qits.<domain>`. */
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
}

export interface IdpTimings {
  /** One attempt's bound. */
  readonly callTimeoutMs: number;
  /** How long a call that did not reach idp is tried again before idp counts as unreachable. */
  readonly retryWindowMs: number;
  /** The shortest gap between two key set fetches. */
  readonly jwksCooldownMs: number;
}

export const DEFAULT_TIMINGS: IdpTimings = {
  callTimeoutMs: 5_000,
  retryWindowMs: 45_000,
  jwksCooldownMs: 5_000,
};

/** idp's answer: its status and body. */
export interface Answer {
  readonly status: number;
  readonly body: string;
}

/** idp could not be asked: the network, not a verdict. Answered 503, never 401. */
export class IdpUnreachable extends Error {}

/** idp publishes no key with this `kid`: a verdict about the token. */
export class UnknownKey extends Error {}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class IdpCalls {
  private readonly own: string;

  constructor(
    readonly settings: IdpSettings,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly timings: IdpTimings = DEFAULT_TIMINGS,
  ) {
    const pair = `${settings.clientId}:${settings.clientSecret}`;
    this.own = `Basic ${Buffer.from(pair, 'utf8').toString('base64')}`;
  }

  /** A caller's Basic credential, relayed as it came, for `client_credentials`; no audience. */
  grant(authorization: string): Promise<Answer> {
    return this.patiently(`${this.settings.dialBase}/token`, {
      method: 'POST',
      headers: {
        Authorization: authorization,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: 'grant_type=client_credentials',
    });
  }

  /** What a `qits_tok_` value stands for. */
  introspectToken(token: string): Promise<Answer> {
    return this.introspect(`${this.settings.dialBase}/api/tokens/introspect`, token);
  }

  /** Whether a `qits-session` cookie is live. */
  introspectSession(cookie: string): Promise<Answer> {
    return this.introspect(`${this.settings.dialBase}/api/sessions/introspect`, cookie);
  }

  /** A GET without retries, for discovery and the key set. */
  async get(url: string): Promise<Answer> {
    const response = await this.fetchFn(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(this.timings.callTimeoutMs),
    });
    return { status: response.status, body: await response.text() };
  }

  private introspect(url: string, value: string): Promise<Answer> {
    return this.patiently(url, {
      method: 'POST',
      headers: {
        Authorization: this.own,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ token: value }),
    });
  }

  /** Repeats a call that got no answer, doubling the wait, until the retry window runs out. */
  private async patiently(url: string, init: RequestInit): Promise<Answer> {
    const deadline = Date.now() + this.timings.retryWindowMs;
    let backoff = 200;
    for (;;) {
      try {
        const response = await this.fetchFn(url, {
          ...init,
          signal: AbortSignal.timeout(this.timings.callTimeoutMs),
        });
        return { status: response.status, body: await response.text() };
      } catch (error) {
        if (Date.now() + backoff >= deadline) {
          const reason = error instanceof Error ? error.message : String(error);
          throw new IdpUnreachable(`${new URL(url).pathname} could not be reached: ${reason}`);
        }
        await sleep(backoff);
        backoff = Math.min(backoff * 2, 2_000);
      }
    }
  }
}

/**
 * idp's published signing keys, fetched on demand. The key set's address is the `jwks_uri` of the
 * discovery document, moved onto the dial origin. An unknown `kid` fetches again at most once per
 * cooldown; concurrent misses share one fetch.
 */
export class IdpKeys {
  private keys = new Map<string, KeyObject>();
  private lastFetch = 0;
  private jwksUri: string | null = null;
  private inFlight: Promise<Map<string, KeyObject>> | null = null;

  constructor(
    private readonly calls: IdpCalls,
    private readonly timings: IdpTimings = DEFAULT_TIMINGS,
    private readonly now: () => number = Date.now,
  ) {}

  /** The key for `kid`; rejects with {@link UnknownKey}, or with anything else when unreadable. */
  async find(kid: string): Promise<KeyObject> {
    const known = this.keys.get(kid);
    if (known) return known;
    const fetched = await this.refresh();
    const key = fetched.get(kid);
    if (!key) throw new UnknownKey(`no published key with kid ${kid}`);
    return key;
  }

  private refresh(): Promise<Map<string, KeyObject>> {
    if (this.inFlight) return this.inFlight;
    if (this.now() - this.lastFetch < this.timings.jwksCooldownMs) {
      return Promise.resolve(this.keys);
    }
    const fetch = this.fetchKeys().then(
      (keys) => {
        this.keys = keys;
        return keys;
      },
      (error: unknown) => {
        this.jwksUri = null;
        console.warn(`qits-landing ingress: could not read idp's signing keys: ${String(error)}`);
        throw error;
      },
    );
    this.inFlight = fetch.finally(() => {
      this.inFlight = null;
      this.lastFetch = this.now();
    });
    return this.inFlight;
  }

  private async fetchKeys(): Promise<Map<string, KeyObject>> {
    if (!this.jwksUri) {
      const base = this.calls.settings.dialBase;
      const discovery = await this.calls.get(`${base}/.well-known/openid-configuration`);
      if (discovery.status !== 200) throw new Error(`discovery answered ${discovery.status}`);
      const document = JSON.parse(discovery.body) as { jwks_uri?: unknown; issuer?: unknown };
      if (typeof document.jwks_uri !== 'string' || !document.jwks_uri) {
        throw new Error("idp's discovery document names no jwks_uri");
      }
      if (typeof document.issuer === 'string' && document.issuer !== this.calls.settings.issuer) {
        console.warn(
          `qits-landing ingress: idp calls itself ${document.issuer}, but this app accepts only ` +
            `${this.calls.settings.issuer}: its tokens will be refused`,
        );
      }
      this.jwksUri = onDialOrigin(document.jwks_uri, base);
    }
    const jwks = await this.calls.get(this.jwksUri);
    if (jwks.status !== 200) throw new Error(`${this.jwksUri} answered ${jwks.status}`);
    return parseJwks(JSON.parse(jwks.body));
  }
}

/** The `jwks_uri`'s path and query on the dial origin: idp names itself, this process dials. */
export function onDialOrigin(jwksUri: string, dialBase: string): string {
  const jwks = new URL(jwksUri);
  return `${new URL(dialBase).origin}${jwks.pathname}${jwks.search}`;
}
