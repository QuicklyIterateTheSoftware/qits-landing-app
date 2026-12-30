import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { client as nodesClient } from '../../../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../../../api/nodes/client/client.gen';
import { WEB_SOCKET, WEB_SOCKET_OPEN, type WebSocketLike } from '$core/platform/web-socket';
import { TERMINAL_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { nodesGoldenMaster } from '../../../../../../testing/golden-masters';
import { provideTestPlatformOrigins } from '../../../../../../testing/platform-origins';
import { NodeTerminalPage } from './node-terminal.page';

const GLANCES = 'a node with a live glances terminal, asked by an admin';
const EXEC = 'a node ready for a terminal, asked by an admin';
const ID = '00000000-0000-4000-8000-0000000000fe';
const API = `/nodes/api/terminals/${ID}`;
const settle = () => new Promise((resolve) => setTimeout(resolve));

class FakeSocket implements WebSocketLike {
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = 0;
  closed = false;
  constructor(readonly url: string) {}
  send(_data: string) {}
  close() {
    this.closed = true;
    this.readyState = 3;
  }
  open() {
    this.readyState = WEB_SOCKET_OPEN;
    this.onopen?.(new Event('open'));
  }
}

describe('NodeTerminalPage', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NodeTerminalPage>;
  let sockets: FakeSocket[];

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };

  async function mount(query: Record<string, string> = {}) {
    sockets = [];
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        provideRouter([
          { path: 'nodes', children: [] },
          { path: 'nodes/:node', children: [] },
          { path: 'nodes/-/services/:service', children: [] },
        ]),
        provideTestPlatformOrigins({ nodes: 'https://nodes.example.test' }),
        {
          provide: WEB_SOCKET,
          useValue: (url: string) => {
            const socket = new FakeSocket(url);
            sockets.push(socket);
            return socket;
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of(convertToParamMap({ terminal: ID })),
            snapshot: {
              paramMap: convertToParamMap({ terminal: ID }),
              queryParamMap: convertToParamMap(query),
            },
            queryParamMap: of(convertToParamMap(query)),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NodeTerminalPage);
    fixture.detectChanges();
    await redraw();
  }

  it('attaches to nodes-control WebSocket for GLANCES and links back to the node', async () => {
    await mount();
    http.expectOne(API).flush(nodesGoldenMaster(GLANCES, 'getTerminal'));
    await redraw();

    expect(element().querySelector('h1')?.textContent?.trim()).toBe('glances on laptop');
    expect(element().querySelector('[data-node]')?.textContent?.trim()).toBe('laptop');
    expect(element().querySelector('[data-back]')?.getAttribute('href')).toBe('/nodes/laptop');
    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).toBe(`wss://nodes.example.test/nodes/api/terminals/${ID}`);

    // Leaving only detaches (closes socket, sends no DELETE).
    fixture.destroy();
    expect(sockets[0].closed).toBe(true);
  });

  it('shows EXEC header and links back to the service when ?service= is present', async () => {
    await mount({ service: 'svc-1' });
    const exec = nodesGoldenMaster<Record<string, unknown>>(EXEC, 'openTerminal');
    http.expectOne(API).flush({ ...exec, id: ID });
    await redraw();

    expect(element().querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'sh in qits-workspaces',
    );
    expect(element().querySelector('[data-container-id]')?.textContent?.trim()).toBe(
      '00000000-000',
    );
    expect(element().querySelector('[data-back]')?.getAttribute('href')).toBe(
      '/nodes/-/services/svc-1',
    );
  });

  it('handles 404 (gone) without opening a socket', async () => {
    await mount({ node: 'laptop' });
    http
      .expectOne(API)
      .flush(
        { code: 'unknown-terminal', message: 'gone' },
        { status: 404, statusText: 'Not Found' },
      );
    await redraw();

    expect(element().querySelector('[data-gone]')).not.toBeNull();
    expect(element().querySelector('[data-back]')?.getAttribute('href')).toBe('/nodes/laptop');
    expect(sockets).toHaveLength(0);
  });

  it('handles 403 (forbidden) without opening a socket', async () => {
    await mount();
    http.expectOne(API).flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();

    expect(element().querySelector('[data-forbidden]')?.textContent?.trim()).toBe(
      TERMINAL_FORBIDDEN,
    );
    expect(sockets).toHaveLength(0);
  });

  it('handles 503 with Retry and terminates cleanly on Terminate', async () => {
    await mount();
    http.expectOne(API).flush(null, { status: 503, statusText: 'Service Unavailable' });
    await redraw();
    expect(sockets).toHaveLength(0);

    const retry = [...element().querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Retry',
    );
    retry?.click();
    await redraw();
    http.expectOne(API).flush(nodesGoldenMaster(GLANCES, 'getTerminal'));
    await redraw();
    expect(sockets).toHaveLength(1);

    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const terminate = [...element().querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Terminate',
    );
    terminate?.click();
    await redraw();
    const del = http.expectOne(API);
    expect(del.request.method).toBe('DELETE');
    del.flush(null, { status: 204, statusText: 'No Content' });
    await redraw();
    expect(go).toHaveBeenCalled();
  });
});
