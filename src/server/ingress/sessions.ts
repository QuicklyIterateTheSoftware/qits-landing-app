import { fingerprint, Lru } from './credentials';
import type { IdpCalls } from './idp';

/**
 * The browser session check, ported from qits-ingress-core's `Sessions` (qits-3260). idp sets the
 * opaque `qits-session` cookie for the whole domain; a request without a credential passes when
 * idp's session introspection says the cookie is live. The session opens the page only: it writes
 * no identity.
 *
 * idp's yes is believed for 30 s; while idp cannot be reached, a believed session answers for 60 s
 * more. An unknown cookie is never remembered.
 */

export const SESSION_COOKIE = 'qits-session';
const CACHE_TTL_MS = 30_000;
const STALE_GRACE_MS = 60_000;

interface Session {
  readonly userId: string;
  readonly expiresAt: number;
}

interface Cached {
  readonly session: Session;
  readonly freshUntil: number;
}

/** One cookie's value out of a `Cookie` header, unquoted; null when absent or empty. */
export function cookieValue(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const pair of header.split(';')) {
    const equals = pair.indexOf('=');
    if (equals <= 0 || pair.slice(0, equals).trim() !== name) continue;
    let value = pair.slice(equals + 1).trim();
    if (value.length > 1 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    return value || null;
  }
  return null;
}

/** idp's introspection answer, or null when it names no usable user. */
function read(body: string): Session | null {
  let answered: { userId?: unknown; expiresAt?: unknown };
  try {
    answered = JSON.parse(body) as typeof answered;
  } catch {
    return null;
  }
  if (typeof answered.userId !== 'string' || !answered.userId.trim()) return null;
  // A session with no readable expiry is believed for the cache's own window only.
  const parsed =
    typeof answered.expiresAt === 'string' ? Date.parse(answered.expiresAt.trim()) : NaN;
  return {
    userId: answered.userId,
    expiresAt: Number.isNaN(parsed) ? Number.MAX_SAFE_INTEGER : parsed,
  };
}

export class Sessions {
  private readonly sessions = new Lru<Cached>();

  constructor(
    private readonly calls: IdpCalls,
    private readonly now: () => number = Date.now,
  ) {}

  /** Whether the cookie is live. Rejects when idp is away and no believed session stands in. */
  async live(cookie: string): Promise<boolean> {
    const key = fingerprint(cookie);
    const known = this.sessions.get(key);
    const now = this.now();
    if (known && known.freshUntil > now && known.session.expiresAt > now) return true;
    let status: number;
    let body: string;
    try {
      ({ status, body } = await this.calls.introspectSession(cookie));
    } catch (error) {
      const moment = this.now();
      const grace = this.sessions.get(key);
      if (grace && moment < grace.freshUntil + STALE_GRACE_MS && grace.session.expiresAt > moment) {
        console.warn('qits-landing ingress: idp is unreachable; a believed session answers');
        return true;
      }
      throw error;
    }
    const session = status === 200 ? read(body) : null;
    if (!session) {
      this.sessions.delete(key);
      return false;
    }
    this.sessions.set(key, { session, freshUntil: this.now() + CACHE_TTL_MS });
    return true;
  }
}
