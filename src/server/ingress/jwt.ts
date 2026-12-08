import { createPublicKey, verify, type KeyObject } from 'node:crypto';

/**
 * One compact JWS and the checks the gate makes on it, ported from qits-ingress-core's
 * `SignedJwt` (qits-3260). Plain `node:crypto`, as the Java library uses plain JDK crypto: no JWT
 * library is needed for RS256 against a published RSA key.
 */
export interface SignedJwt {
  readonly kid: string | undefined;
  readonly algorithm: string | undefined;
  readonly claims: Record<string, unknown>;
  /** `<header>.<payload>`, as it arrived: what the signature covers. */
  readonly signed: Buffer;
  readonly signature: Buffer;
}

/** The one algorithm idp signs with, and so the one accepted. */
export const RS256 = 'RS256';

const BASE64URL = /^[A-Za-z0-9_-]*={0,2}$/;

function decode(part: string, what: string): Buffer {
  if (!BASE64URL.test(part)) throw new Error(`the ${what} is not base64url`);
  return Buffer.from(part, 'base64url');
}

function json(part: string, what: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(decode(part, what).toString('utf8'));
  } catch {
    throw new Error(`the ${what} is not JSON`);
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`the ${what} is not JSON`);
  }
  return value as Record<string, unknown>;
}

/** Splits a compact JWS. Throws, with the reason, on anything that is not one. */
export function parseJwt(compact: string): SignedJwt {
  if (!compact.trim()) throw new Error('no token');
  const parts = compact.split('.');
  if (parts.length !== 3) {
    throw new Error(`a JWT has three dot-separated parts, not ${parts.length}`);
  }
  const header = json(parts[0], 'header');
  const claims = json(parts[1], 'payload');
  const signature = decode(parts[2], 'signature');
  return {
    kid: typeof header['kid'] === 'string' ? header['kid'] : undefined,
    algorithm: typeof header['alg'] === 'string' ? header['alg'] : undefined,
    claims,
    signed: Buffer.from(`${parts[0]}.${parts[1]}`, 'ascii'),
    signature,
  };
}

/** A claim that may be one string or an array of them. */
function list(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  return value === undefined || value === null ? [] : [value];
}

export function audiences(jwt: SignedJwt): unknown[] {
  return list(jwt.claims['aud']);
}

export function roles(jwt: SignedJwt): unknown[] {
  return list(jwt.claims['groups']);
}

/** `exp` in seconds, or undefined when the token names none. */
export function expiry(jwt: SignedJwt): number | undefined {
  const exp = jwt.claims['exp'];
  return typeof exp === 'number' ? exp : undefined;
}

/**
 * What is wrong with the token apart from its signature, or null. The audience is checked only
 * when `audience` is given: a minted token is cached on its own soundness, and its audience is
 * judged per request.
 */
export function problem(
  jwt: SignedJwt,
  issuers: readonly string[],
  audience: string | null,
  nowSeconds: number,
  clockSkewSeconds: number,
): string | null {
  if (jwt.algorithm !== RS256) return `the token is not ${RS256}`;
  if (!jwt.kid?.trim()) return 'the token names no signing key';
  const iss = jwt.claims['iss'];
  if (typeof iss !== 'string' || !issuers.includes(iss)) {
    return `the token was not issued by ${issuers.join(' or ')}`;
  }
  const exp = expiry(jwt);
  if (exp === undefined) return 'the token does not expire';
  if (nowSeconds > exp + clockSkewSeconds) return 'the token expired';
  if (audience !== null && !audiences(jwt).includes(audience)) {
    return `the token is not for ${audience}`;
  }
  return null;
}

/** Whether `key` signed this token. */
export function signatureMatches(jwt: SignedJwt, key: KeyObject): boolean {
  return verify('RSA-SHA256', jwt.signed, key, jwt.signature);
}

/** The RSA keys of a JWKS document by `kid`; other key types are skipped. Throws on a bad key. */
export function parseJwks(document: unknown): Map<string, KeyObject> {
  const keys = (document as { keys?: unknown } | null)?.keys;
  if (!Array.isArray(keys)) throw new Error('a JWKS document has a `keys` array');
  const parsed = new Map<string, KeyObject>();
  for (const jwk of keys as Record<string, unknown>[]) {
    if (typeof jwk?.['kid'] !== 'string' || jwk['kty'] !== 'RSA') continue;
    const { n, e } = jwk;
    try {
      if (typeof n !== 'string' || typeof e !== 'string') throw new Error('no n or e');
      parsed.set(jwk['kid'], createPublicKey({ key: { kty: 'RSA', n, e }, format: 'jwk' }));
    } catch {
      throw new Error('a published key is not a usable RSA key');
    }
  }
  return parsed;
}
