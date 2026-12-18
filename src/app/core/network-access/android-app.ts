import { InjectionToken } from '@angular/core';

/** The artifact store's public download of the Android app: `<public origin>` + this. */
export const ANDROID_APP_LATEST_PATH = '/artifacts/public/apk/qits-landing-kotlinapp/latest';

/** The newest published APK, as `latest.json` answers it (epic qits-2397). */
export interface AndroidApp {
  /** Where the APK is downloaded: `<public origin>/artifacts/public/apk/…/latest`. */
  readonly url: string;
  readonly version: string;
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
 * The newest published Android app on `origin` (the `public` host, `PlatformOrigins.page('public')`),
 * or null while none is published (a 404) or the read fails: the page then shows nothing.
 */
export async function readAndroidApp(
  origin: string,
  fetcher: typeof fetch,
): Promise<AndroidApp | null> {
  if (!origin) return null;
  const url = `${origin}${ANDROID_APP_LATEST_PATH}`;
  try {
    const response = await fetcher(`${url}.json`, {
      credentials: 'omit',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const version =
      typeof body === 'object' && body !== null && 'version' in body ? body.version : undefined;
    return typeof version === 'string' && version !== '' ? { url, version } : null;
  } catch {
    return null;
  }
}
