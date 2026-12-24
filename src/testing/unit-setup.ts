/**
 * Setup for the unit tests (`ng test`), which run in jsdom.
 *
 * jsdom has no `EventSource`. A page that follows live updates opens its stream a moment after it is
 * created (`REOPEN_DEBOUNCE_MS`, `DomainEvents`), so on a busy machine that timer fired during a test
 * and failed the whole run with an uncaught ReferenceError, all tests passed (qits-5189). This one
 * never connects and never says a thing. A spec about the stream itself provides `EVENT_SOURCE`.
 */
class SilentEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSED = 2;
  readonly url: string;
  readonly withCredentials: boolean;
  readyState = 0;
  onopen = null;
  onmessage = null;
  onerror = null;

  constructor(url: string | URL, init?: EventSourceInit) {
    super();
    this.url = String(url);
    this.withCredentials = init?.withCredentials ?? false;
  }

  close(): void {
    this.readyState = 2;
  }
}

globalThis.EventSource ??= SilentEventSource as unknown as typeof EventSource;
