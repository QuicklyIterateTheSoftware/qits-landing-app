import { inject, InjectionToken, type Provider } from '@angular/core';
import { FetchEventSource, QitsTokens, type EventSourceLike } from '@qits/angular';

/** A service's own live stream (qits-5566): an `EventSource` that also says why it was refused. */
export interface LiveSource extends EventSourceLike {
  /** The status of the last answer that was not a stream; undefined when there was none. */
  readonly refused?: number;
}

/** Opens a service's live stream; null when there is none to open. */
export type LiveSourceFactory = (url: string) => LiveSource | null;

/**
 * How the app opens a service's own live stream, as `EVENT_SOURCE` opens qits-events'. Unless
 * {@link provideLiveSource} provides it (`app.config.ts`) there is no such stream, and a reader
 * follows the events, as with a service from before its live API: so do the specs that provide none.
 */
export const LIVE_SOURCE = new InjectionToken<LiveSourceFactory>('LIVE_SOURCE', {
  providedIn: 'root',
  factory: () => () => null,
});

/**
 * The streams read with `fetch()` and the bearer in a header, never in the URL, as `EVENT_SOURCE`'s
 * are: the same `FetchEventSource` with the same tokens. It is made here because the shared one does
 * not tell the status of a refusal, and a 404 (an older service) is not a 503 (try again).
 */
export function provideLiveSource(): Provider {
  return {
    provide: LIVE_SOURCE,
    useFactory: (): LiveSourceFactory => {
      const tokens = inject(QitsTokens);
      return (url) => {
        let refused: number | undefined;
        const read: typeof fetch = async (input, init) => {
          const response = await fetch(input, init);
          refused = response.ok ? undefined : response.status;
          return response;
        };
        const source = new FetchEventSource(url, () => tokens.accessToken(), read, {
          retryToken: (used) => tokens.retryToken(used),
        });
        return Object.defineProperty(source, 'refused', { get: () => refused });
      };
    },
  };
}
