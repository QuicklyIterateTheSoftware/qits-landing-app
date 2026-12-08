import { Injector, PLATFORM_ID, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  EVENT_SOURCE,
  REOPEN_DEBOUNCE_MS,
  type DomainEvent,
  type EventSourceLike,
} from './domain-events';
import { payloadField, REFRESH_DEBOUNCE_MS } from './refresh-on';
import { GITHOST_FOLLOW_LAG_MS, rereadAfterFollowLag } from './reread-after-follow-lag';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';

/** A stand-in for the browser's `EventSource`: lets a spec push frames. */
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

describe('rereadAfterFollowLag', () => {
  let sources: FakeSource[];
  let destroy: { destroy(): void };
  let reloads: number;

  /** Follows `names` (only events whose payload names `wrapper`) in a fresh injection context. */
  function follow(platform = 'browser') {
    sources = [];
    reloads = 0;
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
    // A child injector of its own: its DestroyRef is what the helper and refreshOn stop with.
    const injector = Injector.create({ providers: [], parent: TestBed.inject(Injector) });
    destroy = injector;
    runInInjectionContext(injector, () =>
      rereadAfterFollowLag(
        { reload: () => void reloads++ },
        {
          names: ['SCMPublishCommit'],
          when: (event) => payloadField(event, 'repo') === 'wrapper',
        },
      ),
    );
    vi.advanceTimersByTime(REOPEN_DEBOUNCE_MS);
  }

  const push = (id: string, repo = 'wrapper') =>
    sources
      .filter((source) => source.readyState !== 2)[0]
      ?.push({ id, name: 'SCMPublishCommit', payload: JSON.stringify({ repo }) });

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('reads once more a follow lag after a burst, and only once', () => {
    follow();
    push('1');
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    expect(reloads).toBe(0);
    vi.advanceTimersByTime(GITHOST_FOLLOW_LAG_MS - 1);
    expect(reloads).toBe(0);
    vi.advanceTimersByTime(1);
    expect(reloads).toBe(1);
    vi.advanceTimersByTime(10 * GITHOST_FOLLOW_LAG_MS);
    expect(reloads).toBe(1);
    destroy.destroy();
  });

  it('moves the wait when another burst comes while one waits', () => {
    follow();
    push('1');
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS + GITHOST_FOLLOW_LAG_MS / 2);
    push('2');
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS + GITHOST_FOLLOW_LAG_MS / 2);
    expect(reloads).toBe(0);
    vi.advanceTimersByTime(GITHOST_FOLLOW_LAG_MS / 2);
    expect(reloads).toBe(1);
    destroy.destroy();
  });

  it('ignores the events its filter drops', () => {
    follow();
    push('1', 'another');
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS + GITHOST_FOLLOW_LAG_MS);
    expect(reloads).toBe(0);
    destroy.destroy();
  });

  it('reads nothing once destroyed, even with a wait pending', () => {
    follow();
    push('1');
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS);
    destroy.destroy();
    vi.advanceTimersByTime(GITHOST_FOLLOW_LAG_MS);
    expect(reloads).toBe(0);
  });

  it('does nothing on the server', () => {
    follow('server');
    expect(sources).toHaveLength(0);
    vi.advanceTimersByTime(REFRESH_DEBOUNCE_MS + GITHOST_FOLLOW_LAG_MS);
    expect(reloads).toBe(0);
    destroy.destroy();
  });
});
