import express from 'express';
import {
  call,
  CI_CLIENT,
  claims,
  CLIENT_ID,
  CLIENT_SECRET,
  DOMAIN,
  FOREIGN_TOKEN,
  GOOD_TOKEN,
  ISSUER,
  jwt,
  listen,
  LIVE_SESSION,
  OTHER_KEYS,
  startMockIdp,
  type MockIdp,
} from '../../testing/mock-idp';
import { telemetryTarget } from '../otel-config';
import { otelRoutes } from '../otel-routes';
import { HEALTH_PATH, PAGE_PREFIXES } from './config';
import { ingressGate, type GateOptions } from './gate';

const basic = (pair: string) => `Basic ${Buffer.from(pair).toString('base64')}`;
const HOST = `qits.${DOMAIN}`;
const NAVIGATE = { Host: HOST, 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' };

/** The gate in front of a stand-in app, the health route and the real telemetry relay. */
async function gated(options: GateOptions, upstream: unknown = vi.fn()) {
  const app = express();
  app.use(ingressGate(options));
  app.get(HEALTH_PATH, (_req, res) => {
    res.json({ status: 'UP' });
  });
  app.use(
    otelRoutes(
      () => telemetryTarget({ QITS_OBSERVABILITY_URL: 'http://receiver:8080' }),
      upstream as unknown as typeof fetch,
    ),
  );
  app.use((req, res) => {
    res.json({
      authorization: req.headers.authorization ?? null,
      qits: Object.fromEntries(
        Object.entries(req.headers).filter(([name]) => name.startsWith('x-qits-')),
      ),
    });
  });
  return listen(app);
}

function options(idpUrl: string, retryWindowMs = 45_000): GateOptions {
  return {
    domain: DOMAIN,
    idp: { dialBase: idpUrl, issuer: ISSUER, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET },
    anonymousPaths: [HEALTH_PATH],
    sessionPaths: ['/*'],
    pagePrefixes: PAGE_PREFIXES,
    timings: { callTimeoutMs: 2_000, retryWindowMs, jwksCooldownMs: 5_000 },
  };
}

describe('ingressGate', () => {
  let idp: MockIdp;
  let app: Awaited<ReturnType<typeof gated>>;
  let upstream: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    idp = await startMockIdp();
    upstream = vi.fn(async () => new Response(null, { status: 200 }));
    app = await gated(options(idp.url), upstream);
  });

  afterEach(async () => {
    await app.close();
    await idp.close();
  });

  describe('without a credential', () => {
    it('serves health', async () => {
      const answer = await call(app.url, HEALTH_PATH);
      expect(answer.status).toBe(200);
      expect(idp.calls).toEqual([]);
    });

    it('sends a navigation to the idp login, with the way back', async () => {
      const answer = await call(app.url, '/projects/qits?tab=work', { headers: NAVIGATE });
      expect(answer.status).toBe(302);
      expect(answer.headers['cache-control']).toBe('no-store');
      expect(answer.headers.location).toBe(
        `https://idp.qits.${DOMAIN}/idp/login?return_host=${HOST}` +
          '&return_path=%2Fprojects%2Fqits%3Ftab%3Dwork',
      );
    });

    it('counts a GET for html as a navigation when the browser sends no Sec-Fetch-Mode', async () => {
      const answer = await call(app.url, '/', { headers: { Host: HOST, Accept: 'text/html' } });
      expect(answer.status).toBe(302);
    });

    it('never returns a browser to a name outside the domain', async () => {
      const answer = await call(app.url, '/', {
        headers: { ...NAVIGATE, Host: 'evil.example.com' },
      });
      expect(answer.headers.location).toContain(`return_host=qits.${DOMAIN}&`);
    });

    it('answers a browser fetch 401 naming the login page', async () => {
      const answer = await call(app.url, '/chunk-ABCDEFGH.js', {
        headers: { Host: HOST, 'Sec-Fetch-Mode': 'cors' },
      });
      expect(answer.status).toBe(401);
      expect(JSON.parse(answer.body)).toEqual({
        error: 'authentication required',
        login: expect.stringContaining(`https://idp.qits.${DOMAIN}/idp/login?`),
      });
    });

    it('challenges any other client with Bearer and Basic', async () => {
      const answer = await call(app.url, '/', { headers: { Host: HOST, Accept: '*/*' } });
      expect(answer.status).toBe(401);
      expect(answer.headers['www-authenticate']).toBe(
        `Bearer realm="${HOST}", Basic realm="${HOST}"`,
      );
      expect(JSON.parse(answer.body)).toEqual({
        errors: [{ code: 'UNAUTHORIZED', message: 'authentication required', detail: null }],
      });
    });

    it('keeps the telemetry relay closed: no export leaves with the server bearer', async () => {
      const answer = await call(app.url, '/api/otel/v1/traces', {
        method: 'POST',
        headers: { Host: HOST, 'Content-Type': 'application/x-protobuf' },
        body: 'x',
      });
      expect(answer.status).toBe(401);
      expect(upstream).not.toHaveBeenCalled();
    });
  });

  describe('a session cookie', () => {
    const cookie = (value: string) => ({ ...NAVIGATE, Cookie: `a=b; qits-session=${value}` });

    it('opens a page when idp says it is live', async () => {
      const answer = await call(app.url, '/', { headers: cookie(LIVE_SESSION) });
      expect(answer.status).toBe(200);
      expect(idp.calls).toEqual(['POST /idp/api/sessions/introspect']);
    });

    it('is believed for a while: the second page asks idp nothing', async () => {
      await call(app.url, '/', { headers: cookie(LIVE_SESSION) });
      await call(app.url, '/work', { headers: cookie(LIVE_SESSION) });
      expect(idp.calls).toEqual(['POST /idp/api/sessions/introspect']);
    });

    it('that idp does not know sends the browser to the login page', async () => {
      const answer = await call(app.url, '/', { headers: cookie('ended') });
      expect(answer.status).toBe(302);
    });

    it('opens the relay for a page under the domain', async () => {
      const answer = await call(app.url, '/api/otel/v1/traces', {
        method: 'POST',
        headers: {
          Host: HOST,
          Cookie: `qits-session=${LIVE_SESSION}`,
          Origin: `https://${HOST}`,
          'Content-Type': 'application/x-protobuf',
        },
        body: 'x',
      });
      expect(answer.status).toBe(200);
      expect(upstream).toHaveBeenCalledOnce();
    });

    it('does not open a write from another site, or from no page at all', async () => {
      for (const origin of ['https://evil.example.com', 'http://localhost:4200', undefined]) {
        const answer = await call(app.url, '/api/otel/v1/traces', {
          method: 'POST',
          headers: {
            Host: HOST,
            Cookie: `qits-session=${LIVE_SESSION}`,
            ...(origin ? { Origin: origin } : {}),
          },
          body: 'x',
        });
        expect(answer.status).toBe(403);
      }
      expect(upstream).not.toHaveBeenCalled();
    });
  });

  describe('a bearer JWT', () => {
    const bearer = (token: string) => ({ Host: HOST, Authorization: `Bearer ${token}` });

    it('passes when idp signed it for qits-platform, and is handed on as is', async () => {
      const token = jwt(claims());
      const answer = await call(app.url, '/', { headers: bearer(token) });
      expect(answer.status).toBe(200);
      expect(JSON.parse(answer.body).authorization).toBe(`Bearer ${token}`);
      expect(idp.calls).toEqual(['GET /idp/.well-known/openid-configuration', 'GET /idp/jwks']);
    });

    it.each([
      ['expired', jwt(claims({ exp: Math.floor(Date.now() / 1000) - 120 }))],
      ['from another issuer', jwt(claims({ iss: 'https://idp.elsewhere.test' }))],
      ['for another audience', jwt(claims({ aud: ['somewhere-else'] }))],
      ['without exp', jwt(claims({ exp: undefined }))],
      ['signed by another key', jwt(claims(), { key: OTHER_KEYS.privateKey })],
      ['with an unpublished kid', jwt(claims(), { kid: 'unknown' })],
      ['not RS256', jwt(claims(), { alg: 'none' })],
      ['not a JWT', 'garbage'],
    ])('is refused %s, with invalid_token', async (_case, token) => {
      const answer = await call(app.url, '/', { headers: bearer(token) });
      expect(answer.status).toBe(401);
      expect(answer.headers['www-authenticate']).toContain('error="invalid_token"');
    });

    it('is refused even on the health path', async () => {
      const answer = await call(app.url, HEALTH_PATH, { headers: bearer('garbage') });
      expect(answer.status).toBe(401);
    });

    it('passes in git’s Basic oauth2:<JWT> form', async () => {
      const token = jwt(claims());
      const answer = await call(app.url, '/', {
        headers: { Host: HOST, Authorization: basic(`oauth2:${token}`) },
      });
      expect(answer.status).toBe(200);
      expect(JSON.parse(answer.body).authorization).toBe(`Bearer ${token}`);
    });

    it('strips X-Qits-* from a person, keeps a service’s own attribution', async () => {
      const person = await call(app.url, '/', {
        headers: { ...bearer(jwt(claims())), 'X-Qits-Caller': 'forged', 'X-Qits-User': 'x' },
      });
      expect(JSON.parse(person.body).qits).toEqual({});
      const service = await call(app.url, '/', {
        headers: {
          ...bearer(jwt(claims({ groups: ['qits:system'] }))),
          'X-Qits-Caller': 'qits-ci',
          'X-Qits-User': 'x',
        },
      });
      expect(JSON.parse(service.body).qits).toEqual({ 'x-qits-caller': 'qits-ci' });
    });
  });

  describe('a qits_tok_ token', () => {
    it('passes as the JWT idp says it stands for, as Bearer or as a Basic password', async () => {
      for (const authorization of [`Bearer ${GOOD_TOKEN}`, basic(`anyone:${GOOD_TOKEN}`)]) {
        const answer = await call(app.url, '/', {
          headers: { Host: HOST, Authorization: authorization },
        });
        expect(answer.status).toBe(200);
        expect(JSON.parse(answer.body).authorization).toMatch(/^Bearer eyJ/);
      }
    });

    it('is refused when idp does not know it, and the no is remembered', async () => {
      const headers = { Host: HOST, Authorization: 'Bearer qits_tok_deleted' };
      expect((await call(app.url, '/', { headers })).status).toBe(401);
      expect((await call(app.url, '/', { headers })).status).toBe(401);
      expect(idp.calls.filter((c) => c.includes('tokens/introspect'))).toHaveLength(1);
    });

    it('is refused when it stands for a token for another audience', async () => {
      const answer = await call(app.url, '/', {
        headers: { Host: HOST, Authorization: `Bearer ${FOREIGN_TOKEN}` },
      });
      expect(answer.status).toBe(401);
    });
  });

  describe('a Basic client id and secret', () => {
    it('is spent at idp for a token', async () => {
      const answer = await call(app.url, '/', {
        headers: { Host: HOST, Authorization: basic(CI_CLIENT) },
      });
      expect(answer.status).toBe(200);
      expect(JSON.parse(answer.body).authorization).toMatch(/^Bearer eyJ/);
    });

    it('is refused when idp refuses it', async () => {
      const answer = await call(app.url, '/', {
        headers: { Host: HOST, Authorization: basic('ci:wrong') },
      });
      expect(answer.status).toBe(401);
    });
  });

  it.each([
    '/projects/p/components/r/artifacts/qits/images/build-images%2Fci-base',
    '/projects/p/components/r/artifacts/npm/packages/@qits%2Fangular',
    '/projects/p/components/r/artifacts/npm/packages/%40qits%2Fangular',
    '/projects/p/components/r/artifacts/docs/docs/@changelog%2Fr',
    '/projects/p/components/r/docs/@changelog%2Fr',
    '/projects/p/components/r/docs/@changelog%2Fr/-/1',
    '/projects/p/docs/read/@changelog%2Fr',
    '/projects/p/docs/read/@changelog%2Fr/-/1',
    '/projects/p/repositories/r/docs/@changelog%2Fr',
    '/projects/p/repositories/r/docs/@changelog%2Fr/-/1',
    '/artifacts/repositories/qits/images/build-images%2fci-base',
    '/artifacts/repositories/npm/packages/@qits%2Fangular',
    '/artifacts/repositories/docs/docs/@changelog%2Fr',
  ])('serves the page %s to a session or a bearer, else asks to log in', async (path) => {
    const session = await call(app.url, path, {
      headers: { ...NAVIGATE, Cookie: `qits-session=${LIVE_SESSION}` },
    });
    expect(session.status).toBe(200);
    const bearer = await call(app.url, path, {
      headers: { Host: HOST, Authorization: `Bearer ${jwt(claims())}` },
    });
    expect(bearer.status).toBe(200);
    const anonymous = await call(app.url, path, { headers: NAVIGATE });
    expect(anonymous.status).toBe(302);
    expect(anonymous.headers.location).toContain(`https://idp.qits.${DOMAIN}/idp/login?`);
  });

  it('answers 400 for a path two parsers could read differently', async () => {
    for (const path of [
      '/a/../landing/health',
      '/a/%2e%2e/b',
      '/a%2Fb',
      '/a%5cb',
      '/landing%2Fhealth',
      '/api%2Fotel%2Fv1%2Ftraces',
      '/projects/..%2Flanding/health',
      '/projects/a%5cb',
      '/projects%2Fx',
    ]) {
      expect((await call(app.url, path, { headers: { Host: HOST } })).status).toBe(400);
      const session = { ...NAVIGATE, Cookie: `qits-session=${LIVE_SESSION}` };
      expect((await call(app.url, path, { headers: session })).status).toBe(400);
    }
  });

  it('refuses the WebSocket bearer offer from a page outside the domain', async () => {
    const answer = await call(app.url, '/', {
      headers: {
        Host: HOST,
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        Origin: 'https://evil.example.com',
        'Sec-WebSocket-Protocol': `qits.bearer, ${jwt(claims())}`,
      },
    });
    expect(answer.status).toBe(403);
  });
});

describe('ingressGate with idp out of reach', () => {
  let app: Awaited<ReturnType<typeof gated>>;

  beforeEach(async () => {
    // A port nothing listens on, and a short retry window.
    const closed = await listen(express());
    await closed.close();
    app = await gated(options(`${closed.url}/idp`, 300));
  });

  afterEach(() => app.close());

  it('answers a credential 503 with Retry-After, never 401', async () => {
    const answer = await call(app.url, '/', {
      headers: { Host: HOST, Authorization: `Bearer ${jwt(claims())}` },
    });
    expect(answer.status).toBe(503);
    expect(answer.headers['retry-after']).toBe('1');
  });

  it('sends a browser with a cookie to the login page', async () => {
    const answer = await call(app.url, '/', {
      headers: { ...NAVIGATE, Cookie: `qits-session=${LIVE_SESSION}` },
    });
    expect(answer.status).toBe(302);
  });
});
