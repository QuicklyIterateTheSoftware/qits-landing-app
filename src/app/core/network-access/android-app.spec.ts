import {
  ANDROID_APP_LATEST_PATH,
  androidAppUrl,
  downloadKeyOf,
  readAndroidVersion,
} from './android-app';

const ORIGIN = 'https://public.qits.example.test';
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
  it('reads the version of the published APK', async () => {
    const calls: string[] = [];
    const app = await readAndroidVersion(ORIGIN, (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ name: 'qits.apk', version: '2026.1218.1' }));
    }) as typeof fetch);
    expect(app).toBe('2026.1218.1');
    expect(calls).toEqual([`${ORIGIN}${ANDROID_APP_LATEST_PATH}.json`]);
  });

  it('answers null while none is published (404), when the read is refused (421), on a failure and on a body with no version', async () => {
    expect(await readAndroidVersion(ORIGIN, answer(404, 'not found') as typeof fetch)).toBeNull();
    expect(await readAndroidVersion(ORIGIN, answer(421, '') as typeof fetch)).toBeNull();
    expect(
      await readAndroidVersion(ORIGIN, (async () => {
        throw new TypeError('network');
      }) as typeof fetch),
    ).toBeNull();
    expect(await readAndroidVersion(ORIGIN, answer(200, '{}') as typeof fetch)).toBeNull();
    expect(await readAndroidVersion(ORIGIN, answer(200, 'nope') as typeof fetch)).toBeNull();
  });

  it('reads nothing without an origin (the server render)', async () => {
    expect(await readAndroidVersion('', answer(200, '{}') as typeof fetch)).toBeNull();
  });
});
