/**
 * Host, origin and redirect rules, ported from qits-ingress-core's `Sessions`, `Cors` and
 * `ReservedHeaders` (qits-3260).
 */

/** How many labels a login return host may have left of the domain. */
const RETURN_HOST_LABELS = 3;

/** A raw authority as lower-case `host[:port]`; null for anything that is not exactly one. */
export function authority(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value || /[/\\?#@\s]/.test(value)) return null;
  try {
    const url = new URL(`https://${value}`);
    if (!url.hostname) return null;
    const explicitPort = /:(\d+)$/.exec(value)?.[1];
    return explicitPort ? `${url.hostname}:${explicitPort}` : url.hostname;
  } catch {
    return null;
  }
}

/** The host without its port. */
export function bare(hostAndPort: string): string {
  const colon = hostAndPort.lastIndexOf(':');
  return colon < 0 ? hostAndPort : hostAndPort.slice(0, colon);
}

/** Whether `host` is the domain, or under it with at most `maxLabels` labels to its left. */
export function underDomain(host: string, domain: string, maxLabels: number): boolean {
  if (!domain) return false;
  if (host === domain) return true;
  if (!host.endsWith(`.${domain}`)) return false;
  const leading = host.slice(0, host.length - domain.length - 1);
  return leading !== '' && leading.split('.').length <= maxLabels;
}

/** Whether a page at `origin` is an https page under the domain, at any depth. */
export function admitsOrigin(origin: string | null | undefined, domain: string): boolean {
  if (!origin || !domain || !/^https:\/\//i.test(origin)) return false;
  const host = authority(origin.slice('https://'.length));
  return host !== null && underDomain(bare(host), domain, Number.MAX_SAFE_INTEGER);
}

/** Whether `origin` is exactly `http://localhost` or `http://127.0.0.1`, with or without a port. */
export function isLoopback(origin: string | null | undefined): boolean {
  if (!origin) return false;
  const rest = origin.startsWith('http://localhost')
    ? origin.slice('http://localhost'.length)
    : origin.startsWith('http://127.0.0.1')
      ? origin.slice('http://127.0.0.1'.length)
      : null;
  if (rest === null) return false;
  return rest === '' || /^:\d{1,5}$/.test(rest);
}

/** The page that made a browser request: its `Origin`, else the origin of its `Referer`. */
export function callerOrigin(
  origin: string | undefined,
  referer: string | undefined,
): string | null {
  if (origin?.trim()) return origin.trim();
  if (!referer?.trim()) return null;
  try {
    const page = new URL(referer.trim());
    if (page.username || page.password || !page.host) return null;
    return `${page.protocol}//${page.host}`;
  } catch {
    return null;
  }
}

/** The path to return to: the request target when it is a path on this host, else `/`. */
export function redirectTarget(uri: string | undefined): string {
  if (!uri?.trim() || /[\x00-\x1f\x7f]/.test(uri)) return '/';
  const parsed = uri.replaceAll('\\', '/');
  return parsed.startsWith('/') && !parsed.startsWith('//') ? uri : '/';
}

/**
 * `<login origin><login path>?return_host=…&return_path=…`. The return host is the requested name
 * when it is under the domain, else the door `qits.<domain>`: an open-redirect guard.
 */
export function loginLocation(
  loginOrigin: string,
  loginPath: string,
  domain: string,
  requestedAuthority: string | undefined,
  uri: string | undefined,
): string {
  let host = authority(requestedAuthority);
  if (host === null || !underDomain(bare(host), domain, RETURN_HOST_LABELS)) {
    host = `qits.${domain}`;
  }
  return (
    `${loginOrigin}${loginPath}?return_host=${encodeURIComponent(host)}` +
    `&return_path=${encodeURIComponent(redirectTarget(uri))}`
  );
}

/** Whether a request could render a login page: `Sec-Fetch-Mode: navigate`, else a GET for html. */
export function isNavigation(
  method: string,
  fetchMode: string | undefined,
  accept: string | undefined,
): boolean {
  if (fetchMode !== undefined) return fetchMode.trim().toLowerCase() === 'navigate';
  return method === 'GET' && (accept ?? '').toLowerCase().includes('text/html');
}

/** Host-name characters only: a Host header must not write its own realm. */
export function safeAuthority(host: string | undefined): string {
  return (host ?? '').replace(/[^A-Za-z0-9.:-]/g, '');
}
