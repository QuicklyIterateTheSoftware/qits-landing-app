import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FakeLiveStreams } from '../../../testing/live-release';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';
import { followAgents } from '$core/workspaces/agents-live';
import { followChanged, LIVE_READ_EVERY_MS } from './live-changes';
import { LIVE_GRACE_MS } from './live-stream';
import { idsOf, LiveChanges } from './live-subjects';
import { rowsAsEvents } from './row-events';

describe('LiveChanges (qits-5566)', () => {
  it('hands on the ids of its kind, and counts each ready', () => {
    const live = new LiveChanges(idsOf('requests'));
    const told: (readonly string[])[] = [];
    live.changed.subscribe((ids) => told.push(ids));
    live.ready();
    live.frame({ kind: 'requests', ids: ['a-rr-1'] });
    live.frame({ kind: 'other', ids: ['b-rr-1'] });
    expect(told).toEqual([['a-rr-1']]);
    expect(live.readies()).toBe(1);
  });

  it('hands on the rows of its kind as the event whose payload they have (qits-5603)', () => {
    const pick = rowsAsEvents('room', 'RefinementRoomChanged');
    expect(pick({ kind: 'room', id: '7/DRAFT', row: { kind: 'DRAFT' } })).toEqual([
      { name: 'RefinementRoomChanged', payload: '{"kind":"DRAFT"}' },
    ]);
    expect(pick({ kind: 'agent', id: 'desk', row: {} })).toBeUndefined();
    expect(pick({ kind: 'room', id: '7/DRAFT', gone: true })).toBeUndefined();
  });
});

describe('followChanged (qits-5603)', () => {
  let streams: FakeLiveStreams;
  const reload = vi.fn(() => true);
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    reload.mockClear();
    streams = new FakeLiveStreams();
    TestBed.configureTestingModule({ providers: [streams.provider, provideTestPlatformOrigins()] });
    TestBed.runInInjectionContext(() =>
      followChanged(followAgents(), { reload, isLoading: signal(false) }, (ids) =>
        ids.includes('mine'),
      ),
    );
    TestBed.tick();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  const tell = (...ids: string[]) => {
    streams.open()[0].tell({ kind: 'agents', ids });
    TestBed.tick();
  };
  const ready = () => {
    streams.open()[0].tell({ kind: 'ready' });
    TestBed.tick();
  };
  const pass = (ms: number) => {
    vi.advanceTimersByTime(ms);
    TestBed.tick();
  };

  it('reads again for what it counts, at once and then at most every two seconds', () => {
    expect(streams.opened.map(({ url }) => url)).toEqual(['/workspaces/api/live']);
    ready();
    tell('other');
    expect(reload).toHaveBeenCalledTimes(0);
    for (let i = 0; i < 4; i++) {
      tell('mine');
      pass(500);
    }
    // The first one, and one at the end of the two seconds: none is held back for longer.
    expect(reload).toHaveBeenCalledTimes(2);
    pass(LIVE_READ_EVERY_MS);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('reads again once when a lost stream is back, and once when it stays away', () => {
    ready();
    expect(reload).toHaveBeenCalledTimes(0);
    streams.open()[0].fail();
    pass(1_000);
    expect(reload).toHaveBeenCalledTimes(0);
    ready();
    expect(reload).toHaveBeenCalledTimes(1);
    streams.open()[0].fail();
    streams.exist = false;
    pass(LIVE_GRACE_MS);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
