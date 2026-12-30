import { inject, InjectionToken, type Provider } from '@angular/core';
import type { LiveSource } from '$core/events/live-source';
import { WEB_SOCKET, WEB_SOCKET_OPEN } from '$core/platform/web-socket';

/** A thing whose use a page shows: a deployment, a workspace, a node, … by its id. */
export interface UseSubject {
  readonly kind: string;
  readonly id: string;
}

/** The stream of use (nodes-153): a live stream that is told what to carry, as often as that changes. */
export interface UseSource extends LiveSource {
  /** Asks for `subjects`, all of them, and nothing else from now on. `list` comes back with `ready`. */
  ask(subjects: readonly UseSubject[], list: number): void;
}

/** Opens the stream of use; null when there is none to open. */
export type UseSourceFactory = (url: string) => UseSource | null;

/**
 * How the app opens it. Unless {@link provideUseSource} provides it (`app.config.ts`) there is none, and
 * a page shows what it read when it opened: so do the specs that provide none.
 */
export const USE_SOURCE = new InjectionToken<UseSourceFactory>('USE_SOURCE', {
  providedIn: 'root',
  factory: () => () => null,
});

/** After how many handshakes in a row that failed it counts as a nodes-control without the stream. */
export const USE_HANDSHAKES = 3;

/** The service cannot read the list: sending the same one again does not help. */
const POLICY_VIOLATION = 1008;

/** The stream over a WebSocket of nodes-control, which has the bearer as all of the app's have. */
export function provideUseSource(): Provider {
  return {
    provide: USE_SOURCE,
    useFactory: (): UseSourceFactory => {
      const connect = inject(WEB_SOCKET);
      // A browser does not say why a handshake failed: a 404 looks like a service that restarts.
      let failed = 0;
      return (url) => {
        const socket = connect(url.replace(/^http(s?):/, 'ws$1:'));
        let message: string | undefined;
        let refused: number | undefined;
        let opened = false;
        let left = false;
        const source: UseSource = {
          onmessage: null,
          onerror: null,
          get refused() {
            return refused;
          },
          ask(subjects, list) {
            message = JSON.stringify({ list, subscribe: subjects });
            if (socket.readyState === WEB_SOCKET_OPEN) socket.send(message);
          },
          close: () => {
            left = true;
            socket.close();
          },
        } as UseSource;
        socket.onopen = () => {
          opened = true;
          failed = 0;
          if (message !== undefined) socket.send(message);
        };
        socket.onmessage = (event) => source.onmessage?.(event);
        socket.onclose = (event) => {
          if (event.code === POLICY_VIOLATION) refused = 400;
          else if (!opened && !left && ++failed >= USE_HANDSHAKES) refused = 404;
          source.onerror?.(event);
        };
        return source;
      };
    },
  };
}
