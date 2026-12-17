import { breather, whenVisible } from './follow';

describe('follow', () => {
  afterEach(() => {
    delete (document as { visibilityState?: string }).visibilityState;
    vi.useRealTimers();
  });

  const hidden = (yes: boolean) =>
    Object.defineProperty(document, 'visibilityState', {
      value: yes ? 'hidden' : 'visible',
      configurable: true,
    });

  it('goes on at once while the page is visible', async () => {
    hidden(false);
    await expect(whenVisible(document, new AbortController().signal)).resolves.toBeUndefined();
  });

  it('waits for a hidden page to be seen again', async () => {
    hidden(true);
    let seen = false;
    const waiting = whenVisible(document, new AbortController().signal).then(() => (seen = true));
    document.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    expect(seen).toBe(false);
    hidden(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await waiting;
    expect(seen).toBe(true);
  });

  it('stops waiting when the follower stops', async () => {
    hidden(true);
    const stop = new AbortController();
    const waiting = whenVisible(document, stop.signal);
    stop.abort();
    await expect(waiting).resolves.toBeUndefined();
  });

  it('pauses for the time asked', async () => {
    vi.useFakeTimers();
    let done = false;
    const pause = breather(2000).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(1999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await pause;
    expect(done).toBe(true);
  });
});
