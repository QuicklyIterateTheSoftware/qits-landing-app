import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_SIGN_IN, QitsTokens } from '@qits/angular';
import { WEB_SOCKET_OPEN, type WebSocketLike } from '$core/platform/web-socket';
import { PlatformOrigins } from '$core/platform/platform-origins';
import { provideTestPlatformOrigins, TestPlatformOrigins } from '../../../testing/platform-origins';
import { agentImagePasteRefusal, isPlatformUrl, platformDomainOf, useAgentTui } from './agent-tui';
import { TerminalSocket } from './terminal-socket';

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
}

@Component({ template: '' })
class Host {
  readonly socket = signal<TerminalSocket | null>(null);
  readonly initialAgentId = signal<string | null>('agent-1');
  readonly tui = useAgentTui({
    socket: () => this.socket(),
    initialAgentId: () => this.initialAgentId(),
  });
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('platformDomainOf & isPlatformUrl', () => {
  it('derives the platform domain from PlatformOrigins and rejects single-label hosts', () => {
    expect(
      platformDomainOf(
        new TestPlatformOrigins({ workspaces: 'https://workspaces.qits.wohlben.eu' }),
        document,
      ),
    ).toBe('qits.wohlben.eu');
    expect(
      platformDomainOf(
        new TestPlatformOrigins({ projects: 'https://projects.qits.example' }),
        document,
      ),
    ).toBe('qits.example');
    expect(
      platformDomainOf(
        new TestPlatformOrigins({ workspaces: 'https://workspaces.test' }),
        document,
      ),
    ).toBeNull();
  });

  it('allows https URLs on the platform domain and subdomains only', () => {
    const domain = 'qits.wohlben.eu';
    expect(isPlatformUrl('https://qits.wohlben.eu/work/detail/qits-6045', domain)).toBe(true);
    expect(isPlatformUrl('https://projects.qits.wohlben.eu/path?x=1', domain)).toBe(true);
    expect(isPlatformUrl('https://registry.qits.wohlben.eu/', domain)).toBe(true);

    // Non-https schemes, credentials, and external or suffix-spoofed hosts are rejected.
    expect(isPlatformUrl('http://qits.wohlben.eu/work/detail/qits-6045', domain)).toBe(false);
    expect(isPlatformUrl('javascript:alert(1)', domain)).toBe(false);
    expect(isPlatformUrl('data:text/html,<script>alert(1)</script>', domain)).toBe(false);
    expect(isPlatformUrl('https://evil.test/work/detail/qits-6045', domain)).toBe(false);
    expect(isPlatformUrl('https://evilqits.wohlben.eu/', domain)).toBe(false);
    expect(isPlatformUrl('https://qits.wohlben.eu.evil.test/', domain)).toBe(false);
    expect(isPlatformUrl('https://user@qits.wohlben.eu/', domain)).toBe(false);
    expect(isPlatformUrl('not a url', domain)).toBe(false);
  });

  it('falls back to an https page origin when platformDomain is null', () => {
    expect(isPlatformUrl('https://qits.test/work/detail/qits-9', null, 'https://qits.test')).toBe(
      true,
    );
    expect(isPlatformUrl('https://evil.test/work/detail/qits-9', null, 'https://qits.test')).toBe(
      false,
    );
    expect(
      isPlatformUrl('https://qits.test/work/detail/qits-9', null, 'http://localhost:4200'),
    ).toBe(false);
  });
});

describe('agentImagePasteRefusal', () => {
  it('formats server refusals and old-daemon 404s cleanly', () => {
    expect(
      agentImagePasteRefusal(
        new HttpErrorResponse({
          status: 413,
          error: { message: 'The image is larger than 20 MB' },
        }),
      ),
    ).toBe('Could not paste image: The image is larger than 20 MB.');
    expect(
      agentImagePasteRefusal(
        new HttpErrorResponse({ status: 404, error: { message: 'No such endpoint' } }),
      ),
    ).toBe('Could not paste image: the agent’s workspace does not accept images yet.');
    expect(agentImagePasteRefusal(new HttpErrorResponse({ status: 503 }))).toBe(
      'Could not paste image (503).',
    );
    expect(agentImagePasteRefusal(new HttpErrorResponse({ status: 0 }))).toBe(
      'Could not paste image: the service is unreachable.',
    );
  });
});

describe('useAgentTui', () => {
  let http: HttpTestingController;
  let sockets: FakeSocket[];
  let renewals: ReturnType<typeof signal<number>>;
  let currentToken: string;

  beforeEach(() => {
    sockets = [];
    renewals = signal(0);
    currentToken = 'jwt-initial';
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTestPlatformOrigins({ workspaces: 'https://workspaces.qits.example' }),
        {
          provide: QITS_SIGN_IN,
          useValue: {
            clientId: 'qits-spa',
            platformDomain: 'qits.example',
            idpOrigin: 'https://idp.qits.example',
          },
        },
        {
          provide: QitsTokens,
          useValue: {
            renewals,
            accessToken: () => Promise.resolve(currentToken),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  function mount() {
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    const makeSocket = (url = 'wss://workspaces.qits.example/workspaces/agent/agent-1/tui') => {
      const terminal = new TerminalSocket(
        url,
        (u) => {
          const fake = new FakeSocket(u);
          sockets.push(fake);
          return fake;
        },
        document,
      );
      terminal.connect();
      return terminal;
    };
    const terminal = makeSocket();
    host.socket.set(terminal);
    fixture.detectChanges();
    return { fixture, host, terminal, makeSocket };
  }

  it('forwards refreshed bearer tokens on QitsTokens.renewals() while open or once opened', async () => {
    const { fixture, terminal } = mount();
    sockets[0].open();
    fixture.detectChanges();
    await settle();
    // No redundant token frame before any renewal occurred.
    expect(sockets[0].sent.filter((f) => JSON.parse(f).type === 'token')).toEqual([]);

    currentToken = 'jwt-refreshed-1';
    renewals.set(1);
    fixture.detectChanges();
    await settle();
    expect(sockets[0].sent).toContain(JSON.stringify({ type: 'token', token: 'jwt-refreshed-1' }));

    terminal.close();
  });

  it('delivers a renewal that happened while connecting as soon as the socket opens', async () => {
    const { fixture, terminal } = mount();
    currentToken = 'jwt-while-connecting';
    renewals.set(1);
    fixture.detectChanges();
    await settle();
    expect(sockets[0].sent).toEqual([]);

    sockets[0].open();
    fixture.detectChanges();
    await settle();
    expect(sockets[0].sent).toContain(
      JSON.stringify({ type: 'token', token: 'jwt-while-connecting' }),
    );

    terminal.close();
  });

  it('validates OSC 5113 open links against PlatformOrigins before calling window.open', () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    const { host, terminal } = mount();

    expect(host.tui.openLink('https://qits.example/work/detail/qits-6045')).toBe(true);
    expect(openSpy).toHaveBeenCalledWith(
      'https://qits.example/work/detail/qits-6045',
      '_blank',
      'noopener,noreferrer',
    );

    openSpy.mockClear();
    expect(host.tui.openLink('https://evil.test/work/detail/qits-6045')).toBe(false);
    expect(host.tui.openLink('javascript:alert(1)')).toBe(false);
    expect(host.tui.openLink('http://qits.example/work/detail/qits-6045')).toBe(false);
    expect(openSpy).not.toHaveBeenCalled();

    terminal.close();
  });

  it('uploads pasted PNG/JPEG to activeAgentId (updated via OSC 5113) and sends bracketed paste', async () => {
    const { fixture, host, terminal, makeSocket } = mount();
    sockets[0].open();
    fixture.detectChanges();

    const png = new File([new Uint8Array([137, 80, 78, 71])], 'shot.png', { type: 'image/png' });
    const first = host.tui.pasteImages([png]);
    await settle();
    const req1 = http.expectOne('https://workspaces.qits.example/workspaces/agent/agent-1/images');
    expect(req1.request.method).toBe('POST');
    expect(req1.request.headers.get('Content-Type')).toBe('image/png');
    req1.flush(
      { path: '/var/tmp/qits-agent-images/agent-1/shot.png' },
      { status: 201, statusText: 'Created' },
    );
    await first;
    expect(sockets[0].sent).toContain(
      JSON.stringify({
        type: 'data',
        data: '\x1b[200~/var/tmp/qits-agent-images/agent-1/shot.png\x1b[201~',
      }),
    );
    expect(host.tui.pasteError()).toBeNull();

    // Switch active agent via OSC 5113;agent;<id> (e.g. F3/F4 switch inside the TUI).
    host.tui.setActiveAgent('agent-2');
    expect(host.tui.activeAgentId()).toBe('agent-2');
    const jpg = new File([new Uint8Array([255, 216, 255])], 'photo.jpg', { type: 'image/jpeg' });
    const second = host.tui.pasteImages([jpg]);
    await settle();
    const req2 = http.expectOne('https://workspaces.qits.example/workspaces/agent/agent-2/images');
    expect(req2.request.headers.get('Content-Type')).toBe('image/jpeg');
    req2.flush(
      { path: '/var/tmp/qits-agent-images/agent-2/photo.jpg' },
      { status: 201, statusText: 'Created' },
    );
    await second;
    expect(sockets[0].sent).toContain(
      JSON.stringify({
        type: 'data',
        data: '\x1b[200~/var/tmp/qits-agent-images/agent-2/photo.jpg\x1b[201~',
      }),
    );

    // A new socket resets activeAgentId back to initialAgentId.
    const next = makeSocket();
    host.socket.set(next);
    fixture.detectChanges();
    expect(host.tui.activeAgentId()).toBe('agent-1');

    terminal.close();
    next.close();
  });

  it('surfaces upload failures cleanly in pasteError and clears them on the next paste', async () => {
    const { fixture, host, terminal } = mount();
    sockets[0].open();
    fixture.detectChanges();

    const png = new File([new Uint8Array([137, 80, 78, 71])], 'big.png', { type: 'image/png' });
    const failed = host.tui.pasteImages([png]);
    await settle();
    http
      .expectOne('https://workspaces.qits.example/workspaces/agent/agent-1/images')
      .flush(
        { message: 'The image is larger than 20 MB' },
        { status: 413, statusText: 'Too Large' },
      );
    await failed;
    expect(host.tui.pasteError()).toBe('Could not paste image: The image is larger than 20 MB.');

    const ok = host.tui.pasteImages([png]);
    await settle();
    http
      .expectOne('https://workspaces.qits.example/workspaces/agent/agent-1/images')
      .flush(
        { path: '/var/tmp/qits-agent-images/agent-1/ok.png' },
        { status: 201, statusText: 'Created' },
      );
    await ok;
    expect(host.tui.pasteError()).toBeNull();
    expect(TestBed.inject(PlatformOrigins).api('workspaces')).toBe(
      'https://workspaces.qits.example',
    );

    terminal.close();
  });

  it('tracks imagePreviewAgentId, defaults to activeAgentId, and resets on socket change (qits-6094)', () => {
    const { fixture, host, terminal, makeSocket } = mount();
    expect(host.tui.imagePreviewAgentId()).toBeNull();

    // Opens for explicit OSC 5113 agent id.
    host.tui.openImagePreview('agent-99');
    expect(host.tui.imagePreviewAgentId()).toBe('agent-99');

    // Closes back to null.
    host.tui.closeImagePreview();
    expect(host.tui.imagePreviewAgentId()).toBeNull();

    // Blank / omitted argument falls back to activeAgentId (including OSC-switched active agent).
    host.tui.setActiveAgent('agent-2');
    host.tui.openImagePreview('   ');
    expect(host.tui.imagePreviewAgentId()).toBe('agent-2');

    host.tui.closeImagePreview();
    host.tui.openImagePreview();
    expect(host.tui.imagePreviewAgentId()).toBe('agent-2');

    // Attaching a new socket or detaching clears imagePreviewAgentId.
    const next = makeSocket();
    host.socket.set(next);
    fixture.detectChanges();
    expect(host.tui.imagePreviewAgentId()).toBeNull();

    host.tui.openImagePreview('agent-1');
    expect(host.tui.imagePreviewAgentId()).toBe('agent-1');
    host.socket.set(null);
    fixture.detectChanges();
    expect(host.tui.imagePreviewAgentId()).toBeNull();

    terminal.close();
    next.close();
  });
});
