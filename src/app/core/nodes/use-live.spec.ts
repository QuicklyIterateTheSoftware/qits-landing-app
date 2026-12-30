import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LIVE_GRACE_MS, LIVE_RECONNECT_MIN_MS } from '$core/events/live-stream';
import { LIVE_LINGER_MS } from '$core/events/live-subjects';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';
import { FakeUseStreams } from '../../../testing/use-stream';
import { followUse, USE_SUBJECTS, UseLive } from './use-live';
import type { UseSubject } from './use-source';

const SHOP = { kind: 'deployment', id: 'shop' };
const WS = { kind: 'workspace', id: 'ws-7' };

describe('followUse (nodes-153)', () => {
  let streams: FakeUseStreams;
  beforeEach(() => {
    vi.useFakeTimers();
    streams = new FakeUseStreams();
    TestBed.configureTestingModule({ providers: [streams.provider, provideTestPlatformOrigins()] });
  });
  afterEach(() => vi.useRealTimers());

  const settle = async (ms = 0) => {
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(ms);
    TestBed.tick();
  };
  const follow = (subject: () => UseSubject | undefined) =>
    TestBed.runInInjectionContext(() => followUse(subject));

  it('has one connection for all that is shown, and changes its list there', async () => {
    const second = signal<UseSubject | undefined>(undefined);
    const shop = follow(() => SHOP);
    const other = follow(second);
    const same = follow(() => ({ ...SHOP }));
    await settle();
    expect(streams.opened.map(({ url }) => url)).toEqual(['/nodes/api/use/live']);
    const [source] = streams.opened;
    expect(source.asked).toEqual([['deployment/shop']]);
    expect(shop()).toBeUndefined();
    source.answer({ ...SHOP, n: 1 } as UseSubject);
    expect(shop()).toEqual({ ...SHOP, n: 1 });
    expect(same()).toBe(shop());
    expect(other()).toBeUndefined();

    second.set(WS);
    await settle();
    expect(source.asked[1]).toEqual(['deployment/shop', 'workspace/ws-7']);
    expect(other()).toBeUndefined();
    source.tell({ kind: 'ready', list: 1 }); // that of the list before
    expect(other()).toBeUndefined();
    source.answer(); // it is complete, without a row
    expect(other()).toBeNull();
    expect(shop()).toEqual({ ...SHOP, n: 1 });

    second.set(undefined);
    await settle();
    expect(source.asked[2]).toEqual(['deployment/shop']);
    source.tell({ ...SHOP, gone: true });
    expect(shop()).toBeNull();
    expect(streams.opened).toHaveLength(1);
  });

  it('keeps what it has over a short gap, and asks again on the new connection', async () => {
    const shop = follow(() => SHOP);
    await settle();
    streams.opened[0].answer(SHOP);
    streams.opened[0].fail();
    await settle(3 * LIVE_RECONNECT_MIN_MS);
    expect(shop()).toEqual(SHOP);
    const again = streams.opened[1];
    expect(again.asked).toEqual([['deployment/shop']]);
    again.answer();
    expect(shop()).toBeNull();
  });

  it('says nothing while there is no stream for longer', async () => {
    const shop = follow(() => SHOP);
    await settle();
    streams.opened[0].answer(SHOP);
    streams.opened[0].fail(400);
    await settle(LIVE_GRACE_MS);
    expect(shop()).toBeUndefined();
    expect(streams.opened).toHaveLength(1);
  });

  it('ends the connection a moment after the last one left', async () => {
    const live = TestBed.inject(UseLive);
    const leave = live.hold(SHOP);
    await settle();
    leave();
    await settle(LIVE_LINGER_MS / 2);
    const next = live.hold(WS); // the next page
    await settle(LIVE_LINGER_MS);
    expect(streams.opened[0].closed).toBe(false);
    expect(streams.opened[0].asked.at(-1)).toEqual(['workspace/ws-7']);
    next();
    await settle(LIVE_LINGER_MS);
    expect(streams.opened[0].closed).toBe(true);
    live.hold(SHOP);
    await settle();
    expect(streams.opened).toHaveLength(2);
  });

  it('asks for no more than the service takes, and says nothing of the rest', async () => {
    const live = TestBed.inject(UseLive);
    for (let n = 0; n <= USE_SUBJECTS; n++) live.hold({ kind: 'deployment', id: `${n}` });
    await settle();
    streams.opened[0].answer();
    expect(streams.opened[0].asked[0]).toHaveLength(USE_SUBJECTS);
    expect(live.told({ kind: 'deployment', id: `${USE_SUBJECTS - 1}` })).toBeNull();
    expect(live.told({ kind: 'deployment', id: `${USE_SUBJECTS}` })).toBeUndefined();
  });
});
