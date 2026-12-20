import { InjectionToken } from '@angular/core';

/** The artifact store's public download of the Android app: `<public origin>` + this. */
export const ANDROID_APP_LATEST_PATH = '/artifacts/public/apk/qits-landing-kotlinapp/latest';

/**
 * The Android app's download link on `origin` (the `public` host, `PlatformOrigins.page('public')`):
 * the fixed `latest` URL, or '' while the origin is not known (the server render). The Network
 * access page's Android app box and the Onboarding page's install step both offer it.
 */
export function androidAppUrl(origin: string): string {
  return origin ? `${origin}${ANDROID_APP_LATEST_PATH}` : '';
}

/**
 * The `fetch` that reads `latest.json`. The public host is anonymous and is not an API the
 * generated clients cover, so this is a plain `fetch` that sends no bearer and no cookie; a spec
 * provides its own.
 */
export const ANDROID_APP_FETCH = new InjectionToken<typeof fetch>('ANDROID_APP_FETCH', {
  providedIn: 'root',
  factory: () => (input, init) => globalThis.fetch(input, init),
});

/**
 * The version of the newest published Android app on `origin` (the `public` host,
 * `PlatformOrigins.page('public')`), as its `latest.json` answers it; null when it cannot be read:
 * none is published (a 404), the read fails (a browser on the platform reaches the public host
 * through the private edge, which refuses it) or the body names no version. The download link
 * (`origin` + `ANDROID_APP_LATEST_PATH`) works regardless, so a null only drops the version line.
 */
export async function readAndroidVersion(
  origin: string,
  fetcher: typeof fetch,
): Promise<string | null> {
  if (!origin) return null;
  try {
    const response = await fetcher(`${origin}${ANDROID_APP_LATEST_PATH}.json`, {
      credentials: 'omit',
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
