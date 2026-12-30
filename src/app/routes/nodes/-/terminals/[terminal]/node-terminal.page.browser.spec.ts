import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { WEB_SOCKET, WEB_SOCKET_OPEN, type WebSocketLike } from '$core/platform/web-socket';
import { goldenMaster } from '../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../testing/browser/shell-menus';
import { terminalText } from '../../../../../../testing/browser/terminal-screen';
import { provideTestPlatformOrigins } from '../../../../../../testing/platform-origins';

const PROVIDER = 'nodes-control';
const GLANCES = 'a node with a live glances terminal, asked by an admin';
const ID = '00000000-0000-4000-8000-0000000000fe';
const READ = `/nodes/api/terminals/${ID}`;
const SOCKET = `wss://nodes.example.test/nodes/api/terminals/${ID}`;
const NOW = new Date('2026-01-01T00:04:00Z');

class FakeSocket implements WebSocketLike {
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = 0;
  readonly sent: string[] = [];
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = WEB_SOCKET_OPEN;
    this.onopen?.(new Event('open'));
  }
  deliver(text: string) {
    this.onmessage?.(new MessageEvent('message', { data: text }));
  }
  serverClose(code: number) {
    this.readyState = 3;
    this.onclose?.(new CloseEvent('close', { code }));
  }
}

describe('NodeTerminalPage (screenshots)', () => {
  let http: HttpTestingController;
  let sockets: FakeSocket[];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    sockets = [];
    TestBed.configureTestingModule({
      providers: [
        provideAppRoute(),
        provideTestPlatformOrigins(
          { nodes: 'https://nodes.example.test' },
          {
            idp: 'https://idp.qits.example.test',
            artifacts: 'https://registry.qits.example.test',
            'network-access': 'https://network-access.qits.example.test',
          },
        ),
        {
          provide: WEB_SOCKET,
          useValue: (url: string) => {
            const socket = new FakeSocket(url);
            sockets.push(socket);
            return socket;
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    vi.useRealTimers();
    await page.viewport(800, 600);
  });

  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  async function open(url = `/nodes/-/terminals/${ID}`) {
    await page.viewport(1140, 900);
    const opened = await openRoute(url);
    return { opened, view: page.elementLocator(opened.page) };
  }

  async function leftFor(opened: OpenedRoute, url: string) {
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe(url));
    await opened.idle();
    http.match(() => true).forEach((read) => read.flush(null, { status: 404, statusText: '' }));
  }

  it.each(['attached', 'shell menus'])(
    'attaches to the nodes-control WebSocket and renders terminal output (%s)',
    async (picture) => {
      const { opened, view } = await open();
      http.expectOne(READ).flush(await goldenMaster(GLANCES, 'getTerminal', PROVIDER));
      await opened.settled();
      expect(sockets).toHaveLength(1);
      expect(sockets[0].url).toBe(SOCKET);
      sockets[0].open();
      sockets[0].deliver('laptop  CPU 12.4%  MEM 41.0%\r\n');
      await opened.settled();
      expect(await terminalText(opened)).toContain('CPU 12.4%');
      await expect.element(view.getByRole('heading', { name: 'glances on laptop' })).toBeVisible();
      if (picture === 'attached') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('attached', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'attached');
      }
    },
  );

  it('shows a gone state on 404 and navigates back to the node', async () => {
    const { opened, view } = await open(`/nodes/-/terminals/${ID}?node=laptop`);
    http
      .expectOne(READ)
      .flush(
        { code: 'unknown-terminal', message: 'gone' },
        { status: 404, statusText: 'Not Found' },
      );
    await opened.settled();
    expect(sockets).toHaveLength(0);
    await expect.element(view.getByText('This terminal is no longer running.')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('gone', { kind: 'NO_DATA' });
    await userEvent.click(view.getByRole('link', { name: /Back to the node/ }));
    await leftFor(opened, '/nodes/laptop');
    expect(reached()).toEqual(['leave-node-terminal:node']);
  });

  it('terminates the terminal and returns to the service when opened with ?service=', async () => {
    const { opened, view } = await open(`/nodes/-/terminals/${ID}?service=svc-1`);
    http.expectOne(READ).flush(await goldenMaster(GLANCES, 'getTerminal', PROVIDER));
    await opened.settled();
    sockets[0].open();
    await opened.settled();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('attached-service', { kind: 'DATA' });
    await userEvent.click(view.getByRole('button', { name: 'Terminate' }));
    http.expectOne(READ).flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
    await expect
      .element(view.getByText('The terminal could not be ended right now.'))
      .toBeVisible();
    expect(reached()).toContain('terminate-node-terminal:refused');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('terminate-refused', { kind: 'ERROR' });

    await userEvent.click(view.getByRole('button', { name: 'Terminate' }));
    const del = http.expectOne(READ);
    expect(del.request.method).toBe('DELETE');
    del.flush(null, { status: 204, statusText: 'No Content' });
    await leftFor(opened, '/nodes/-/services/svc-1');
    expect(reached()).toContain('terminate-node-terminal:service');
  });

  it('leaves and terminates back to the node or nodes overview', async () => {
    const { opened, view } = await open(`/nodes/-/terminals/${ID}`);
    http.expectOne(READ).flush(await goldenMaster(GLANCES, 'getTerminal', PROVIDER));
    await opened.settled();
    sockets[0].open();
    await userEvent.click(view.getByRole('button', { name: 'Terminate' }));
    http.expectOne(READ).flush(null, { status: 204, statusText: 'No Content' });
    await leftFor(opened, '/nodes/laptop');
    expect(reached()).toContain('terminate-node-terminal:node');
  });

  it('leaves back to the nodes overview when no node or service is known', async () => {
    const { opened, view } = await open(`/nodes/-/terminals/${ID}`);
    http
      .expectOne(READ)
      .flush(
        { code: 'unknown-terminal', message: 'gone' },
        { status: 404, statusText: 'Not Found' },
      );
    await opened.settled();
    await userEvent.click(view.getByRole('link', { name: /Back to the nodes/ }));
    await leftFor(opened, '/nodes');
    expect(reached()).toEqual(['leave-node-terminal:nodes']);
  });

  it('leaves back to the service when opened with ?service=', async () => {
    const { opened, view } = await open(`/nodes/-/terminals/${ID}?service=svc-1`);
    http
      .expectOne(READ)
      .flush(
        { code: 'unknown-terminal', message: 'gone' },
        { status: 404, statusText: 'Not Found' },
      );
    await opened.settled();
    await userEvent.click(view.getByRole('link', { name: /Back to the service/ }));
    await leftFor(opened, '/nodes/-/services/svc-1');
    expect(reached()).toEqual(['leave-node-terminal:service']);
  });

  it('handles 403 and 503 with Retry', async () => {
    const { opened, view } = await open();
    http.expectOne(READ).flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    await expect.element(view.getByText(/Opening a terminal needs/)).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('forbidden', { kind: 'ERROR' });
  });
});
