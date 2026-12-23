import { HEALTH_PATH, IngressConfigError, ingressSetup, PAGE_PREFIXES, type Env } from './config';

const FILES: Record<string, Buffer> = {
  '/run/secrets/qits-tls.crt': Buffer.from('chain'),
  '/run/secrets/qits-tls.key': Buffer.from('key'),
};
const readFn = (path: string) => {
  const file = FILES[path];
  if (!file) throw new Error(`ENOENT: ${path}`);
  return file;
};

/** What the deployer hands a `tls: wildcard` service with `resources: idp:client`. */
const DEPLOYED: Env = {
  QITS_TLS_CERT_FILE: '/run/secrets/qits-tls.crt',
  QITS_TLS_KEY_FILE: '/run/secrets/qits-tls.key',
  QITS_SERVED_HOSTS: 'qits.example.test',
  QITS_DOMAIN: 'example.test',
  QITS_RESOURCE_IDP_URL: 'https://idp.qits.example.test/idp',
  QITS_RESOURCE_IDP_CLIENT_ID: 'dev-qits-landing',
  QITS_RESOURCE_IDP_CLIENT_SECRET: 'secret',
};

describe('ingressSetup', () => {
  it('reads what the deployer hands over: TLS, the served names and the gate', () => {
    const setup = ingressSetup(DEPLOYED, readFn);
    expect(setup.tls?.cert.toString()).toBe('chain');
    expect(setup.tls?.key.toString()).toBe('key');
    expect(setup.servedHosts).toEqual(['qits.example.test']);
    expect(setup.gate).toEqual({
      domain: 'example.test',
      idp: {
        dialBase: 'https://idp.qits.example.test/idp',
        issuer: 'https://idp.qits.example.test',
        clientId: 'dev-qits-landing',
        clientSecret: 'secret',
      },
      anonymousPaths: [HEALTH_PATH],
      sessionPaths: ['/*'],
      pagePrefixes: PAGE_PREFIXES,
    });
  });

  it('has the gate on without TLS too: there is no open mode', () => {
    const { QITS_TLS_CERT_FILE: _c, QITS_TLS_KEY_FILE: _k, ...plain } = DEPLOYED;
    const setup = ingressSetup(plain, readFn);
    expect(setup.tls).toBeNull();
    expect(setup.gate).not.toBeNull();
  });

  it('turns the gate off only by QITS_INGRESS_AUTH_ENABLED=false', () => {
    expect(ingressSetup({ QITS_INGRESS_AUTH_ENABLED: 'false' }, readFn).gate).toBeNull();
    expect(() => ingressSetup({ QITS_INGRESS_AUTH_ENABLED: 'no' }, readFn)).toThrow(
      IngressConfigError,
    );
  });

  it('refuses to start a gate without the domain or the idp client', () => {
    const { QITS_RESOURCE_IDP_CLIENT_SECRET: _s, QITS_DOMAIN: _d, ...partial } = DEPLOYED;
    expect(() => ingressSetup(partial, readFn)).toThrow(
      /the gate needs QITS_DOMAIN, QITS_RESOURCE_IDP_CLIENT_SECRET/,
    );
  });

  it('refuses to start on a certificate file that cannot be read', () => {
    expect(() =>
      ingressSetup({ ...DEPLOYED, QITS_TLS_KEY_FILE: '/run/secrets/missing.key' }, readFn),
    ).toThrow(/QITS_TLS_KEY_FILE names \/run\/secrets\/missing.key, which cannot be read/);
  });

  it('refuses to start on half a certificate pair', () => {
    expect(() => ingressSetup({ ...DEPLOYED, QITS_TLS_KEY_FILE: '' }, readFn)).toThrow(
      /come as a pair/,
    );
  });

  it('keeps TLS off with QITS_INGRESS_TLS_ENABLED=false', () => {
    expect(ingressSetup({ ...DEPLOYED, QITS_INGRESS_TLS_ENABLED: 'false' }, readFn).tls).toBeNull();
  });

  it('dials the test idp when told, and derives idp from the domain otherwise', () => {
    const { QITS_RESOURCE_IDP_URL: _u, ...derived } = DEPLOYED;
    expect(ingressSetup(derived, readFn).gate?.idp.dialBase).toBe(
      'https://idp.qits.example.test/idp',
    );
    const mocked = ingressSetup(
      {
        ...DEPLOYED,
        QITS_INGRESS_IDP_URL: 'http://127.0.0.1:9/idp/',
        QITS_INGRESS_IDP_ISSUER: 'https://idp.mock',
      },
      readFn,
    ).gate?.idp;
    expect(mocked?.dialBase).toBe('http://127.0.0.1:9/idp');
    expect(mocked?.issuer).toBe('https://idp.mock');
  });
});
