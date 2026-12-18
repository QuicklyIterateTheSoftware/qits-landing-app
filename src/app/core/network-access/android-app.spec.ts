import { ANDROID_APP_LATEST_PATH, readAndroidApp } from './android-app';

const ORIGIN = 'https://public.qits.example.test';
const answer = (status: number, body: string) => async () => new Response(body, { status });

describe('readAndroidApp', () => {
  it('reads the version of the published APK and links its latest URL', async () => {
    const calls: string[] = [];
    const app = await readAndroidApp(ORIGIN, (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ name: 'qits.apk', version: '2026.1218.1' }));
    }) as typeof fetch);
    expect(app).toEqual({ url: ORIGIN + ANDROID_APP_LATEST_PATH, version: '2026.1218.1' });
    expect(calls).toEqual([`${ORIGIN}${ANDROID_APP_LATEST_PATH}.json`]);
  });

  it('answers null while none is published (404), on a failure and on a body with no version', async () => {
    expect(await readAndroidApp(ORIGIN, answer(404, 'not found') as typeof fetch)).toBeNull();
    expect(
      await readAndroidApp(ORIGIN, (async () => {
        throw new TypeError('network');
      }) as typeof fetch),
    ).toBeNull();
    expect(await readAndroidApp(ORIGIN, answer(200, '{}') as typeof fetch)).toBeNull();
    expect(await readAndroidApp(ORIGIN, answer(200, 'nope') as typeof fetch)).toBeNull();
  });

  it('reads nothing without an origin (the server render)', async () => {
    expect(await readAndroidApp('', answer(200, '{}') as typeof fetch)).toBeNull();
  });
});
