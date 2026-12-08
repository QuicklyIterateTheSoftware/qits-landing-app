import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import express, { type Express } from 'express';
import { request as httpRequest, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A mock qits-idp for the gate's specs (qits-3260): discovery, the key set, the token grant and
 * both introspection APIs, with the answers qits-idp gives. Never a bypass: the gate under test
 * asks this server exactly as it asks idp.
 */

export const DOMAIN = 'example.test';
export const ISSUER = `https://idp.qits.${DOMAIN}`;
export const CLIENT_ID = 'dev-qits-landing';
export const CLIENT_SECRET = 'landing-secret';
export const OWN = `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`;
export const KID = 'k1';
export const LIVE_SESSION = 'live-session';
export const GOOD_TOKEN = 'qits_tok_good';
export const FOREIGN_TOKEN = 'qits_tok_foreign';
export const CI_CLIENT = 'ci:ci-secret';

const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
export const KEYS = pair();
/** Another key: a token it signs under `KID` does not verify. */
export const OTHER_KEYS = pair();

/** A signed compact JWS. */
export function jwt(
  claims: Record<string, unknown>,
  options: { kid?: string; alg?: string; key?: KeyObject } = {},
): string {
  const header = { alg: options.alg ?? 'RS256', typ: 'JWT', kid: options.kid ?? KID };
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const signed = `${part(header)}.${part(claims)}`;
  const signature = sign('RSA-SHA256', Buffer.from(signed), options.key ?? KEYS.privateKey);
  return `${signed}.${signature.toString('base64url')}`;
}

/** Claims of a token idp would mint, `exp` an hour from now. */
export function claims(extra: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: ISSUER,
    aud: ['qits-platform'],
    sub: 'someone',
    groups: ['qits:admin'],
    iat: now,
    exp: now + 3600,
    ...extra,
  };
}

export interface MockIdp {
  readonly url: string;
  /** The calls it received, as `METHOD path`. */
  readonly calls: string[];
  close(): Promise<void>;
}

export async function startMockIdp(): Promise<MockIdp> {
  const calls: string[] = [];
  const app: Express = express();
  app.use(express.json(), express.urlencoded({ extended: false }));
  app.use((req, _res, next) => {
    calls.push(`${req.method} ${req.path}`);
    next();
  });
  // idp names itself on its public host; the gate must dial its own base instead.
  app.get('/idp/.well-known/openid-configuration', (_req, res) => {
    res.json({ issuer: ISSUER, jwks_uri: `${ISSUER}/idp/jwks` });
  });
  app.get('/idp/jwks', (_req, res) => {
    res.json({ keys: [{ ...KEYS.publicKey.export({ format: 'jwk' }), kid: KID, use: 'sig' }] });
  });
  app.post('/idp/token', (req, res) => {
    const expected = `Basic ${Buffer.from(CI_CLIENT).toString('base64')}`;
    if (req.get('Authorization') !== expected || req.body?.grant_type !== 'client_credentials') {
      res.status(401).json({ error: 'invalid_client' });
      return;
    }
    res.json({ access_token: jwt(claims({ sub: 'ci' })), token_type: 'Bearer', expires_in: 3600 });
  });
  app.post('/idp/api/tokens/introspect', (req, res) => {
    if (req.get('Authorization') !== OWN) {
      res.status(401).end();
      return;
    }
    const token = (req.body as { token?: string }).token;
    if (token === GOOD_TOKEN || token === FOREIGN_TOKEN) {
      const audience = token === GOOD_TOKEN ? 'qits-platform' : 'somewhere-else';
      res.json({ accessToken: jwt(claims({ aud: [audience] })), expiresIn: 300 });
      return;
    }
    res.status(404).json({ error: 'not_found' });
  });
  app.post('/idp/api/sessions/introspect', (req, res) => {
    if (req.get('Authorization') !== OWN) {
      res.status(401).end();
      return;
    }
    if ((req.body as { token?: string }).token === LIVE_SESSION) {
      res.json({
        userId: '00000000-0000-4000-8000-000000000001',
        username: 'someone',
        roles: ['qits:admin'],
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      });
      return;
    }
    res.status(404).json({ error: 'not_found', error_description: 'no live session' });
  });
  const server = await listen(app);
  return {
    url: `${server.url}/idp`,
    calls,
    close: server.close,
  };
}

/** Listens on a free loopback port. */
export async function listen(
  app: Express,
): Promise<{ url: string; server: Server; close(): Promise<void> }> {
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    server,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export interface Answer {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

/** A raw HTTP request: every header as given, no redirect followed. */
export function call(
  base: string,
  path: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Answer> {
  const url = new URL(base);
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: url.hostname,
        port: url.port,
        path,
        method: options.method ?? 'GET',
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(options.body);
  });
}
