import { createHash } from 'node:crypto';
import { IdpUnreachable, UnknownKey, type IdpCalls, type IdpKeys } from './idp';
import {
  audiences,
  expiry,
  parseJwt,
  problem,
  roles,
  signatureMatches,
  type SignedJwt,
} from './jwt';

/**
 * The credential check, ported from qits-ingress-core's `Credentials` (qits-3260). An accepted
 * credential leaves as `Authorization: Bearer <JWT>`:
 *
 * - Bearer JWT, and git's Basic `oauth2:<JWT>`: checked offline (RS256, issuer, expiry with 30 s
 *   skew, audience `qits-platform`, signature against idp's published key).
 * - Bearer `qits_tok_…`, or Basic with a `qits_tok_…` password: introspected at idp with this
 *   app's own client. idp's answer, a refusal too, is believed for 15 s.
 * - Basic client id and secret: spent at idp's token API as a `client_credentials` grant; an
 *   acceptance is believed up to 300 s, a refusal is not remembered.
 *
 * A refusal is a reason string; an idp that cannot be asked is {@link IdpUnreachable} (503).
 */

export const TOKEN_PREFIX = 'qits_tok_';
export const AUDIENCE = 'qits-platform';
export const SYSTEM_ROLE = 'qits:system';
export const NO_CREDENTIAL = 'no bearer token';
const TOKEN_REFUSED = 'the identity provider refused this token';
const CLOCK_SKEW_S = 30;
/** How close to its expiry a cached token stops being worth forwarding. */
const TOKEN_MARGIN_MS = 60_000;
const BASIC_TTL_MS = 300_000;
const TOKEN_TTL_MS = 15_000;
const CACHE_SIZE = 1024;

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** A bounded least-recently-used map: the keys come from callers. */
export class Lru<V> {
  private readonly map = new Map<string, V>();
  constructor(private readonly capacity = CACHE_SIZE) {}
  get(key: string): V | undefined {
    const value = this.map.get(key);
    if (value !== undefined) {
      this.map.delete(key);
      this.map.set(key, value);
    }
    return value;
  }
  set(key: string, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.capacity) this.map.delete(this.map.keys().next().value as string);
  }
  delete(key: string): void {
    this.map.delete(key);
  }
}

/** A credential as a cache key: the secret is never a map key or a log line. */
export function fingerprint(credential: string): string {
  return createHash('sha256').update(credential, 'utf8').digest('base64url');
}

function decodeBasic(credential: string): string | null {
  if (!credential || !BASE64.test(credential)) return null;
  return Buffer.from(credential, 'base64').toString('utf8');
}

export function isToken(value: string): boolean {
  return value.length > TOKEN_PREFIX.length && value.startsWith(TOKEN_PREFIX);
}

/** The `qits_tok_` value a Basic credential carries as its password, or null. */
export function tokenFromBasic(credential: string): string | null {
  const decoded = decodeBasic(credential);
  const colon = decoded?.indexOf(':') ?? -1;
  if (decoded === null || colon < 0) return null;
  const password = decoded.slice(colon + 1);
  return isToken(password) ? password : null;
}

/** The JWT of git's `oauth2:<JWT>` Basic credential, or null. */
export function oauth2Token(credential: string): string | null {
  const decoded = decodeBasic(credential);
  return decoded?.startsWith('oauth2:') && decoded.length > 'oauth2:'.length
    ? decoded.slice('oauth2:'.length)
    : null;
}

/** Whether this is base64 of `<id>:<secret>`, both non-empty. */
export function isClientCredentials(credential: string): boolean {
  const decoded = decodeBasic(credential);
  const colon = decoded?.indexOf(':') ?? -1;
  return decoded !== null && colon > 0 && colon < decoded.length - 1;
}

/** Whether the request carries a Bearer or Basic credential at all, whatever it says. */
export function carriesCredential(authorization: string | undefined): boolean {
  const scheme = (authorization ?? '').toLowerCase();
  return scheme.startsWith('bearer ') || scheme.startsWith('basic ');
}

/**
 * Whether the PRESENTED value is a Bearer JWT with `qits:system`. Asked only of a credential the
 * check accepted; a Basic pair or a `qits_tok_` value never is one.
 */
export function isServiceBearer(authorization: string | undefined): boolean {
  if (!authorization?.toLowerCase().startsWith('bearer ')) return false;
  const presented = authorization.slice('bearer '.length).trim();
  if (isToken(presented)) return false;
  try {
    return roles(parseJwt(presented)).includes(SYSTEM_ROLE);
  } catch {
    return false;
  }
}

/** The token's remaining life less the margin, capped by the TTL, never before now. */
function believeUntil(now: number, ttlMs: number, tokenExpiryMs: number | undefined): number {
  const usable = tokenExpiryMs === undefined ? 0 : tokenExpiryMs - now - TOKEN_MARGIN_MS;
  return now + Math.max(0, Math.min(ttlMs, usable));
}

/** The outcome of a check: the JWT to hand on, or the reason it was refused. */
export type Verdict = { readonly jwt: string } | { readonly refusal: string };

interface Believed {
  readonly audiences: unknown[];
  readonly jwt: string;
  readonly until: number;
}

interface Introspected {
  readonly audiences: unknown[];
  readonly jwt: string | null;
  readonly until: number;
  readonly refusal: string | null;
}

export class Credentials {
  private readonly basics = new Lru<Believed>();
  private readonly tokens = new Lru<Introspected>();

  constructor(
    private readonly calls: IdpCalls,
    private readonly keys: IdpKeys,
    private readonly now: () => number = Date.now,
  ) {}

  private get issuers(): string[] {
    return [this.calls.settings.issuer];
  }

  /** Judges one `Authorization` value. Rejects with {@link IdpUnreachable} when idp is away. */
  async check(authorization: string): Promise<Verdict> {
    if (authorization.toLowerCase().startsWith('basic ')) {
      const credential = authorization.slice('basic '.length).trim();
      const opaque = tokenFromBasic(credential);
      // Looked for first, so a token is never spent as a secret nor read as a JWT.
      if (opaque) return this.checkToken(opaque);
      const jwt = oauth2Token(credential);
      if (jwt) return this.checkBearer(jwt);
      return this.checkBasic(credential);
    }
    if (!authorization.toLowerCase().startsWith('bearer ')) return { refusal: NO_CREDENTIAL };
    const presented = authorization.slice('bearer '.length).trim();
    return isToken(presented) ? this.checkToken(presented) : this.checkBearer(presented);
  }

  /** Claims first, so a made-up `kid` cannot force a key fetch. */
  private async checkBearer(compact: string): Promise<Verdict> {
    let jwt: SignedJwt;
    try {
      jwt = parseJwt(compact);
    } catch (error) {
      return { refusal: (error as Error).message };
    }
    const wrong = problem(jwt, this.issuers, AUDIENCE, this.now() / 1000, CLOCK_SKEW_S);
    if (wrong) return { refusal: wrong };
    const verified = await this.verified(jwt, 'the token');
    return verified ? { refusal: verified } : { jwt: compact };
  }

  /** null when `kid`'s key signed `jwt`, else the reason. idp out of reach rejects. */
  private async verified(jwt: SignedJwt, what: string): Promise<string | null> {
    try {
      const key = await this.keys.find(jwt.kid ?? '');
      return signatureMatches(jwt, key) ? null : `${what}'s signature does not verify`;
    } catch (error) {
      if (error instanceof UnknownKey) {
        return what === 'the token' ? error.message : `${what}'s signing key is not published`;
      }
      throw new IdpUnreachable(`idp's signing keys could not be read: ${String(error)}`);
    }
  }

  private async checkBasic(credential: string): Promise<Verdict> {
    if (!isClientCredentials(credential)) {
      // Nothing to ask idp; asking would hold the caller through an outage.
      return { refusal: 'the credential is not a client id and a secret' };
    }
    const key = fingerprint(credential);
    const known = this.basics.get(key);
    if (known) {
      if (known.until > this.now()) return this.forward(known.audiences, known.jwt);
      this.basics.delete(key);
    }
    const grant = await this.calls.grant(`Basic ${credential}`);
    if (grant.status !== 200) {
      // Not remembered: a rotated secret must work the moment it is right.
      return { refusal: 'the identity provider refused these credentials' };
    }
    let issued: string;
    let minted: SignedJwt;
    try {
      issued = (JSON.parse(grant.body) as { access_token: string }).access_token;
      minted = parseJwt(issued);
    } catch {
      return { refusal: 'the identity provider issued no usable token' };
    }
    const wrong = problem(minted, this.issuers, null, this.now() / 1000, CLOCK_SKEW_S);
    if (wrong) return { refusal: wrong };
    const unverified = await this.verified(minted, 'the minted token');
    if (unverified) return { refusal: unverified };
    const exp = expiry(minted);
    const fresh: Believed = {
      audiences: audiences(minted),
      jwt: issued,
      until: believeUntil(this.now(), BASIC_TTL_MS, exp === undefined ? undefined : exp * 1000),
    };
    this.basics.set(key, fresh);
    return this.forward(fresh.audiences, fresh.jwt);
  }

  private async checkToken(token: string): Promise<Verdict> {
    const known = await this.introspectToken(token);
    if (known.refusal !== null || known.jwt === null) {
      return { refusal: known.refusal ?? TOKEN_REFUSED };
    }
    return this.forward(known.audiences, known.jwt);
  }

  /**
   * idp's answer about one token, cached. Only idp's own no is cached as a refusal; a 200 whose JWT
   * does not hold up is refused and asked about again.
   */
  private async introspectToken(token: string): Promise<Introspected> {
    const key = fingerprint(token);
    const known = this.tokens.get(key);
    if (known) {
      if (known.until > this.now()) return known;
      this.tokens.delete(key);
    }
    const refused = (reason: string, until = 0): Introspected => ({
      audiences: [],
      jwt: null,
      until,
      refusal: reason,
    });
    const answer = await this.calls.introspectToken(token);
    if (answer.status !== 200) {
      const no = refused(TOKEN_REFUSED, this.now() + TOKEN_TTL_MS);
      this.tokens.set(key, no);
      return no;
    }
    let issued: string;
    let expiresIn: number;
    let minted: SignedJwt;
    try {
      const body = JSON.parse(answer.body) as { accessToken: string; expiresIn?: unknown };
      issued = body.accessToken;
      expiresIn = typeof body.expiresIn === 'number' ? body.expiresIn : 0;
      minted = parseJwt(issued);
    } catch {
      return refused('the identity provider issued no usable token');
    }
    const wrong = problem(minted, this.issuers, null, this.now() / 1000, CLOCK_SKEW_S);
    if (wrong) return refused(wrong);
    const unverified = await this.verified(minted, 'the minted token');
    if (unverified) return refused(unverified);
    const now = this.now();
    const fresh: Introspected = {
      audiences: audiences(minted),
      jwt: issued,
      until: believeUntil(now, TOKEN_TTL_MS, now + Math.max(0, expiresIn) * 1000),
      refusal: null,
    };
    this.tokens.set(key, fresh);
    return fresh;
  }

  private forward(carried: unknown[], jwt: string): Verdict {
    return carried.includes(AUDIENCE)
      ? { jwt }
      : { refusal: `the credential is not for ${AUDIENCE}` };
  }
}
