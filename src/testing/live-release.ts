import type { Provider } from '@angular/core';
import { LIVE_SOURCE, type LiveSource } from '$core/events/live-source';
import type { LiveFrame } from '$core/events/live-stream';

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

  readonly provider: Provider = {
    provide: LIVE_SOURCE,
    useValue: (url: string) => {
      if (!this.exist) return null;
      const source = new FakeLiveSource(url);
      this.opened.push(source);
      return source;
    },
  };

  /** The connections still open whose query is `query` (`project=qits`). */
  open(query = ''): readonly FakeLiveSource[] {
    return this.opened.filter((source) => !source.closed && source.url.includes(query));
  }
}
