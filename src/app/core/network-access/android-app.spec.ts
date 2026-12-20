import { ANDROID_APP_LATEST_PATH, androidAppUrl, readAndroidVersion } from './android-app';

const ORIGIN = 'https://public.qits.example.test';
const answer = (status: number, body: string) => async () => new Response(body, { status });

describe('androidAppUrl', () => {
  it('is the public host’s fixed latest download, or empty while the origin is not known', () => {
    expect(androidAppUrl(ORIGIN)).toBe(`${ORIGIN}${ANDROID_APP_LATEST_PATH}`);
    expect(androidAppUrl('')).toBe('');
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
