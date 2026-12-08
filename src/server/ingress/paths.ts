/**
 * Path rules of the gate, ported from qits-ingress-core's `Paths` (qits-3260).
 *
 * An open path (health, the session paths) matches only a canonical spelling, so a spelling that a
 * normaliser could rewrite (`//x`, `/%6Canding/health`, `/a/../b`) is never open: it meets the
 * credential check.
 */

/** One npm scoped name as one segment, `@scope%2fname`: the one escaped slash that is not ambiguous. */
const NPM_SCOPED = /^@[A-Za-z0-9][A-Za-z0-9._~-]*%2[Ff][A-Za-z0-9][A-Za-z0-9._~-]*$/;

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

/** Whether a raw path holds a dot segment or an escaped slash or backslash: answered 400. */
export function ambiguous(raw: string): boolean {
  if (raw.toLowerCase().includes('%5c') || raw.includes('\\')) return true;
  for (const segment of raw.split('/')) {
    if (segment.toLowerCase().includes('%2f') && !NPM_SCOPED.test(segment)) return true;
  }
  return raw.split('/').some(dotSegment);
}

/** Whether a canonical `path` matches an entry: an exact path, or `/prefix/*` for it and below. */
export function matches(path: string, entries: readonly string[]): boolean {
  if (!canonical(path)) return false;
  return entries.some((entry) => {
    if (entry.endsWith('/*')) {
      const base = entry.slice(0, -2);
      return path === base || path.startsWith(`${base}/`);
    }
    return path === entry;
  });
}

/** The raw path of a request target, without its query. */
export function rawPath(url: string | undefined): string {
  const target = url ?? '/';
  const query = target.indexOf('?');
  return query < 0 ? target : target.slice(0, query);
}
