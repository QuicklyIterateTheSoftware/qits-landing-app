import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { WEB_SOCKET, WEB_SOCKET_OPEN, type WebSocketLike } from '$core/platform/web-socket';
import { filter, Subject } from 'rxjs';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { SelectedProject } from '$core/projects/selected-project';
import { ActiveAgents } from '$core/workspaces/active-agents';
import {
  AGENT_AUDIO_ENGINE_FACTORY,
  type AgentAudioEngine,
} from '$core/workspaces/agent-audio-engine';
import { AUDIO_WEB_SOCKET, type AudioWebSocketLike } from '$core/workspaces/audio-socket';
import { OPEN_AGENT, type OpenAgentRead } from '$core/workspaces/open-agent';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { WORKSPACE_REFRESH_DEBOUNCE_MS } from '$core/workspaces/workspace-events';
import { TERMINAL_BACKOFF_MS } from '$core/workspaces/terminal-socket';
import { workspacesGoldenMaster } from '../../../../../testing/golden-masters';
import { adhocAgent, stopped, waiting } from '../../../../../testing/adhoc';
import { pngFile } from '../../../../../testing/image-paste';
import { provideTestPlatformOrigins } from '../../../../../testing/platform-origins';
import { AgentTerminalPage } from './agent-terminal.page';

/** A socket the spec drives by hand. */
class FakeSocket implements WebSocketLike {
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = 0;
  closed = false;
  readonly sent: string[] = [];
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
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

const settle = () => new Promise((resolve) => setTimeout(resolve));

const ORIGIN = 'https://workspaces.qits.example';
// qits-workspaces' agent of the bug ticket, RUNNING in slot 1.
const AGENT = workspacesGoldenMaster('an agent whose workspace is starting', 'listAgents')
  .agents[0];
const agentId: string = AGENT.agentId;
const SOCKET = `wss://workspaces.qits.example/workspaces/agent/${agentId}/tui`;

describe('AgentTerminalPage', () => {
  let http: HttpTestingController;
  let sockets: FakeSocket[];
  let harness: RouterTestingHarness;
  let events: Subject<DomainEvent>;
  let agent: typeof AGENT;

  beforeEach(async () => {
    sockets = [];
    events = new Subject<DomainEvent>();
    agent = AGENT;
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideRouter([
          {
            path: 'agent/:agentId',
            children: [{ path: 'terminal', component: AgentTerminalPage }],
          },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTestPlatformOrigins({ workspaces: ORIGIN }),
        { provide: SelectedProject, useValue: { slug: () => 'contract-00000001' } },
        // The agent, as the agent layout read it (and reads again on its own events).
        {
          provide: OPEN_AGENT,
          useFactory: (): OpenAgentRead => ({
            agentId: signal(agentId),
            agent: signal(agent),
            reload: () => undefined,
          }),
        },
        {
          provide: DomainEvents,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name ?? ''))),
          },
        },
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
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    // The tab asks nothing over HTTP: the agent is the layout's, the terminal a socket.
    http.verify();
    vi.useRealTimers();
  });

  const text = () => (harness.routeNativeElement as HTMLElement).textContent ?? '';

  async function open() {
    await harness.navigateByUrl(`/agent/${agentId}/terminal`);
    await settle();
    harness.detectChanges();
  }

  it('attaches to the running agent’s terminal through qits-workspaces’ agent proxy', async () => {
    await open();
    expect(sockets.map((s) => s.url)).toEqual([SOCKET]);
    expect(text()).toContain('Attaching…');
    sockets[0].open();
    harness.detectChanges();
    expect(text()).toContain('Attached.');
    expect(sockets[0].sent).toEqual([JSON.stringify({ type: 'resize', cols: 100, rows: 30 })]);
  });

  it('shows the output, and sends what is typed', async () => {
    await open();
    sockets[0].open();
    sockets[0].deliver('$ ls\r\nREADME.md');
    harness.detectChanges();
    // jsdom has no matchMedia, so the screen shows the frames as text.
    expect(text()).toContain('README.md');
    const page = harness.routeDebugElement!.componentInstance as AgentTerminalPage;
    (page as unknown as { socket: () => { send(d: string): void } }).socket().send('ls\r');
    expect(sockets[0].sent).toContain(JSON.stringify({ type: 'data', data: 'ls\r' }));
  });

  it('shows a closed socket as closed, attaches again, then offers to try again', async () => {
    await open();
    vi.useFakeTimers();
    sockets[0].open();
    sockets[0].serverClose(1006);
    harness.detectChanges();
    expect(text()).toContain('Closed. Attaching again…');
    for (const wait of TERMINAL_BACKOFF_MS) {
      vi.advanceTimersByTime(wait);
      sockets[sockets.length - 1].serverClose(1006);
    }
    harness.detectChanges();
    expect(sockets).toHaveLength(TERMINAL_BACKOFF_MS.length + 1);
    expect(text()).toContain('Closed: could not attach.');
    const button = Array.from(
      (harness.routeNativeElement as HTMLElement).querySelectorAll('button'),
    ).find((b) => b.textContent?.includes('Try to attach again'))!;
    button.click();
    harness.detectChanges();
    expect(sockets).toHaveLength(TERMINAL_BACKOFF_MS.length + 2);
    expect(text()).toContain('Attaching…');
  });

  it('says the harness ended on a clean close, and does not attach again', async () => {
    await open();
    vi.useFakeTimers();
    sockets[0].open();
    sockets[0].serverClose(1000);
    vi.advanceTimersByTime(30_000);
    harness.detectChanges();
    expect(text()).toContain('Closed: the harness has ended.');
    expect(sockets).toHaveLength(1);
  });

  it('opens no terminal for a stopped agent, and says how it comes back', async () => {
    // The recorded agent, as a stop leaves it.
    agent = { ...AGENT, runState: 'STOPPED' };
    await open();
    expect(sockets).toEqual([]);
    expect(text()).toContain('The agent was stopped');
  });

  it('opens no terminal for a placed agent that is not running', async () => {
    agent = { ...AGENT, runState: 'QUEUED' };
    await open();
    expect(sockets).toEqual([]);
    expect(text()).toContain('The agent’s harness is not running.');
  });

  it('opens no terminal for an agent with no workspace', async () => {
    agent = { ...AGENT, workspaceRowId: null, runState: 'QUEUED' };
    await open();
    expect(sockets).toEqual([]);
    expect(text()).toContain('This agent has no workspace yet');
  });

  it('links the workspace’s page for the harness sign-in and the plugins', async () => {
    await open();
    const link = Array.from((harness.routeNativeElement as HTMLElement).querySelectorAll('a')).find(
      (a) => a.textContent?.includes('the workspace’s page'),
    );
    expect(link?.getAttribute('href')).toBe('/workspaces/1');
    expect(text()).not.toContain('Nobody has signed');
    expect(text()).not.toContain('Plugins');
  });

  it('detaches when the tab is left', async () => {
    await open();
    await harness.navigateByUrl(`/agent/${agentId}`);
    expect(sockets[0].closed).toBe(true);
  });

  describe('after lifecycle events (qits-1270)', () => {
    /** Sends `name` about `ids`, and lets its burst settle. */
    function burst(name: string, ids: object) {
      vi.useFakeTimers();
      events.next({ id: name, name, payload: JSON.stringify(ids) } as DomainEvent);
      vi.advanceTimersByTime(WORKSPACE_REFRESH_DEBOUNCE_MS);
      vi.useRealTimers();
      harness.detectChanges();
    }

    it('keeps the socket after its harness exited (the layout reads the agent again)', async () => {
      await open();
      burst('AgentHarnessExited', { agentId });
      expect(sockets).toHaveLength(1);
      expect(sockets[0].closed).toBe(false);
    });

    it('attaches anew after the harness started again, named by the agent or its slot', async () => {
      await open();
      burst('AgentStarted', { agentId });
      expect(sockets[0].closed).toBe(true);
      expect(sockets.map((s) => s.url)).toEqual([SOCKET, SOCKET]);
      burst('AgentStarted', { workspaceId: '1' });
      expect(sockets.map((s) => s.url)).toEqual([SOCKET, SOCKET, SOCKET]);
    });

    it('ignores a harness start of another agent', async () => {
      await open();
      burst('AgentStarted', { agentId: 'someone-else', workspaceId: '9' });
      expect(sockets).toHaveLength(1);
    });
  });

  it.each([
    ['waiting', waiting],
    ['stopped', stopped],
  ])(
    'does not attach to a %s ad-hoc agent, and names the command (qits-4758)',
    async (_, extra) => {
      agent = { ...AGENT, ...adhocAgent(extra), agentId };
      await open();
      expect(sockets).toEqual([]);
      expect(text()).toContain('qits agents adhoc restore fox');
    },
  );

  it('uploads clipboard image pastes to the agent and surfaces failures in the status line (qits-6045)', async () => {
    await open();
    sockets[0].open();
    harness.detectChanges();
    const group = (harness.routeNativeElement as HTMLElement).querySelector(
      'ui-terminal-screen [role="group"]',
    )!;
    const paste = new Event('paste', { cancelable: true, bubbles: true }) as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', { value: { files: [pngFile()], items: [] } });
    group.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    await settle();

    const upload = http.expectOne(`${ORIGIN}/workspaces/agent/${agentId}/images`);
    expect(upload.request.method).toBe('POST');
    upload.flush(
      { path: '/var/tmp/qits-agent-images/a/pasted.png' },
      { status: 201, statusText: 'Created' },
    );
    await settle();
    expect(sockets[0].sent).toContain(
      JSON.stringify({
        type: 'data',
        data: '\x1b[200~/var/tmp/qits-agent-images/a/pasted.png\x1b[201~',
      }),
    );

    const bad = new Event('paste', { cancelable: true, bubbles: true }) as ClipboardEvent;
    Object.defineProperty(bad, 'clipboardData', { value: { files: [pngFile()], items: [] } });
    group.dispatchEvent(bad);
    await settle();
    http
      .expectOne(`${ORIGIN}/workspaces/agent/${agentId}/images`)
      .flush(
        { message: 'The image is larger than 20 MB' },
        { status: 413, statusText: 'Too Large' },
      );
    await settle();
    harness.detectChanges();
    expect(text()).toContain('Could not paste image: The image is larger than 20 MB.');
  });

  it('enables Voice Live on CLAUDE and AGY agents, hides it on unknown harnesses, and handles OSC 5113 switches (qits-6046, qits-6089)', async () => {
    // Recorded golden master agent is CLAUDE -> button renders and is enabled once attached.
    await open();
    sockets[0].open();
    harness.detectChanges();
    expect(
      (harness.routeNativeElement as HTMLElement).querySelector('button.voice-live'),
    ).not.toBeNull();

    // Reconfigure with an AGY agent + fake audio socket/engine.
    const audioSockets: { url: string; closed: boolean; open: () => void }[] = [];
    const disposed: boolean[] = [];
    TestBed.resetTestingModule();
    sockets = [];
    agent = { ...AGENT, harness: 'AGY' };
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideRouter([
          {
            path: 'agent/:agentId',
            children: [{ path: 'terminal', component: AgentTerminalPage }],
          },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTestPlatformOrigins({ workspaces: ORIGIN }),
        { provide: SelectedProject, useValue: { slug: () => 'contract-00000001' } },
        {
          provide: OPEN_AGENT,
          useFactory: (): OpenAgentRead => ({
            agentId: signal(agentId),
            agent: signal(agent),
            reload: () => undefined,
          }),
        },
        {
          provide: DomainEvents,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name ?? ''))),
          },
        },
        {
          provide: WEB_SOCKET,
          useValue: (url: string) => {
            const socket = new FakeSocket(url);
            sockets.push(socket);
            return socket;
          },
        },
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
        {
          provide: ActiveAgents,
          useValue: {
            agents: signal([
              { agentId: 'other-claude', harness: 'CLAUDE' },
              { agentId: 'other-agy', harness: 'AGY' },
              { agentId: 'other-unknown', harness: 'UNKNOWN' },
            ]),
            resource: { isLoading: () => false },
          },
        },
        {
          provide: AUDIO_WEB_SOCKET,
          useValue: (url: string): AudioWebSocketLike => {
            let state = 0;
            const sock: AudioWebSocketLike & { closed: boolean; open: () => void } = {
              url,
              binaryType: 'arraybuffer',
              onopen: null,
              onmessage: null,
              onclose: null,
              onerror: null,
              get readyState() {
                return state;
              },
              closed: false,
              send: () => undefined,
              close() {
                this.closed = true;
                state = 3;
              },
              open() {
                state = WEB_SOCKET_OPEN;
                this.onopen?.(new Event('open'));
              },
            };
            audioSockets.push(sock);
            return sock;
          },
        },
        {
          provide: AGENT_AUDIO_ENGINE_FACTORY,
          useValue: (): AgentAudioEngine => ({
            unlock: () => undefined,
            startCapture: async () => undefined,
            playPcm: () => undefined,
            clearPlayback: () => undefined,
            dispose: () => {
              disposed.push(true);
            },
          }),
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await open();

    const voiceBtn = () =>
      (harness.routeNativeElement as HTMLElement).querySelector<HTMLButtonElement>(
        'button.voice-live',
      );
    expect(voiceBtn()).not.toBeNull();
    expect(voiceBtn()!.disabled).toBe(true);

    sockets[0].open();
    harness.detectChanges();
    expect(voiceBtn()!.disabled).toBe(false);

    voiceBtn()!.click();
    await settle();
    harness.detectChanges();
    expect(audioSockets.map((s) => s.url)).toEqual([
      `wss://workspaces.qits.example/workspaces/agent/${agentId}/audio`,
    ]);
    audioSockets[0].open();
    harness.detectChanges();
    expect(sockets[0].sent).toContain(JSON.stringify({ type: 'data', data: '/voice live\r' }));

    // OSC 5113;agent;<other> switch to a CLAUDE agent tears down the AGY session and keeps Voice Live available for CLAUDE.
    const pageInstance = harness.routeDebugElement!.componentInstance as unknown as {
      tui: { setActiveAgent(id: string): void };
    };
    pageInstance.tui.setActiveAgent('other-claude');
    harness.detectChanges();
    expect(audioSockets[0].closed).toBe(true);
    expect(disposed).toEqual([true]);
    expect(voiceBtn()).not.toBeNull();

    // Starting Voice Live on the CLAUDE agent sends /voice call\r.
    voiceBtn()!.click();
    await settle();
    harness.detectChanges();
    expect(audioSockets.at(-1)!.url).toBe(
      'wss://workspaces.qits.example/workspaces/agent/other-claude/audio',
    );
    audioSockets.at(-1)!.open();
    harness.detectChanges();
    expect(sockets[0].sent).toContain(JSON.stringify({ type: 'data', data: '/voice call\r' }));

    // Switching to an unknown-harness agent tears down Voice Live and hides the button.
    pageInstance.tui.setActiveAgent('other-unknown');
    harness.detectChanges();
    expect(audioSockets.at(-1)!.closed).toBe(true);
    expect(disposed).toEqual([true, true]);
    expect(voiceBtn()).toBeNull();

    // Switching to another AGY agent brings the button back targeting the new agentId.
    pageInstance.tui.setActiveAgent('other-agy');
    harness.detectChanges();
    expect(voiceBtn()).not.toBeNull();
    voiceBtn()!.click();
    await settle();
    harness.detectChanges();
    expect(audioSockets.at(-1)!.url).toBe(
      'wss://workspaces.qits.example/workspaces/agent/other-agy/audio',
    );
    audioSockets.at(-1)!.open();
    harness.detectChanges();

    // Navigating away tears down the active voice session.
    await harness.navigateByUrl(`/agent/${agentId}`);
    expect(audioSockets.at(-1)!.closed).toBe(true);
    expect(disposed).toEqual([true, true, true]);
  });

  it('mounts the image preview dialog on OSC 5113 openImages and unmounts it on close (qits-6094)', async () => {
    await open();
    sockets[0].open();
    harness.detectChanges();

    const root = harness.routeNativeElement as HTMLElement;
    expect(root.querySelector('app-agent-image-dialog')).toBeNull();

    const pageInstance = harness.routeDebugElement!.componentInstance as unknown as {
      tui: { openImagePreview(id: string): void };
    };
    pageInstance.tui.openImagePreview(agentId);
    harness.detectChanges();
    await settle();
    harness.detectChanges();

    expect(root.querySelector('app-agent-image-dialog')).not.toBeNull();
    http.expectOne(`${ORIGIN}/workspaces/agent/${agentId}/images`).flush({ images: [] });
    await settle();
    harness.detectChanges();

    root.querySelector<HTMLButtonElement>('app-agent-image-dialog button.close-images')!.click();
    harness.detectChanges();
    expect(root.querySelector('app-agent-image-dialog')).toBeNull();
  });
});
