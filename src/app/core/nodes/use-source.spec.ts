import { TestBed } from '@angular/core/testing';
import { WEB_SOCKET, type WebSocketLike } from '$core/platform/web-socket';
import { provideUseSource, USE_HANDSHAKES, USE_SOURCE } from './use-source';

describe('provideUseSource (nodes-153)', () => {
  let sockets: (WebSocketLike & { url: string; sent: string[]; readyState: number })[];
  const open = () => TestBed.inject(USE_SOURCE)('https://nodes.example.org/nodes/api/use/live')!;
  beforeEach(() => {
    sockets = [];
    const connect = (url: string) => {
      const sent: string[] = [];
      const socket: (typeof sockets)[number] = {
        ...{ onopen: null, onmessage: null, onclose: null, onerror: null },
        ...{ url, sent, readyState: 0 },
        close: () => socket.onclose?.({ code: 1006 } as CloseEvent),
        send: (message: string) => sent.push(message),
      };
      sockets.push(socket);
      return socket;
    };
    TestBed.configureTestingModule({
      providers: [provideUseSource(), { provide: WEB_SOCKET, useValue: connect }],
    });
  });
  const opens = (at: number) => {
    sockets[at].readyState = 1;
    sockets[at].onopen?.(new Event('open'));
  };

  it('asks on the open connection, and again for each new list', () => {
    const source = open();
    expect(sockets[0].url).toBe('wss://nodes.example.org/nodes/api/use/live');
    source.ask([{ kind: 'deployment', id: 'old' }], 1);
    source.ask([{ kind: 'deployment', id: 'shop' }], 2);
    expect(sockets[0].sent).toEqual([]);
    opens(0);
    source.ask([], 3);
    expect(sockets[0].sent.map((sent) => JSON.parse(sent))).toEqual([
      { list: 2, subscribe: [{ kind: 'deployment', id: 'shop' }] },
      { list: 3, subscribe: [] },
    ]);
  });

  it('tells a service without the stream from one that ended the connection', () => {
    const refusals = (code: number, handshake: boolean) => {
      const at = sockets.length;
      const source = open();
      if (handshake) opens(at);
      sockets[at].onclose?.({ code } as CloseEvent);
      return source.refused;
    };
    expect(refusals(1006, false)).toBeUndefined();
    expect(refusals(1012, true)).toBeUndefined();
    const failed = Array.from({ length: USE_HANDSHAKES }, () => refusals(1006, false));
    expect(failed).toEqual([undefined, undefined, 404]);
    expect(refusals(1006, false)).toBe(404); // a later try is one handshake, not three
    expect(refusals(1008, true)).toBe(400);
  });

  it('counts no handshake that the page itself broke off', () => {
    const left = Array.from({ length: USE_HANDSHAKES }, () => {
      const source = open();
      source.close();
      return source.refused;
    });
    expect(left).toEqual([undefined, undefined, undefined]);
  });
});
