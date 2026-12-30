import type { Provider } from '@angular/core';
import { LIVE_SOURCE, type LiveSource } from '$core/events/live-source';
import { LIVE_RECONNECT_MIN_MS, type LiveFrame } from '$core/events/live-stream';
import { LIVE_LINGER_MS } from '$core/events/live-subjects';

/** A stand-in for one connection to a live stream: a spec pushes its frames, or ends it. */
export class FakeLiveSource implements LiveSource {
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = 0;
  refused: number | undefined;
  constructor(readonly url: string) {}

  close(): void {
    this.readyState = 2;
  }

  get closed(): boolean {
    return this.readyState === 2;
  }

  /** Sends `frames`, each one message. */
  tell(...frames: readonly LiveFrame[]): void {
    this.readyState = 1;
    for (const frame of frames) {
      this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(frame) }));
    }
  }

  /** The connection ends, as with its token or a deployment; or is refused with `status`. */
  fail(status?: number): void {
    this.refused = status;
    this.readyState = status === undefined ? 0 : 2;
    this.onerror?.(new Event('error'));
  }
}

/** Every connection a spec's app opened to a live stream, in order. */
export class FakeLiveStreams {
  readonly opened: FakeLiveSource[] = [];

  /** Whether there are streams at all; without them the app follows the events. */
  exist = true;

  /** Whether each is `ready` at once, for a page whose reads wait for that. */
  readyAtOnce = false;

  readonly provider: Provider = {
    provide: LIVE_SOURCE,
    useValue: (url: string) => {
      if (!this.exist) return null;
      const source = new FakeLiveSource(url);
      this.opened.push(source);
      if (this.readyAtOnce) queueMicrotask(() => source.tell({ kind: 'ready' }));
      return source;
    },
  };

  /** The connections still open whose query is `query` (`project=qits`). */
  open(query = ''): readonly FakeLiveSource[] {
    return this.opened.filter((source) => !source.closed && source.url.includes(query));
  }

  /** The connection of `query` ends, its pause passes, and the next one tells `frames`, then `ready`. */
  reconnect(query: string, ...frames: readonly LiveFrame[]): void {
    passing(3 * LIVE_RECONNECT_MIN_MS, () => this.open(query)[0].fail());
    this.open(query)[0].tell(...frames, { kind: 'ready' });
  }

  /** Runs `leave`, and lets the time pass that a stream nobody follows is kept. */
  left(leave: () => void): void {
    passing(LIVE_LINGER_MS, leave);
  }
}

/** Runs `act`, and lets `ms` pass for the timers it starts. */
function passing(ms: number, act: () => void): void {
  vi.useFakeTimers();
  try {
    act();
    vi.advanceTimersByTime(ms);
  } finally {
    vi.useRealTimers();
  }
}
