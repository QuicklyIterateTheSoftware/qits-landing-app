/**
 * Path rules of the gate, ported from qits-ingress-core's `Paths` (qits-3260).
 *
 * An open path (health, the session paths) matches only a canonical spelling, so a spelling that a
 * normaliser could rewrite (`//x`, `/%6Canding/health`, `/a/../b`) is never open: it meets the
 * credential check.
 *
 * An escaped slash (`%2F`) is allowed only below a page prefix, where a name may hold one.
 */

/** RFC 3986's unreserved set: what a normaliser may decode in place. */
function unreserved(c: string): boolean {
  return /^[A-Za-z0-9\-._~]$/.test(c);
}

function dotSegment(segment: string): boolean {
  const dots = segment.toLowerCase().replaceAll('%2e', '.');
  return dots === '.' || dots === '..';
}

/** Whether `raw` is spelled the one way every normaliser agrees on. */
export function canonical(raw: string): boolean {
  if (!raw.startsWith('/') || raw.includes('//') || raw.includes('\\')) return false;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== '%') continue;
    const hex = raw.slice(i + 1, i + 3);
    if (!/^[0-9A-Fa-f]{2}$/.test(hex)) return false;
    const decoded = String.fromCharCode(parseInt(hex, 16));
    if (unreserved(decoded) || decoded === '/' || decoded === '\\') return false;
    i += 2;
  }
  return !raw.split('/').some(dotSegment);
}

function underPagePrefix(path: string, pagePrefixes: readonly string[]): boolean {
  return pagePrefixes.some((prefix) => path.startsWith(prefix));
}

/**
 * Whether a raw path is answered 400: it holds a backslash (escaped or not), a dot segment (an
 * escaped slash separates segments here), or an escaped slash outside the page prefixes.
 */
export function ambiguous(raw: string, pagePrefixes: readonly string[] = []): boolean {
  if (raw.toLowerCase().includes('%5c') || raw.includes('\\')) return true;
  if (raw.split(/\/|%2f/i).some(dotSegment)) return true;
  return /%2f/i.test(raw) && !underPagePrefix(raw, pagePrefixes);
}

/**
 * Whether a canonical `path` matches an entry: an exact path, or `/prefix/*` for it and below.
 * Below a page prefix an escaped slash counts as a slash.
 */
export function matches(
  path: string,
  entries: readonly string[],
  pagePrefixes: readonly string[] = [],
): boolean {
  const read = underPagePrefix(path, pagePrefixes) ? path.replace(/%2f/gi, '/') : path;
  if (!canonical(read)) return false;
  return entries.some((entry) => {
    if (entry.endsWith('/*')) {
      const base = entry.slice(0, -2);
      return read === base || read.startsWith(`${base}/`);
    }
    return read === entry;
  });
}

/** The raw path of a request target, without its query. */
export function rawPath(url: string | undefined): string {
  const target = url ?? '/';
  const query = target.indexOf('?');
  return query < 0 ? target : target.slice(0, query);
}
