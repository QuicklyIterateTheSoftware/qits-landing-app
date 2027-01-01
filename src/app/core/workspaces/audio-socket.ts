import { QITS_AUDIO_WEB_SOCKET } from '@qits/angular';

/**
 * Re-exports `@qits/angular`'s shared binary audio bridge WebSocket seam (qits-6046, qits-6140).
 */
export {
  BearerBinaryWebSocket,
  isPlatformSocketUrl,
  QITS_AUDIO_WEB_SOCKET,
  type AudioWebSocketFactory,
  type AudioWebSocketLike,
} from '@qits/angular';

/**
 * How the app opens binary agent audio bridge WebSockets: `@qits/angular`'s
 * `QITS_AUDIO_WEB_SOCKET`, the same token under the name this app and its ESLint allowlist use.
 */
export const AUDIO_WEB_SOCKET = QITS_AUDIO_WEB_SOCKET;
