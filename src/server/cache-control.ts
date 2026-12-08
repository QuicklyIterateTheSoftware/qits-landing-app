import { basename } from 'node:path';

/**
 * Cache headers of what the server sends (qits-3260).
 *
 * - A build file whose name carries the build's content hash (`main-ABCD1234.js`,
 *   `chunk-…`, `styles-….css`, `media/<name>-<hash>.<ext>`) never changes under that name: kept a
 *   year, `immutable`, so a reload does not even revalidate it.
 * - Everything else keeps its name across releases: the service worker (`sw.js`, qits-2297, and the
 *   `ngsw-worker.js` it imports), its manifest, `index.csr.html`, the icons and swagger-ui's
 *   stylesheet (qits-2337). `no-cache`: kept, but asked again every time.
 * - A server-rendered page is `no-cache` too (`SSR_CACHE_CONTROL`).
 *
 * `private`: everything here sits behind the gate, so no shared cache may hand it to another
 * caller.
 */
export const HASHED_CACHE_CONTROL = 'private, max-age=31536000, immutable';
export const UNHASHED_CACHE_CONTROL = 'no-cache';
export const SSR_CACHE_CONTROL = 'no-cache';

/**
 * Angular's output hashing: `-` and eight letters, digits, `_` or `-` before the extension
 * (`main-27RQ6CZN.js`, `chunk-_7j_UNgl.js`).
 */
const HASHED = /-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/;

/** The `Cache-Control` of a static file at `path`. */
export function staticCacheControl(path: string): string {
  return HASHED.test(basename(path)) ? HASHED_CACHE_CONTROL : UNHASHED_CACHE_CONTROL;
}
