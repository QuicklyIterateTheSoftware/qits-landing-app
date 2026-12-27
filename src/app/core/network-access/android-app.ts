import { InjectionToken } from '@angular/core';

/**
 * The newest Android app on the inside (qits-5197): qits-artifacts at
 * `PlatformOrigins.page('artifacts')` (`https://registry.qits.<domain>`) + this, and its
 * `latest.json` + `.json`. Readable by a signed-in person: a browser's `qits-session` cookie
 * (`Domain=qits.<domain>`) opens these two paths, so a signed-in page links to them, and no token
 * goes in the link.
 */
export const ANDROID_APP_SIGNED_IN_PATH = '/artifacts/apk/qits-landing-kotlinapp/latest';

/**
 * The Android app's download link for a signed-in person on `origin` (the `artifacts` host,
 * `PlatformOrigins.page('artifacts')`), or '' while the origin is not known (the server render).
 * The Network access page offers it.
 */
export function signedInAndroidAppUrl(origin: string): string {
  return origin ? `${origin}${ANDROID_APP_SIGNED_IN_PATH}` : '';
}

/**
 * The `fetch` that reads `latest.json`. qits-artifacts' `latest.json` is not an API the generated
 * clients cover, so this is a plain `fetch`; the caller sends the session cookie with it
 * (`credentials: 'include'`). A spec provides its own.
 */
export const ANDROID_APP_FETCH = new InjectionToken<typeof fetch>('ANDROID_APP_FETCH', {
  providedIn: 'root',
  factory: () => (input, init) => globalThis.fetch(input, init),
});

/**
 * The version of the newest published Android app on `origin` (the `artifacts` host,
 * `PlatformOrigins.page('artifacts')`), as its `latest.json` on the inside answers a signed-in
 * browser: the fetch sends the `qits-session` cookie (`credentials: 'include'`), which the host's
 * CORS rule admits from a platform page. Null when it cannot be read: none is published (a 404),
 * the session is gone (a 401), the read fails, or the body names no version. The link
 * (`signedInAndroidAppUrl`) does not depend on it, so a null only drops the version line.
 */
export async function readAndroidVersion(
  origin: string,
  fetcher: typeof fetch,
): Promise<string | null> {
  if (!origin) return null;
  try {
    const response = await fetcher(`${origin}${ANDROID_APP_SIGNED_IN_PATH}.json`, {
      credentials: 'include',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const version =
      typeof body === 'object' && body !== null && 'version' in body ? body.version : undefined;
    return typeof version === 'string' && version !== '' ? version : null;
  } catch {
    return null;
  }
}
