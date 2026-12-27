import {
  ANDROID_APP_LATEST_PATH,
  ANDROID_APP_SIGNED_IN_PATH,
  androidAppUrl,
  downloadKeyOf,
  httpsOriginOf,
  readAndroidVersion,
  signedInAndroidAppUrl,
} from './android-app';

const ORIGIN = 'https://public.qits.example.test';
const REGISTRY = 'https://registry.qits.example.test';
/** A key of the right shape (qk1., 11, 32 and 86 characters), not a valid signature. */
const KEY = `qk1.${'A'.repeat(11)}.${'B'.repeat(32)}.${'C'.repeat(86)}`;
const SECRET = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';
const answer = (status: number, body: string) => async () => new Response(body, { status });

describe('androidAppUrl', () => {
  it('is the public host’s fixed latest download, or empty while the origin is not known', () => {
    expect(androidAppUrl(ORIGIN)).toBe(`${ORIGIN}${ANDROID_APP_LATEST_PATH}`);
    expect(androidAppUrl('')).toBe('');
  });

  it('carries a download key as k, and none without one', () => {
    expect(androidAppUrl(ORIGIN, KEY)).toBe(`${ORIGIN}${ANDROID_APP_LATEST_PATH}?k=${KEY}`);
    expect(androidAppUrl(ORIGIN, null)).toBe(`${ORIGIN}${ANDROID_APP_LATEST_PATH}`);
    expect(androidAppUrl('', KEY)).toBe('');
  });
});

describe('httpsOriginOf', () => {
  it('is an https URL’s origin, with its port unless that is 443', () => {
    expect(httpsOriginOf(`${ORIGIN}/onboarding/?k=a#t=b`)).toBe(ORIGIN);
    expect(httpsOriginOf(`${ORIGIN}:443/onboarding/`)).toBe(ORIGIN);
    expect(httpsOriginOf(`${ORIGIN}:8443/onboarding/`)).toBe(`${ORIGIN}:8443`);
  });

  it('is null for what is not an https URL', () => {
    for (const url of ['http://qits.example.test/', '/onboarding/', 'not a URL', '', null]) {
      expect(httpsOriginOf(url)).toBeNull();
    }
  });
});

describe('signedInAndroidAppUrl', () => {
  it('is qits-artifacts’ newest APK on the inside, with no key and no token, or empty while the origin is not known', () => {
    expect(signedInAndroidAppUrl(REGISTRY)).toBe(
      'https://registry.qits.example.test/artifacts/apk/qits-landing-kotlinapp/latest',
    );
    expect(signedInAndroidAppUrl('')).toBe('');
  });
});

describe('downloadKeyOf', () => {
  it('is the part of a token between its kind and the tilde', () => {
    expect(downloadKeyOf(`qits_onb_d_${KEY}~${SECRET}`)).toBe(KEY);
    expect(downloadKeyOf(`qits_onb_p_${KEY}~${SECRET}`)).toBe(KEY);
  });

  it('is null for a token from before download keys, and for anything else', () => {
    for (const token of [
      `qits_onb_d_${SECRET}`,
      `qits_onb_d_${KEY.slice(1)}~${SECRET}`,
      `qits_onb_d_qk2${KEY.slice(3)}~${SECRET}`,
      `qits_onb_x_${KEY}~${SECRET}`,
      `qits_onb_d_${KEY}~`,
      `qits_onb_d_${KEY}${SECRET}`,
      '',
      null,
      undefined,
    ]) {
      expect(downloadKeyOf(token)).toBeNull();
    }
  });
});

describe('readAndroidVersion', () => {
  it('reads the version of the newest APK on the inside, sending the session cookie', async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const app = await readAndroidVersion(REGISTRY, (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      calls.push([String(input), init]);
      return new Response(JSON.stringify({ name: 'qits.apk', version: '2026.1218.1' }));
    }) as typeof fetch);
    expect(app).toBe('2026.1218.1');
    expect(calls.map(([url]) => url)).toEqual([`${REGISTRY}${ANDROID_APP_SIGNED_IN_PATH}.json`]);
    expect(calls[0][1]?.credentials).toBe('include');
  });

  it('answers null while none is published (404), without a session (401), on a failure and on a body with no version', async () => {
    expect(await readAndroidVersion(REGISTRY, answer(404, 'not found') as typeof fetch)).toBeNull();
    expect(await readAndroidVersion(REGISTRY, answer(401, '') as typeof fetch)).toBeNull();
    expect(
      await readAndroidVersion(REGISTRY, (async () => {
        throw new TypeError('network');
      }) as typeof fetch),
    ).toBeNull();
    expect(await readAndroidVersion(REGISTRY, answer(200, '{}') as typeof fetch)).toBeNull();
    expect(await readAndroidVersion(REGISTRY, answer(200, 'nope') as typeof fetch)).toBeNull();
  });

  it('reads nothing without an origin (the server render)', async () => {
    expect(await readAndroidVersion('', answer(200, '{}') as typeof fetch)).toBeNull();
  });
});
