import { Subject } from 'rxjs';
import { FakeLiveStreams, type FakeLiveSource } from '../../../testing/live-release';
import {
  LIVE_CONNECT_WAIT_MS,
  LIVE_GRACE_MS,
  LIVE_HIDDEN_MS,
  LIVE_SILENCE_MS,
  LiveStream,
} from './live-stream';
import type { LiveSourceFactory } from './live-source';
import type { PageVisibility } from './page-visibility';

describe('LiveStream (qits-5566)', () => {
  let streams: FakeLiveStreams;
  let told: string[];
  let hidden: boolean;
  let hid: Subject<void>;
  let shown: Subject<void>;
  let stream: LiveStream;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    streams = new FakeLiveStreams();
    told = [];
    hidden = false;
    hid = new Subject();
    shown = new Subject();
  });
  afterEach(() => {
    stream.close();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const open = (factory?: LiveSourceFactory) => {
    const page = { hid, shown, hidden: () => hidden } as unknown as PageVisibility;
    const reader = {
      started: () => told.push('started'),
      frame: (frame: { kind: string }) => told.push(frame.kind),
      ready: () => told.push('ready'),
      foreign: ({ kind }: { kind: string }) => kind === 'foreign',
    };
    const { useValue } = streams.provider as unknown as { useValue: LiveSourceFactory };
    stream = new LiveStream('/live', reader, factory ?? useValue, page);
    return stream;
  };
  const last = (): FakeLiveSource => streams.opened.at(-1)!;
  const hide = () => {
    hidden = true;
    hid.next();
  };
  const show = () => {
    hidden = false;
    shown.next();
  };

  it('is live from ready on, hands every frame on but a ping, and passes over what is no frame', () => {
    open();
    expect(stream.mode()).toBe('connecting');
    last().tell({ kind: 'step', id: '1', row: {} });
    expect(stream.mode()).toBe('connecting');
    last().tell({ kind: 'ready' }, { kind: 'ping' }, { kind: 'lease', id: 'x' });
    last().onmessage?.(new MessageEvent('message', { data: 'no json' }));
    expect(stream.mode()).toBe('live');
    expect(told).toEqual(['started', 'step', 'ready', 'lease']);
  });

  it('is away at once and never dials again after a frame of another stream (nodes-104)', () => {
    open();
    last().tell({ kind: 'foreign', id: 'x' }, { kind: 'ready' });
    expect(stream.mode()).toBe('away');
    expect(last().closed).toBe(true);
    expect(told).toEqual(['started']);
    vi.advanceTimersByTime(600_000);
    expect(streams.opened).toHaveLength(1);
  });

  it('is away after the grace when the service went back to another stream, until its own is back (nodes-104)', () => {
    open();
    last().tell({ kind: 'ready' });
    last().fail();
    for (let passed = 0; passed < LIVE_GRACE_MS; passed += 500) {
      vi.advanceTimersByTime(500);
      if (!last().closed) last().tell({ kind: 'foreign', id: 'x' }, { kind: 'ready' });
    }
    expect(stream.mode()).toBe('away');
    vi.advanceTimersByTime(LIVE_SILENCE_MS / 2);
    last().tell({ kind: 'ready' });
    expect(stream.mode()).toBe('live');
  });

  it('is away at once and never dials again after a 404: an older service', async () => {
    open();
    last().fail(404);
    await stream.settled();
    expect(stream.mode()).toBe('away');
    vi.advanceTimersByTime(600_000);
    expect(streams.opened).toHaveLength(1);
  });

  it('tries again later after a 404 of a door that does not say why, and when the tab is shown', () => {
    const page = { hid, shown, hidden: () => hidden } as unknown as PageVisibility;
    const { useValue } = streams.provider as unknown as { useValue: LiveSourceFactory };
    const reader = { started() {}, frame() {}, ready() {}, againAfterMs: 100_000 };
    stream = new LiveStream('/live', reader, useValue, page);
    last().fail(404);
    expect(stream.mode()).toBe('away');
    vi.advanceTimersByTime(99_999);
    expect(streams.opened).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(streams.opened).toHaveLength(2);
    last().fail(404);
    hide();
    vi.advanceTimersByTime(LIVE_HIDDEN_MS - 1);
    show(); // a short look elsewhere is no reason
    expect(streams.opened).toHaveLength(2);
    hide();
    vi.advanceTimersByTime(200_000);
    expect(streams.opened).toHaveLength(2);
    show();
    expect(streams.opened).toHaveLength(3);
    last().tell({ kind: 'ready' });
    expect(stream.mode()).toBe('live');
  });

  it('is away without a door at all', () => {
    open(() => null);
    expect(stream.mode()).toBe('away');
  });

  it('does not keep its readers waiting for a first connection, and takes it when it comes', () => {
    open();
    vi.advanceTimersByTime(LIVE_CONNECT_WAIT_MS);
    expect(stream.mode()).toBe('away');
    last().tell({ kind: 'ready' });
    expect(stream.mode()).toBe('live');
  });

  it('dials again after a 503 or a 401, each time later', () => {
    open();
    last().fail(503);
    expect(stream.mode()).toBe('away');
    const pauses = [1_000, 2_000, 4_000, 8_000, 10_000, 10_000];
    pauses.forEach((pause, i) => {
      vi.advanceTimersByTime(pause - 1);
      expect(streams.opened).toHaveLength(i + 1);
      vi.advanceTimersByTime(1);
      expect(streams.opened).toHaveLength(i + 2);
      last().fail(401);
    });
  });

  it('stays live over a short gap, opened with a new connection', () => {
    open();
    last().tell({ kind: 'ready' });
    last().fail();
    expect(stream.mode()).toBe('live');
    expect(streams.opened[0].closed).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(streams.opened).toHaveLength(2);
    last().tell({ kind: 'ready' });
    vi.advanceTimersByTime(LIVE_GRACE_MS);
    expect(stream.mode()).toBe('live');
    expect(told).toEqual(['started', 'ready', 'started', 'ready']);
  });

  it('is away when it does not come back, also when the service was rolled back, and live again after', () => {
    open();
    last().tell({ kind: 'ready' });
    last().fail();
    vi.advanceTimersByTime(1_000);
    last().fail(404);
    vi.advanceTimersByTime(LIVE_GRACE_MS);
    expect(stream.mode()).toBe('away');
    last().tell({ kind: 'ready' });
    expect(stream.mode()).toBe('live');
  });

  it('opens a stream again that says nothing for a minute; a ping is something', () => {
    open();
    last().tell({ kind: 'ready' });
    vi.advanceTimersByTime(LIVE_SILENCE_MS - 1);
    last().tell({ kind: 'ping' });
    vi.advanceTimersByTime(LIVE_SILENCE_MS - 1);
    expect(streams.opened).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(streams.opened[0].closed).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(streams.opened).toHaveLength(2);
  });

  it('is closed in a tab hidden for a while, and opened when it is shown', () => {
    open();
    last().tell({ kind: 'ready' });
    hide();
    vi.advanceTimersByTime(LIVE_HIDDEN_MS - 1);
    show();
    vi.advanceTimersByTime(LIVE_HIDDEN_MS / 2);
    expect(streams.opened).toHaveLength(1);
    expect(last().closed).toBe(false);

    last().tell({ kind: 'ping' });
    hide();
    vi.advanceTimersByTime(LIVE_HIDDEN_MS);
    expect(last().closed).toBe(true);
    vi.advanceTimersByTime(600_000);
    expect(streams.opened).toHaveLength(1);
    show();
    expect(streams.opened).toHaveLength(2);
    expect(stream.mode()).toBe('live');
    last().tell({ kind: 'ready' });
    expect(stream.mode()).toBe('live');
  });

  it('says nothing more once closed', () => {
    open();
    const source = last();
    stream.close();
    source.tell({ kind: 'ready' });
    vi.advanceTimersByTime(600_000);
    expect(told).toEqual(['started']);
    expect(streams.opened).toHaveLength(1);
  });
});
