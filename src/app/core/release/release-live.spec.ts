import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FakeLiveStreams } from '../../../testing/live-release';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';
import { followRequest, isAway, LIVE_LINGER_MS, ProjectLive, RequestLive } from './release-live';

const step = (id: number, state: string) => ({
  kind: 'step',
  id: String(id),
  row: { id, state },
});
const request = (detail: string) => ({
  kind: 'request',
  id: 'csa-rr-1',
  row: { qualifiedId: 'csa-rr-1', detail },
});
const automation = (kind: string) => ({ kind: 'automation', id: kind, row: { kind } });

describe('RequestLive (qits-5566)', () => {
  const connect = (live: RequestLive, ...frames: Parameters<RequestLive['frame']>[0][]) => {
    live.started();
    frames.forEach((frame) => live.frame(frame));
    live.ready();
  };

  it('shows the rows once they are all there, then each that changes', () => {
    const live = new RequestLive();
    live.started();
    live.frame(request('one'));
    expect(live.request()).toBeUndefined();
    live.ready();
    expect(live.request()?.detail).toBe('one');
    live.frame(request('two'));
    expect(live.request()?.detail).toBe('two');
  });

  it('takes a row away that is gone, and passes over a kind it does not know', () => {
    const live = new RequestLive();
    connect(live, automation('pacts'), automation('tapes'));
    const before = live.automations();
    live.frame(step(1, 'RUNNING'));
    live.frame({ kind: 'lease', id: '1', row: {} });
    expect(live.automations()).toBe(before);
    live.frame({ kind: 'automation', id: 'pacts', gone: true });
    expect(live.automations().map(({ kind }) => kind)).toEqual(['tapes']);
  });

  it('keeps the rows over a reconnect until ready, then drops those that did not come', () => {
    const live = new RequestLive();
    connect(live, request('one'), automation('pacts'), automation('tapes'));
    live.started();
    live.frame(automation('tapes'));
    expect(live.request()?.detail).toBe('one');
    expect(live.automations()).toHaveLength(2);
    live.frame(request('two'));
    live.ready();
    expect(live.request()?.detail).toBe('two');
    expect(live.automations().map(({ kind }) => kind)).toEqual(['tapes']);
  });

  it('says when a step ended, also while the stream was away, and not for those that had', () => {
    const live = new RequestLive();
    connect(live, step(1, 'SUCCEEDED'), step(2, 'RUNNING'), step(3, 'QUEUED'));
    expect(live.stepsEnded()).toBe(0);
    live.frame(step(3, 'RUNNING'));
    expect(live.stepsEnded()).toBe(0);
    live.frame(step(2, 'FAILED'));
    expect(live.stepsEnded()).toBe(1);
    connect(live, step(1, 'SUCCEEDED'), step(2, 'FAILED'), step(3, 'SUCCEEDED'));
    expect(live.stepsEnded()).toBe(2);
    connect(live, step(1, 'SUCCEEDED'), step(2, 'FAILED'), step(3, 'SUCCEEDED'));
    expect(live.stepsEnded()).toBe(2);
  });
});

describe('ProjectLive (qits-5566)', () => {
  it('hands on the ids of a frame, and counts each ready', () => {
    const live = new ProjectLive();
    const told: (readonly string[])[] = [];
    live.changed.subscribe((ids) => told.push(ids));
    live.ready();
    live.frame({ kind: 'requests', ids: ['a-rr-1'] });
    live.frame({ kind: 'other', ids: ['b-rr-1'] });
    expect(told).toEqual([['a-rr-1']]);
    expect(live.readies()).toBe(1);
  });
});

describe('followRequest (qits-5566)', () => {
  let streams: FakeLiveStreams;
  beforeEach(() => {
    vi.useFakeTimers();
    streams = new FakeLiveStreams();
    TestBed.configureTestingModule({ providers: [streams.provider, provideTestPlatformOrigins()] });
  });
  afterEach(() => vi.useRealTimers());

  it('shares one stream per request, moves with its name, and closes it when nobody follows', () => {
    const ref = signal<string | undefined>(undefined);
    TestBed.runInInjectionContext(() => {
      const one = followRequest(ref);
      const other = followRequest(ref);
      TestBed.tick();
      expect(isAway(one())).toBe(true);
      expect(streams.opened).toHaveLength(0);

      ref.set('csa-rr-1');
      TestBed.tick();
      expect(one()).toBe(other());
      expect(streams.opened.map(({ url }) => url)).toEqual(['/release/api/live?request=csa-rr-1']);
      expect(isAway(one())).toBe(false);
      vi.advanceTimersByTime(LIVE_LINGER_MS);
      expect(streams.open('csa-rr-1')).toHaveLength(1);

      ref.set('csa-rr-2');
      TestBed.tick();
      expect(streams.open('csa-rr-1')).toHaveLength(1);
      vi.advanceTimersByTime(LIVE_LINGER_MS);
      expect(streams.open('csa-rr-1')).toHaveLength(0);
      expect(streams.open('csa-rr-2')).toHaveLength(1);
    });
  });
});
