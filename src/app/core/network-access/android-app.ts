import { InjectionToken } from '@angular/core';

/**
 * The artifact store's public download of the Android app: `<public origin>` + this. It opens only
 * with a download key (`androidAppUrl(origin, key)`): the link for a phone that has not joined.
 */
export const ANDROID_APP_LATEST_PATH = '/artifacts/public/apk/qits-landing-kotlinapp/latest';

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
 * The Android app's download link on `origin` (the public host: `httpsOriginOf` the token's
 * `pageUrl`, else `PlatformOrigins.page('public')`): the fixed `latest` URL, or '' while the origin is not known (the server render). The Onboarding
 * page's install step offers it (the Network access page offers `signedInAndroidAppUrl`). With `key`,
 * a download key (qits-5197), the link carries it as `?k=<key>`: the public host lets a phone that
 * has not joined download only with the key of the token it was given.
 */
export function androidAppUrl(origin: string, key?: string | null): string {
  if (!origin) return '';
  const url = `${origin}${ANDROID_APP_LATEST_PATH}`;
  return key ? `${url}?k=${encodeURIComponent(key)}` : url;
}

/**
 * The origin of an https URL, with its port unless that is 443; null for anything else. The public
 * host is taken from a minted token's `pageUrl`: qits-onboarding knows where it is (qits-5347).
 */
export function httpsOriginOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const { protocol, origin } = new URL(url);
    return protocol === 'https:' ? origin : null;
  } catch {
    return null;
  }
}

/** A download key: `qk1.<kid>.<payload>.<sig>`, 135 characters of unpadded base64url (qits-5197). */
const DOWNLOAD_KEY = /^qk1\.[A-Za-z0-9_-]{11}\.[A-Za-z0-9_-]{32}\.[A-Za-z0-9_-]{86}$/;

/**
 * The download key an onboarding token carries, the part between `qits_onb_<kind>_` and `~`
 * (`qits_onb_<kind>_<key>~<secret>`); null for a token minted before qits-5197, which has none,
 * and for anything else.
 */
export function downloadKeyOf(token: string | null | undefined): string | null {
  const match = /^qits_onb_[pdwt]_([^~]+)~[A-Za-z0-9_-]{43}$/.exec(token ?? '');
  return match && DOWNLOAD_KEY.test(match[1]) ? match[1] : null;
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
