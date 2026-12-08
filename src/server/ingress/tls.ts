import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { createServer, type Server } from 'node:https';
import { createSecureContext } from 'node:tls';
import { IngressConfigError, type TlsFiles } from './config';
import { authority, bare } from './origins';

/**
 * The HTTPS listener (qits-3260): the platform certificate the deployer hands over, and 421 for a
 * name this app does not serve, as qits-ingress-core's `Misdirected` does. The certificate covers
 * every service, so a client may reuse one connection for another name that resolves here; 421
 * tells it to retry on a new connection. The plain listener is never checked.
 */

/** The requested host, lower case, without a port; null when the header is not one. */
function hostOf(req: IncomingMessage): string | null {
  const host = authority(req.headers.host);
  return host === null ? null : bare(host);
}

/** Whether a request must be answered 421. Without served hosts nothing is. */
export function misdirected(req: IncomingMessage, hosts: readonly string[]): boolean {
  if (hosts.length === 0) return false;
  const host = hostOf(req);
  return host === null || !hosts.includes(host);
}

/** `app` behind the 421 check. */
export function servedHostsOnly(app: RequestListener, hosts: readonly string[]): RequestListener {
  return (req: IncomingMessage, res: ServerResponse) => {
    if (!misdirected(req, hosts)) {
      app(req, res);
      return;
    }
    res.writeHead(421, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' });
    res.end('This connection does not serve that name. Retry on a new connection.\n');
  };
}

/** Refuses to start on a pair that does not make a TLS context. */
export function checkPair(files: TlsFiles): void {
  try {
    createSecureContext({ cert: files.cert, key: files.key });
  } catch (error) {
    throw new IngressConfigError(
      `${files.certFile} and ${files.keyFile} are not a usable certificate and key (${(error as Error).message})`,
    );
  }
}

/**
 * The HTTPS server. It reads the pair once: `certificate_reload: restart` in
 * `.config/qits/deployments.yml` makes the deployer redeploy the app with a renewed certificate.
 */
export function tlsServer(app: RequestListener, files: TlsFiles, hosts: readonly string[]): Server {
  checkPair(files);
  return createServer({ cert: files.cert, key: files.key }, servedHostsOnly(app, hosts));
}
