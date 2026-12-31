import { TestBed } from '@angular/core/testing';
import {
  BEARER_PROTOCOL,
  QITS_SIGN_IN,
  QitsTokens,
  WEB_SOCKET_CLOSED,
  WEB_SOCKET_CONNECTING,
  WEB_SOCKET_OPEN,
} from '@qits/angular';
import {
  AUDIO_WEB_SOCKET,
  BearerBinaryWebSocket,
  isPlatformSocketUrl,
  type AudioWebSocketLike,
} from './audio-socket';

class FakeRawBinarySocket implements AudioWebSocketLike {
  binaryType: BinaryType = 'blob';
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = WEB_SOCKET_CONNECTING;
  readonly sent: BufferSource[] = [];
  closedWith: { code?: number; reason?: string } | null = null;

  constructor(
    readonly url: string,
    readonly protocols?: string[],
  ) {}

  send(data: BufferSource): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closedWith = { code, reason };
    this.readyState = WEB_SOCKET_CLOSED;
  }
}

describe('audio-socket', () => {
  it('validates platform WebSocket URLs and rejects external/public/non-ws URLs', () => {
    expect(
      isPlatformSocketUrl(
        'wss://workspaces.qits.example/workspaces/agent/a1/audio',
        'https://qits.example/',
        'qits.example',
      ),
    ).toBe(true);
    expect(
      isPlatformSocketUrl(
        'wss://evil.example/workspaces/agent/a1/audio',
        'https://qits.example/',
        'qits.example',
      ),
    ).toBe(false);
    expect(
      isPlatformSocketUrl(
        'wss://public.qits.example/workspaces/agent/a1/audio',
        'https://qits.example/',
        'qits.example',
      ),
    ).toBe(false);
    expect(
      isPlatformSocketUrl(
        'https://workspaces.qits.example/workspaces/agent/a1/audio',
        'https://qits.example/',
        'qits.example',
      ),
    ).toBe(false);
  });

  it('offers qits.bearer + accessToken and sets binaryType to arraybuffer on open', async () => {
    const opened: FakeRawBinarySocket[] = [];
    const ws = new BearerBinaryWebSocket(
      'wss://workspaces.qits.example/workspaces/agent/a1/audio',
      async () => 'tok-123',
      (url, protocols) => {
        const raw = new FakeRawBinarySocket(url, protocols);
        opened.push(raw);
        return raw;
      },
    );

    expect(ws.readyState).toBe(WEB_SOCKET_CONNECTING);
    expect(() => ws.send(new Uint8Array([1]))).toThrow();
    await Promise.resolve();
    await Promise.resolve();

    expect(opened).toHaveLength(1);
    expect(opened[0].protocols).toEqual([BEARER_PROTOCOL, 'tok-123']);
    expect(opened[0].binaryType).toBe('arraybuffer');

    const received: unknown[] = [];
    let openedEvent = false;
    ws.onopen = () => (openedEvent = true);
    ws.onmessage = (event) => received.push(event.data);

    opened[0].readyState = WEB_SOCKET_OPEN;
    opened[0].onopen?.(new Event('open'));
    expect(openedEvent).toBe(true);

    const payload = new Uint8Array([0x02, 0, 0, 0, 1]);
    ws.send(payload);
    expect(opened[0].sent).toEqual([payload]);

    const incoming = new ArrayBuffer(5);
    opened[0].onmessage?.(new MessageEvent('message', { data: incoming }));
    expect(received).toEqual([incoming]);

    ws.close(1000, 'stopped');
    expect(opened[0].closedWith).toEqual({ code: 1000, reason: 'stopped' });
  });

  it('fails with onerror + 1006 onclose when no bearer token is available', async () => {
    const events: string[] = [];
    const ws = new BearerBinaryWebSocket(
      'wss://workspaces.qits.example/workspaces/agent/a1/audio',
      async () => null,
      () => {
        throw new Error('should not open raw socket');
      },
    );
    ws.onerror = () => events.push('error');
    ws.onclose = (ev) => events.push(`close:${ev.code}`);

    await Promise.resolve();
    await Promise.resolve();
    expect(ws.readyState).toBe(WEB_SOCKET_CLOSED);
    expect(events).toEqual(['error', 'close:1006']);
  });

  it('does not open the underlying socket if closed before token resolution', async () => {
    let resolveToken!: (token: string | null) => void;
    const opened: FakeRawBinarySocket[] = [];
    const ws = new BearerBinaryWebSocket(
      'wss://workspaces.qits.example/workspaces/agent/a1/audio',
      () => new Promise((resolve) => (resolveToken = resolve)),
      (url, protocols) => {
        const raw = new FakeRawBinarySocket(url, protocols);
        opened.push(raw);
        return raw;
      },
    );
    let closed = false;
    ws.onclose = () => (closed = true);
    ws.close();
    resolveToken('tok-late');
    await Promise.resolve();
    await Promise.resolve();

    expect(closed).toBe(true);
    expect(opened).toHaveLength(0);
  });

  it('uses BearerBinaryWebSocket from AUDIO_WEB_SOCKET when bearer sign-in is provided', () => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: QITS_SIGN_IN,
          useValue: { platformDomain: 'qits.example', clientId: 'landing' },
        },
        {
          provide: QitsTokens,
          useValue: { accessToken: async () => null },
        },
      ],
    });
    const factory = TestBed.inject(AUDIO_WEB_SOCKET);
    const socket = factory('wss://evil.example/workspaces/agent/a1/audio');
    expect(socket).toBeInstanceOf(BearerBinaryWebSocket);
    socket.close();
  });
});
