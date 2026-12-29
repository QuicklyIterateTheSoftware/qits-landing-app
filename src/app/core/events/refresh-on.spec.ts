import { DestroyRef, Injector, PLATFORM_ID, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  EVENT_SOURCE,
  REOPEN_DEBOUNCE_MS,
  type DomainEvent,
  type EventSourceLike,
} from './domain-events';
import {
  injectRefreshOn,
  payloadField,
  payloadIds,
  REFRESH_DEBOUNCE_MS,
  REFRESH_LONGEST_WAIT_MS,
  refreshOn,
} from './refresh-on';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';

/** A stand-in for the browser's `EventSource`: records its URL, and lets a spec push frames. */
class FakeSource implements EventSourceLike {
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = 1;
  constructor(readonly url: string) {}
  close(): void {
    this.readyState = 2;
  }
  push(event: Partial<DomainEvent>): void {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(event) }));
  }
}

/** A `DestroyRef` a spec destroys by hand. */
class ManualDestroy implements DestroyRef {
  private readonly callbacks = new Set<() => void>();
  destroyed = false;
  onDestroy(callback: () => void): () => void {
    this.callbacks.add(callback);
    return () => this.callbacks.delete(callback);
  }
  destroy(): void {
    this.destroyed = true;
    this.callbacks.forEach((callback) => callback());
  }
}

describe('refreshOn', () => {
  let sources: FakeSource[];

  function injector(platform = 'browser'): Injector {
    sources = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: platform },
        provideTestPlatformOrigins({}),
        {
          provide: EVENT_SOURCE,
          useValue: (url: string) => {
            const source = new FakeSource(url);
            sources.push(source);
            return source;
          },
        },
      ],
    });
    return TestBed.inject(Injector);
  }

  const live = () => sources.filter((source) => source.readyState !== 2);
  const ofProject = (projectId: string, more: object = {}) =>
    JSON.stringify({ projectId, ...more });

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('reads again once a burst pauses, handed the events that concern it', () => {
    const destroy = new ManualDestroy();
    const bursts: string[][] = [];
    runInInjectionContext(injector(), () =>
      refreshOn(
        {
          names: ['ReleaseRequestChanged', 'BuildFailed'],
          when: (_, ids) => ids.project === 'p1',
          refresh: (events) => void bursts.push(events.map((event) => event.id ?? '')),
        },
        destroy,
      ),
    );
    vi.advanceTimersByTime(REOPEN_DEBOUNCE_MS);
    const stream = live()[0];
    stream.push({ id: '1', name: 'ReleaseRequestChanged', payload: ofProject('p1') });
    stream.push({ id: '2', name: 'BuildFailed', payload: ofProject('p2') });
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS - 1);
    stream.push({ id: '3', name: 'BuildFailed', payload: ofProject('p1') });
    // An event of a name it did not ask for never reaches it.
    stream.push({ id: '4', name: 'SCMRelease', payload: ofProject('p1') });
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS - 1);
    expect(bursts).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(bursts).toEqual([['1', '3']]);

    stream.push({ id: '5', name: 'BuildFailed', payload: ofProject('p2') });
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    expect(bursts).toHaveLength(1);
    destroy.destroy();
  });

  it('reads again every longest wait while events keep coming, and loses none of them', () => {
    const destroy = new ManualDestroy();
    const bursts: { at: number; ids: number[] }[] = [];
    let now = 0;
    const pass = (ms: number) => {
      for (const end = now + ms; now < end;) {
        now += 100;
        vi.advanceTimersByTime(100);
      }
    };
    runInInjectionContext(injector(), () =>
      refreshOn(
        {
          names: ['EntityTransitioned'],
          refresh: (events) =>
            void bursts.push({ at: now, ids: events.map((event) => Number(event.id)) }),
        },
        destroy,
      ),
    );
    vi.advanceTimersByTime(REOPEN_DEBOUNCE_MS);
    // An event each 700 ms for 20 s: they never pause for the second a burst waits. The id is the
    // time it came.
    const sent: number[] = [];
    while (now < 20_000) {
      live()[0].push({ id: String(now), name: 'EntityTransitioned' });
      sent.push(now);
      pass(700);
    }
    pass(10_000);
    expect(bursts.length).toBeGreaterThan(5);
    for (const { at, ids } of bursts) {
      expect(at - ids[0]).toBeLessThanOrEqual(REFRESH_LONGEST_WAIT_MS);
    }
    expect(bursts[0].at).toBe(REFRESH_LONGEST_WAIT_MS);
    // Every event is in one burst, in its order; the last is read at the latest after the pause.
    expect(bursts.flatMap(({ ids }) => ids)).toEqual(sent);
    expect(bursts.at(-1)!.at).toBeLessThanOrEqual(sent.at(-1)! + REFRESH_DEBOUNCE_MS);
    destroy.destroy();
  });

  it('keeps a wait longer than the longest one, when told so', () => {
    const destroy = new ManualDestroy();
    let refreshed = 0;
    runInInjectionContext(injector(), () =>
      refreshOn(
        { names: ['SCMRelease'], debounceMs: 15_000, refresh: () => void refreshed++ },
        destroy,
      ),
    );
    vi.advanceTimersByTime(REOPEN_DEBOUNCE_MS);
    live()[0].push({ id: '1', name: 'SCMRelease' });
    vi.advanceTimersByTime(14_999);
    expect(refreshed).toBe(0);
    vi.advanceTimersByTime(1);
    expect(refreshed).toBe(1);
    destroy.destroy();
  });

  it('waits as long as it is told to, and stops when its DestroyRef is destroyed', () => {
    const destroy = new ManualDestroy();
    let refreshed = 0;
    runInInjectionContext(injector(), () =>
      refreshOn(
        { names: ['SCMRelease'], debounceMs: 50, refresh: () => void refreshed++ },
        destroy,
      ),
    );
    vi.advanceTimersByTime(REOPEN_DEBOUNCE_MS);
    live()[0].push({ id: '1', name: 'SCMRelease' });
    vi.advanceTimersByTime(50);
    expect(refreshed).toBe(1);

    live()[0].push({ id: '2', name: 'SCMRelease' });
    destroy.destroy();
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    expect(refreshed).toBe(1);
    vi.advanceTimersByTime(REOPEN_DEBOUNCE_MS);
    expect(live()).toHaveLength(0);
  });

  it('subscribes later through injectRefreshOn, with the DestroyRef it is handed', () => {
    const destroy = new ManualDestroy();
    const follow = runInInjectionContext(injector(), () => injectRefreshOn());
    let refreshed = 0;
    follow({ names: ['EntityTransitioned'], refresh: () => void refreshed++ }, destroy);
    vi.advanceTimersByTime(REOPEN_DEBOUNCE_MS);
    live()[0].push({ id: '1', name: 'EntityTransitioned' });
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    expect(refreshed).toBe(1);
    destroy.destroy();
  });

  describe('in a hidden tab (qits-5108)', () => {
    let visibility: DocumentVisibilityState;
    beforeEach(() => {
      visibility = 'visible';
      vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    });
    afterEach(() => vi.restoreAllMocks());
    const hide = () => {
      visibility = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
    };
    const show = () => {
      visibility = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
    };

    it('reads nothing again while hidden, and once when shown, with every event it held', () => {
      const destroy = new ManualDestroy();
      const bursts: string[][] = [];
      runInInjectionContext(injector(), () =>
        refreshOn(
          {
            names: ['EntityTransitioned'],
            when: (_, ids) => ids.project === 'p1',
            refresh: (events) => void bursts.push(events.map((event) => event.id ?? '')),
          },
          destroy,
        ),
      );
      vi.advanceTimersByTime(REOPEN_DEBOUNCE_MS);
      const stream = live()[0];
      hide();
      stream.push({ id: '1', name: 'EntityTransitioned', payload: ofProject('p1') });
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
      stream.push({ id: '2', name: 'EntityTransitioned', payload: ofProject('p2') });
      stream.push({ id: '3', name: 'EntityTransitioned', payload: ofProject('p1') });
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS * 5);
      expect(bursts).toEqual([]);

      show();
      expect(bursts).toEqual([['1', '3']]);
      // Shown again with nothing more held: nothing more to read.
      hide();
      show();
      expect(bursts).toHaveLength(1);

      // Shown, it reads again as before.
      stream.push({ id: '4', name: 'EntityTransitioned', payload: ofProject('p1') });
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
      expect(bursts).toEqual([['1', '3'], ['4']]);
      destroy.destroy();
    });

    it('reads nothing when shown again after hearing nothing that concerns it', () => {
      const destroy = new ManualDestroy();
      let refreshed = 0;
      runInInjectionContext(injector(), () =>
        refreshOn(
          {
            names: ['EntityTransitioned'],
            when: (_, ids) => ids.project === 'p1',
            refresh: () => void refreshed++,
          },
          destroy,
        ),
      );
      vi.advanceTimersByTime(REOPEN_DEBOUNCE_MS);
      hide();
      live()[0].push({ id: '1', name: 'EntityTransitioned', payload: ofProject('p2') });
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
      show();
      expect(refreshed).toBe(0);
      destroy.destroy();
    });

    it('holds a burst that ends after the tab was hidden, through injectRefreshOn too', () => {
      const destroy = new ManualDestroy();
      const follow = runInInjectionContext(injector(), () => injectRefreshOn());
      let refreshed = 0;
      follow({ names: ['EntityTransitioned'], refresh: () => void refreshed++ }, destroy);
      vi.advanceTimersByTime(REOPEN_DEBOUNCE_MS);
      live()[0].push({ id: '1', name: 'EntityTransitioned' });
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS - 1);
      hide();
      vi.advanceTimersByTime(1);
      expect(refreshed).toBe(0);
      show();
      expect(refreshed).toBe(1);
      destroy.destroy();
      hide();
      show();
      expect(refreshed).toBe(1);
    });

    it('stops holding once its DestroyRef is destroyed', () => {
      const destroy = new ManualDestroy();
      let refreshed = 0;
      runInInjectionContext(injector(), () =>
        refreshOn({ names: ['SCMRelease'], refresh: () => void refreshed++ }, destroy),
      );
      vi.advanceTimersByTime(REOPEN_DEBOUNCE_MS);
      hide();
      live()[0].push({ id: '1', name: 'SCMRelease' });
      vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
      destroy.destroy();
      show();
      expect(refreshed).toBe(0);
    });
  });

  it('does nothing on the server', () => {
    const destroy = new ManualDestroy();
    let refreshed = 0;
    const subscription = runInInjectionContext(injector('server'), () =>
      refreshOn({ names: ['SCMRelease'], refresh: () => void refreshed++ }, destroy),
    );
    vi.advanceTimersByTime(REOPEN_DEBOUNCE_MS + REFRESH_DEBOUNCE_MS);
    expect(sources).toHaveLength(0);
    expect(refreshed).toBe(0);
    expect(subscription.closed).toBe(true);
  });
});

describe('payloadIds', () => {
  it('reads the ids a payload names, numbers as strings', () => {
    const ids = payloadIds({
      payload: JSON.stringify({
        projectId: 'p1',
        projectSlug: 'contract',
        releaseRequestId: 'rr1',
        runId: 'run1',
        agentId: 'a1',
        workId: 'w1',
        qualifiedId: 'qits-1',
        workQualifiedId: 'contract-1',
        workspaceId: 4151,
        deploymentId: 'd1',
        runnerId: 'x1',
      }),
    });
    expect(ids).toEqual({
      project: 'contract',
      releaseRequestId: 'rr1',
      runId: 'run1',
      agentId: 'a1',
      workQualifiedId: 'contract-1',
      workspaceId: '4151',
      deploymentId: 'd1',
      runnerId: 'x1',
      qualifiedIds: ['qits-1'],
      projects: ['contract'],
    });
  });

  it('reads a project by its slug field, else by projectId', () => {
    expect(payloadIds({ payload: '{"projectId":"qits"}' }).project).toBe('qits');
    expect(payloadIds({ payload: '{"projectId":"u","projectSlug":"qits"}' }).project).toBe('qits');
    expect(payloadIds({ payload: '{"projectId":"u","projectSlug":""}' }).project).toBe('u');
  });

  it('reads the work items and projects an EntityTransitioned names in its entities', () => {
    const ids = payloadIds({
      name: 'EntityTransitioned',
      payload: JSON.stringify({
        entities: [
          { entityId: 'e1', qualifiedId: 'qits-1', projectId: 'p1' },
          { entityId: 'e2', qualifiedId: 'qits-12', projectId: 'p1' },
        ],
      }),
    });
    expect(ids.qualifiedIds).toEqual(['qits-1', 'qits-12']);
    expect(ids.projects).toEqual(['p1']);
    expect(ids.project).toBeUndefined();
  });

  it('names nothing for a payload that is absent, not JSON, or not an object', () => {
    const none = { qualifiedIds: [], projects: [] };
    expect(payloadIds({})).toMatchObject(none);
    expect(payloadIds({ payload: 'not json' })).toMatchObject(none);
    expect(payloadIds({ payload: '[1]' })).toMatchObject(none);
    expect(payloadIds({ payload: '{}' }).project).toBeUndefined();
  });
});

describe('payloadField', () => {
  it('reads one top-level string or number, as a string', () => {
    const event = { payload: '{"state":"FINALIZED","heldRuns":0,"parents":["a"]}' };
    expect(payloadField(event, 'state')).toBe('FINALIZED');
    expect(payloadField(event, 'heldRuns')).toBe('0');
    expect(payloadField(event, 'parents')).toBeUndefined();
    expect(payloadField(event, 'absent')).toBeUndefined();
    expect(payloadField({ payload: 'not json' }, 'state')).toBeUndefined();
  });
});
