import {
  ANDROID_APP_SIGNED_IN_PATH,
  readAndroidVersion,
  signedInAndroidAppUrl,
} from './android-app';

const REGISTRY = 'https://registry.qits.example.test';
const answer = (status: number, body: string) => async () => new Response(body, { status });

describe('signedInAndroidAppUrl', () => {
  it('is qits-artifacts’ newest APK on the inside, with no key and no token, or empty while the origin is not known', () => {
    expect(signedInAndroidAppUrl(REGISTRY)).toBe(
      'https://registry.qits.example.test/artifacts/apk/qits-landing-kotlinapp/latest',
    );
    expect(signedInAndroidAppUrl('')).toBe('');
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
