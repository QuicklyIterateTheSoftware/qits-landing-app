import { readFileSync } from 'node:fs';
import type { GateOptions } from './gate';

/**
 * What the server takes from the environment to be reached without the edge (qits-3260), read
 * once at start. The names are qits-ingress-core's and qits-integrations-golib's:
 *
 * - `QITS_TLS_CERT_FILE`, `QITS_TLS_KEY_FILE`: the platform certificate (full chain) and its key,
 *   PEM, which the deployer hands a `tls: wildcard` service. Both set: HTTPS on 443.
 *   `QITS_INGRESS_TLS_ENABLED=false` keeps TLS off.
 * - `QITS_SERVED_HOSTS`: the names served, comma-separated. A TLS request for another name gets 421.
 * - The gate is ON unless `QITS_INGRESS_AUTH_ENABLED=false`. It needs `QITS_DOMAIN` and this app's
 *   idp client, `QITS_RESOURCE_IDP_CLIENT_ID` and `_SECRET`. idp is dialled at
 *   `QITS_INGRESS_IDP_URL`, else `QITS_RESOURCE_IDP_URL`, else `https://idp.qits.<domain>/idp`; the
 *   one accepted issuer is `QITS_INGRESS_IDP_ISSUER`, else `https://idp.qits.<domain>`.
 *
 * There is no open mode: a half-declared certificate, a file that cannot be read, or a gate without
 * its idp settings stops the server before it listens ({@link IngressConfigError}).
 */

export type Env = Readonly<Record<string, string | undefined>>;

/** The health path: open without a credential, which the deployer's probe on 8080 needs. */
export const HEALTH_PATH = '/landing/health';

/** The app's pages whose names may hold an escaped slash. No open path is below them. */
export const PAGE_PREFIXES = ['/projects/', '/artifacts/repositories/'];

export interface TlsFiles {
  readonly certFile: string;
  readonly keyFile: string;
  readonly cert: Buffer;
  readonly key: Buffer;
}

export interface IngressSetup {
  /** null: no TLS listener. */
  readonly tls: TlsFiles | null;
  /** Lower case; empty: no 421 check. */
  readonly servedHosts: readonly string[];
  /** null only when `QITS_INGRESS_AUTH_ENABLED=false`. */
  readonly gate: GateOptions | null;
}

export class IngressConfigError extends Error {}

function value(env: Env, name: string): string {
  return env[name]?.trim() ?? '';
}

function off(env: Env, name: string): boolean {
  return value(env, name).toLowerCase() === 'false';
}

function read(file: string, name: string, readFn: (path: string) => Buffer): Buffer {
  try {
    return readFn(file);
  } catch (error) {
    throw new IngressConfigError(
      `${name} names ${file}, which cannot be read (${(error as Error).message})`,
    );
  }
}

function tlsFiles(env: Env, readFn: (path: string) => Buffer): TlsFiles | null {
  if (off(env, 'QITS_INGRESS_TLS_ENABLED')) return null;
  const certFile = value(env, 'QITS_TLS_CERT_FILE');
  const keyFile = value(env, 'QITS_TLS_KEY_FILE');
  if (!certFile && !keyFile) return null;
  if (!certFile || !keyFile) {
    throw new IngressConfigError(
      'QITS_TLS_CERT_FILE and QITS_TLS_KEY_FILE come as a pair; only ' +
        `${certFile ? 'QITS_TLS_CERT_FILE' : 'QITS_TLS_KEY_FILE'} is set`,
    );
  }
  return {
    certFile,
    keyFile,
    cert: read(certFile, 'QITS_TLS_CERT_FILE', readFn),
    key: read(keyFile, 'QITS_TLS_KEY_FILE', readFn),
  };
}

function gateOptions(env: Env): GateOptions | null {
  if (off(env, 'QITS_INGRESS_AUTH_ENABLED')) return null;
  const domain = value(env, 'QITS_DOMAIN')
    .toLowerCase()
    .replace(/^\.+|\.+$/g, '');
  const clientId = value(env, 'QITS_RESOURCE_IDP_CLIENT_ID');
  const clientSecret = value(env, 'QITS_RESOURCE_IDP_CLIENT_SECRET');
  const missing = [
    ...(domain ? [] : ['QITS_DOMAIN']),
    ...(clientId ? [] : ['QITS_RESOURCE_IDP_CLIENT_ID']),
    ...(clientSecret ? [] : ['QITS_RESOURCE_IDP_CLIENT_SECRET']),
  ];
  if (missing.length) {
    throw new IngressConfigError(
      `the gate needs ${missing.join(', ')} to find idp and check sessions ` +
        '(QITS_INGRESS_AUTH_ENABLED=false turns the gate off)',
    );
  }
  const dial =
    value(env, 'QITS_INGRESS_IDP_URL') ||
    value(env, 'QITS_RESOURCE_IDP_URL') ||
    `https://idp.qits.${domain}/idp`;
  return {
    domain,
    idp: {
      dialBase: dial.replace(/\/+$/, ''),
      issuer: value(env, 'QITS_INGRESS_IDP_ISSUER') || `https://idp.qits.${domain}`,
      clientId,
      clientSecret,
    },
    anonymousPaths: [HEALTH_PATH],
    // Every path serves the app's pages, its files or its telemetry relay.
    sessionPaths: ['/*'],
    pagePrefixes: PAGE_PREFIXES,
  };
}

/** Reads the setup. Throws {@link IngressConfigError} on a combination that cannot work. */
export function ingressSetup(
  env: Env,
  readFn: (path: string) => Buffer = (path) => readFileSync(path),
): IngressSetup {
  const tls = tlsFiles(env, readFn);
  const servedHosts = value(env, 'QITS_SERVED_HOSTS')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  return { tls, servedHosts, gate: gateOptions(env) };
}
