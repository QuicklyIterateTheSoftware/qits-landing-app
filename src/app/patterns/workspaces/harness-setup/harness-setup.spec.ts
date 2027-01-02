import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as workspaceDaemonClient } from '../../../api/workspace-daemon/client.gen';
import { provideHeyApiClient } from '../../../api/workspace-daemon/client/client.gen';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { WEB_SOCKET, WEB_SOCKET_OPEN, type WebSocketLike } from '$core/platform/web-socket';
import { WORKSPACE_REFRESH_DEBOUNCE_MS } from '$core/workspaces/workspace-events';
import {
  workspaceDaemonGoldenMaster,
  workspaceDaemonGoldenMasters,
} from '../../../../testing/golden-masters';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { HarnessSetup } from './harness-setup';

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
  serverClose(code: number) {
    this.readyState = 3;
    this.onclose?.(new CloseEvent('close', { code }));
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

const SIGNED_IN = 'a workspace daemon with a signed-in harness';
const SIGNED_OUT = 'a workspace daemon with a harness nobody signed in';
const PLUGINS = 'a workspace daemon with plugins installed';
const ORIGIN = 'https://workspaces.qits.example';
const ROW = Number(
  workspaceDaemonGoldenMasters.operation(SIGNED_OUT, 'availableAgents').params['workspaceRowId'],
);
const BASE = `${ORIGIN}/workspaces/container/${ROW}`;

@Component({
  imports: [HarnessSetup],
  template: `<app-harness-setup [workspaceRowId]="row" harness="CLAUDE" [adhoc]="adhoc()" />`,
})
class Host {
  readonly row = ROW;
  readonly adhoc = signal(false);
}

/** `HarnessSetup` on qits-workspace-daemon's recorded states: the slot's harness install. */
describe('HarnessSetup', () => {
  let http: HttpTestingController;
  let sockets: FakeSocket[];
  let events: Subject<QitsDomainEvent>;
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    sockets = [];
    events = new Subject<QitsDomainEvent>();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspaceDaemonClient),
        provideTestPlatformOrigins({ workspaces: ORIGIN }),
        {
          provide: QITS_DOMAIN_EVENTS,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name))),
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
  });

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const text = () => element().textContent ?? '';
  const button = (label: string) =>
    Array.from(element().querySelectorAll('button')).find((b) => b.textContent?.includes(label))!;

  async function shown() {
    await settle();
    fixture.detectChanges();
  }

  async function open(report = SIGNED_IN, adhoc = false) {
    fixture = TestBed.createComponent(Host);
    fixture.componentInstance.adhoc.set(adhoc);
    fixture.detectChanges();
    await settle();
    http
      .expectOne(`${BASE}/agents/available`)
      .flush(workspaceDaemonGoldenMaster(report, 'availableAgents'));
    await shown();
    await settle();
    http
      .expectOne(`${BASE}/agent-plugins`)
      .flush(workspaceDaemonGoldenMaster(PLUGINS, 'listPlugins'));
    await shown();
  }

  it('shows no sign-in notice while the harness is signed in, and lists the plugins', async () => {
    await open();
    expect(text()).not.toContain('Nobody has signed');
    expect(text()).toContain('Plugins');
    expect(text()).toContain('Go language server');
    expect(text()).toContain('installed, switched off');
    expect(sockets).toEqual([]);
  });

  it('links platform workspaces to Agent configuration when signed out', async () => {
    await open(SIGNED_OUT, false);
    expect(text()).toContain('Nobody has signed Claude Code in');
    expect(element().querySelector('app-sign-in-notice a')?.getAttribute('href')).toBe(
      '/agent-configuration',
    );
    expect(button('Open the sign-in terminal')).toBeUndefined();
  });

  it('says nobody signed the harness in for ad-hoc workspaces, and attaches to the sign-in terminal it opens', async () => {
    await open(SIGNED_OUT, true);
    expect(text()).toContain('Nobody has signed Claude Code in');
    button('Open the sign-in terminal').click();
    await settle();
    const request = http.expectOne(`${BASE}/agents/sign-in`);
    expect(request.request.body).toEqual({ agentType: 'CLAUDE' });
    const terminal = workspaceDaemonGoldenMaster(SIGNED_OUT, 'openSignInTerminal');
    request.flush(terminal);
    await settle();
    fixture.detectChanges();
    expect(text()).toContain('The sign-in terminal.');
    expect(text()).not.toContain('Nobody has signed');
    // A command of the slot's own: reached by the slot and the command.
    expect(sockets.map((s) => s.url)).toEqual([
      `wss://workspaces.qits.example/workspaces/container/${ROW}/terminal/commands/${terminal.command.id}`,
    ]);
    // The sign-in ends: the terminal goes and the report is read again.
    sockets[0].open();
    sockets[0].serverClose(1000);
    fixture.detectChanges();
    await settle();
    http
      .expectOne(`${BASE}/agents/available`)
      .flush(workspaceDaemonGoldenMaster(SIGNED_IN, 'availableAgents'));
    await settle();
    fixture.detectChanges();
    expect(text()).not.toContain('The sign-in terminal.');
    expect(element().querySelector('qits-terminal-screen')).toBeNull();
    expect(sockets).toHaveLength(1);
  });

  it('says why the sign-in terminal did not open for ad-hoc workspaces', async () => {
    await open(SIGNED_OUT, true);
    button('Open the sign-in terminal').click();
    await settle();
    // No refused sign-in is recorded; an error answer is only a status and its message.
    http
      .expectOne(`${BASE}/agents/sign-in`)
      .flush({ message: 'Coding agents are not wired yet.' }, { status: 503, statusText: 'No' });
    await settle();
    fixture.detectChanges();
    expect(text()).toContain('The sign-in terminal did not open — 503 Coding agents are not wired');
  });

  it('installs a plugin and shows the refreshed list', async () => {
    await open();
    const install = Array.from(element().querySelectorAll('li')).find((li) =>
      li.textContent?.includes('Go language server'),
    )!;
    install.querySelector('button')!.click();
    await settle();
    http
      .expectOne(`${BASE}/agent-plugins/gopls-lsp/install`)
      .flush(workspaceDaemonGoldenMaster(PLUGINS, 'installPlugin'));
    await settle();
    fixture.detectChanges();
    const row = Array.from(element().querySelectorAll('li')).find((li) =>
      li.textContent?.includes('pyright-lsp'),
    )!;
    expect(row.textContent).toContain('installed');
    expect(row.querySelector('button')).toBeNull();
  });

  /** Sends `name` about `workspaceId` (the slot's, by default), and lets its burst settle. */
  async function burst(name: string, workspaceId = String(ROW)) {
    vi.useFakeTimers();
    events.next({ name, payload: JSON.stringify({ workspaceId }) });
    vi.advanceTimersByTime(WORKSPACE_REFRESH_DEBOUNCE_MS);
    vi.useRealTimers();
    // A reload starts its read on the resource's effect.
    fixture.detectChanges();
    await settle();
  }

  describe('the plugins of the workspace’s default harness', () => {
    /** Renders with the report still unanswered; `harness` stays CLAUDE. */
    async function openPending() {
      fixture = TestBed.createComponent(Host);
      fixture.detectChanges();
      await shown();
      await settle();
      http.expectNone(`${BASE}/agent-plugins`);
      return http.expectOne(`${BASE}/agents/available`);
    }

    /** The recorded report names CLAUDE only, so another default overrides that field. */
    const reportFor = (defaultAgent: string) => ({
      ...workspaceDaemonGoldenMaster(SIGNED_IN, 'availableAgents'),
      defaultAgent,
    });

    /** Answers the plugins read that the settled report started. */
    async function answerPlugins() {
      await shown();
      await settle();
      http
        .expectOne(`${BASE}/agent-plugins`)
        .flush(workspaceDaemonGoldenMaster(PLUGINS, 'listPlugins'));
      await shown();
    }

    const busy = () =>
      element().querySelector('app-plugins-section ui-spinner')?.getAttribute('aria-busy');

    it('follows the report, not the harness input', async () => {
      const report = await openPending();
      expect(busy()).toBe('true');
      report.flush(reportFor('AGY'));
      await answerPlugins();
      expect(text()).toContain('Chrome DevTools');
      expect(text()).not.toContain('Go language server');
    });

    it('lists what is installed and offers nothing when the report failed', async () => {
      (await openPending()).flush({ message: 'No.' }, { status: 503, statusText: 'No' });
      await answerPlugins();
      expect(text()).toContain('installed, switched off');
      expect(button('Install')).toBeUndefined();
    });

    it('keeps the list while a failed report is read again, and reads it once', async () => {
      (await openPending()).flush({ message: 'No.' }, { status: 503, statusText: 'No' });
      await answerPlugins();
      await burst('AgentStartRefused');
      fixture.detectChanges();
      expect(text()).toContain('installed, switched off');
      expect(busy()).toBe('false');
      http
        .expectOne(`${BASE}/agents/available`)
        .flush(workspaceDaemonGoldenMaster(SIGNED_IN, 'availableAgents'));
      await shown();
      await settle();
      http.expectNone(`${BASE}/agent-plugins`);
      expect(text()).toContain('Go language server');
    });
  });

  describe('after lifecycle events (qits-1270)', () => {
    it('reads nothing again after another slot’s container started', async () => {
      await open();
      await burst('WorkspaceStarted', String(ROW + 1000));
      http.expectNone(`${BASE}/agents/available`);
      http.expectNone(`${BASE}/agent-plugins`);
    });

    it('reads nothing again after a harness exit', async () => {
      await open();
      await burst('AgentHarnessExited');
      http.expectNone(`${BASE}/agents/available`);
      http.expectNone(`${BASE}/agent-plugins`);
    });

    it('reads the sign-in report and the plugins again after the container started', async () => {
      await open();
      await burst('WorkspaceStarted');
      http
        .expectOne(`${BASE}/agents/available`)
        .flush(workspaceDaemonGoldenMaster(SIGNED_IN, 'availableAgents'));
      http
        .expectOne(`${BASE}/agent-plugins`)
        .flush(workspaceDaemonGoldenMaster(PLUGINS, 'listPlugins'));
      await shown();
      await settle();
      http.expectNone(`${BASE}/agent-plugins`);
    });

    it('reads the sign-in report again after a refused start', async () => {
      await open();
      await burst('AgentStartRefused');
      http
        .expectOne(`${BASE}/agents/available`)
        .flush(workspaceDaemonGoldenMaster(SIGNED_OUT, 'availableAgents'));
      await shown();
      await settle();
      http.expectNone(`${BASE}/agent-plugins`);
      expect(text()).toContain('Go language server');
    });
  });
});
