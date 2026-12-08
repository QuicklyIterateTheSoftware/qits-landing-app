import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { call } from '../../testing/mock-idp';
import { IngressConfigError } from './config';
import { checkPair, servedHostsOnly } from './tls';

describe('servedHostsOnly', () => {
  let server: Server;
  let base: string;

  beforeEach(async () => {
    const app = servedHostsOnly((_req, res) => res.end('app'), ['qits.example.test']);
    server = await new Promise<Server>((resolve) => {
      const s = createServer(app).listen(0, '127.0.0.1', () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('serves its own name, with or without a port and in any case', async () => {
    for (const host of ['qits.example.test', 'QITS.example.test:443']) {
      const answer = await call(base, '/', { headers: { Host: host } });
      expect(answer.status).toBe(200);
      expect(answer.body).toBe('app');
    }
  });

  it('answers 421 for another name, and closes the connection', async () => {
    for (const host of ['projects.qits.example.test', 'evil.example.com', 'qits.example.test@x']) {
      const answer = await call(base, '/', { headers: { Host: host } });
      expect(answer.status).toBe(421);
      expect(answer.headers.connection).toBe('close');
    }
  });

  it('checks nothing without served names', async () => {
    const open = servedHostsOnly((_req, res) => res.end('app'), []);
    const s = await new Promise<Server>((resolve) => {
      const started = createServer(open).listen(0, '127.0.0.1', () => resolve(started));
    });
    const answer = await call(`http://127.0.0.1:${(s.address() as AddressInfo).port}`, '/', {
      headers: { Host: 'anything.test' },
    });
    await new Promise<void>((resolve) => s.close(() => resolve()));
    expect(answer.status).toBe(200);
  });
});

describe('checkPair', () => {
  it('refuses to start on files that are not a certificate and its key', () => {
    expect(() =>
      checkPair({
        certFile: '/run/secrets/qits-tls.crt',
        keyFile: '/run/secrets/qits-tls.key',
        cert: Buffer.from('not a certificate'),
        key: Buffer.from('not a key'),
      }),
    ).toThrow(IngressConfigError);
  });
});
