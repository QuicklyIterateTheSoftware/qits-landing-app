import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LIVE_GRACE_MS, LIVE_HIDDEN_MS, LIVE_RECONNECT_MIN_MS } from '$core/events/live-stream';
import { LIVE_LINGER_MS } from '$core/events/live-subjects';
import { WEB_SOCKET, type WebSocketLike } from '$core/platform/web-socket';
import { BearerWebSocket } from '@qits/angular';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';
import { FakeUseStreams } from '../../../testing/use-stream';
import { followUse, USE_AGAIN_MS, USE_SUBJECTS, UseLive } from './use-live';
import { provideUseSource, type UseSubject } from './use-source';

const SHOP = { kind: 'deployment', id: 'shop' };
const WS = { kind: 'workspace', id: 'ws-7' };
const REFUSED = { kind: 'refused', id: 'workspace/ws-7' };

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
  const opened = async () => {
    await settle();
    return streams.opened;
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
    source.answer({ ...SHOP, n: 1 } as UseSubject); // it is complete, without a row for the workspace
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

  it('says nothing of what the caller may not see, and goes on with the rest', async () => {
    const shop = follow(() => SHOP);
    const other = follow(() => WS);
    await settle();
    streams.opened[0].answer(SHOP, REFUSED);
    expect(other()).toBeUndefined();
    expect(shop()).toEqual(SHOP);
  });

  it('still has what it was told when the last one leaves and the next page shows the same', async () => {
    const live = TestBed.inject(UseLive);
    const leave = [live.hold(SHOP), live.hold(WS)];
    await settle();
    const [source] = streams.opened;
    source.answer(SHOP, REFUSED);
    leave.forEach((each) => each());
    await settle(LIVE_LINGER_MS / 2);
    live.hold(SHOP);
    live.hold(WS);
    await settle(LIVE_LINGER_MS);
    expect(source.asked).toHaveLength(2);
    source.answer(SHOP, REFUSED); // `ready` alone: this connection has both
    expect(live.told(SHOP)).toEqual(SHOP);
    expect(live.told(WS)).toBeUndefined();
    source.answer(REFUSED); // and an end is an end
    expect(live.told(SHOP)).toBeNull();
  });

  it('keeps what it has while one leaves and comes back, whether or not the shorter list was read', async () => {
    const live = TestBed.inject(UseLive);
    live.hold(WS);
    const [source] = await opened();
    let leave = live.hold(SHOP);
    await settle();
    source.answer(SHOP, WS);
    const again = async () => {
      leave();
      await settle();
      leave = live.hold(SHOP);
      await settle();
    };
    await again();
    expect(source.asked).toHaveLength(4);
    source.answer(SHOP, WS); // only the newest list was read
    expect(live.told(SHOP)).toEqual(SHOP);

    await again();
    source.tell({ ...SHOP, gone: true }, { kind: 'ready', list: 5 }); // the shorter one first
    expect(live.told(SHOP)).toEqual(SHOP);
    source.answer(WS); // and by now it has ended
    expect(live.told(SHOP)).toBeNull();
  });

  it('does not take the end of what nobody shows for the end of it', async () => {
    const live = TestBed.inject(UseLive);
    live.hold(WS);
    const [source] = await opened();
    const leave = live.hold(SHOP);
    await settle();
    source.answer(SHOP, WS);
    leave();
    await settle();
    source.tell({ ...SHOP, gone: true });
    live.hold(SHOP);
    expect(live.told(SHOP)).toBeUndefined();
    await settle();
    source.answer(SHOP, WS);
    expect(live.told(SHOP)).toEqual(SHOP);
  });

  it('knows nothing any more of what left the list, until it is told again', async () => {
    const live = TestBed.inject(UseLive);
    live.hold(WS);
    const leave = live.hold(SHOP);
    const [source] = await opened();
    source.answer(WS);
    expect(live.told(SHOP)).toBeNull();
    leave();
    await settle();
    source.answer(WS);
    live.hold(SHOP);
    expect(live.told(SHOP)).toBeUndefined();
  });

  it('tries again some minutes after three handshakes failed, once each time', async () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    const shop = follow(() => SHOP);
    await settle();
    streams.opened[0].fail(404);
    await settle(USE_AGAIN_MS - 1);
    expect(streams.opened).toHaveLength(1);
    await settle(1);
    expect(streams.opened).toHaveLength(2);
    streams.opened[1].fail(404);
    await settle(USE_AGAIN_MS - 1);
    expect(streams.opened).toHaveLength(2);
    await settle(1);
    streams.opened[2].answer(SHOP);
    expect(shop()).toEqual(SHOP);
    random.mockRestore();
  });

  it('closes the connection of a tab that is hidden for a while, and asks again when it is shown', async () => {
    let visibility: DocumentVisibilityState = 'visible';
    const state = vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    const turn = (to: DocumentVisibilityState) => {
      visibility = to;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    follow(() => SHOP);
    await settle();
    streams.opened[0].answer(SHOP);
    turn('hidden');
    await settle(LIVE_HIDDEN_MS - 1);
    expect(streams.opened[0].closed).toBe(false);
    await settle(1);
    expect(streams.opened[0].closed).toBe(true);
    await settle(10 * LIVE_HIDDEN_MS);
    expect(streams.opened).toHaveLength(1);
    turn('visible');
    await settle();
    expect(streams.opened[1].asked).toEqual([['deployment/shop']]);
    state.mockRestore();
  });

  it('asks for no more than the service takes, and says nothing of the rest', async () => {
    const live = TestBed.inject(UseLive);
    const leave = Array.from({ length: USE_SUBJECTS + 1 }, (_, n) =>
      live.hold({ kind: 'deployment', id: `${n}` }),
    );
    await settle();
    streams.opened[0].answer();
    expect(streams.opened[0].asked[0]).toHaveLength(USE_SUBJECTS);
    expect(live.told({ kind: 'deployment', id: `${USE_SUBJECTS - 1}` })).toBeNull();
    const last = { kind: 'deployment', id: `${USE_SUBJECTS}` };
    expect(live.told(last)).toBeUndefined();
    // The place of one that leaves goes to the next, and is not taken back from it.
    leave[0]();
    await settle();
    live.hold({ kind: 'deployment', id: '0' });
    await settle();
    streams.opened[0].answer(last);
    expect(live.told(last)).toEqual(last);
    expect(live.told({ kind: 'deployment', id: '0' })).toBeUndefined();
  });
});

describe('followUse over a WebSocket (nodes-153)', () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    [1000, 'the token has expired'],
    [1012, 'nodes-control was replaced'],
  ])('connects again after %i (%s), with a new token and its list', async (code) => {
    vi.useFakeTimers();
    const sockets: { bearer: string; sent: string[]; socket: WebSocketLike }[] = [];
    let tokens = 0;
    const connect = (url: string) =>
      new BearerWebSocket(
        url,
        async () => `token-${++tokens}`,
        (_, protocols) => {
          const sent: string[] = [];
          const socket = {
            ...{ onopen: null, onmessage: null, onclose: null, onerror: null },
            ...{ readyState: 1, close: () => {}, send: (message: string) => sent.push(message) },
          } as unknown as WebSocketLike;
          sockets.push({ bearer: protocols?.[1] ?? '', sent, socket });
          return socket;
        },
      );
    TestBed.configureTestingModule({
      providers: [
        provideUseSource(),
        provideTestPlatformOrigins({ nodes: 'https://nodes.example.org' }),
        { provide: WEB_SOCKET, useValue: connect },
      ],
    });
    const shop = TestBed.runInInjectionContext(() => followUse(() => SHOP));
    const pass = async (ms = 0) => {
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(ms);
    };
    const tell = (at: number, frame: object) =>
      sockets[at].socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(frame) }));
    await pass();
    sockets[0].socket.onopen?.(new Event('open'));
    tell(0, { ...SHOP, row: { n: 1 } });
    tell(0, { kind: 'ready', list: 1 });
    expect(shop()).toEqual({ n: 1 });

    sockets[0].socket.onclose?.({ code } as CloseEvent);
    await pass(3 * LIVE_RECONNECT_MIN_MS);
    expect(shop()).toEqual({ n: 1 });
    expect(sockets.map(({ bearer }) => bearer)).toEqual(['token-1', 'token-2']);
    sockets[1].socket.onopen?.(new Event('open'));
    expect(sockets[1].sent.map((sent) => JSON.parse(sent))).toEqual([
      { list: 2, subscribe: [SHOP] },
    ]);
    tell(1, { ...SHOP, row: { n: 2 } });
    expect(shop()).toEqual({ n: 2 });
  });
});
