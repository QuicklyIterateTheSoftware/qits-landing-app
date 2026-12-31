import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { WEB_SOCKET, WEB_SOCKET_OPEN, type WebSocketLike } from '$core/platform/web-socket';
import type { RefinementRoom } from '$core/refinement/refinement.consumes';
import { ActiveAgents } from '$core/workspaces/active-agents';
import {
  AGENT_AUDIO_ENGINE_FACTORY,
  type AgentAudioEngine,
} from '$core/workspaces/agent-audio-engine';
import { AUDIO_WEB_SOCKET, type AudioWebSocketLike } from '$core/workspaces/audio-socket';
import { goldenMaster } from '../../../../testing/golden-masters';
import { pngFile } from '../../../../testing/image-paste';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { RoomSession } from './room-session';

/**
 * The room's Session tab over qits-projects' recording "a ticket with a design": its room STARTING,
 * and STOPPED as its stop answered it. A running session on a command is
 * derived from the recorded room (RUNNING, command `desk-command-1`, agent `agent-1`). The
 * terminal's socket is a fake (`WEB_SOCKET`).
 */
const STATE = 'a ticket with a design';
const ROOM = '/projects/api/refinements/1';

const recorded = (operationId: string) =>
  goldenMaster<{ refinement: RefinementRoom }>(STATE, operationId).refinement;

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
}

@Component({
  imports: [RoomSession],
  template: `<app-room-session
    [room]="room()"
    (changed)="changed = changed + 1"
    (discarded)="discarded = discarded + 1"
  />`,
})
class Host {
  readonly room = signal<RefinementRoom>(recorded('getRefinement'));
  changed = 0;
  discarded = 0;
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('RoomSession', () => {
  let http: HttpTestingController;
  let sockets: FakeSocket[];
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    sockets = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideTestPlatformOrigins({
          projects: 'https://projects.qits.example',
          workspaces: 'https://workspaces.qits.example',
        }),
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
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const button = (label: string) =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === label,
    ) as HTMLButtonElement | undefined;

  it('says the session’s state, and nothing of the desk', () => {
    expect(text()).toContain('Starting');
    expect(text()).not.toContain('Desk:');
    expect(text()).toContain('No agent activity reported.');
    expect(text()).toContain('The session’s terminal shows here while it runs.');
    // Starting is on its way: no Start, but Stop.
    expect(button('Start')).toBeUndefined();
    expect(button('Stop')).toBeDefined();
  });

  it('Start asks for the session of a stopped room', async () => {
    fixture.componentInstance.room.set(recorded('stopRefinementSession'));
    fixture.detectChanges();
    expect(button('Stop')).toBeUndefined();
    button('Start')!.click();
    await settle();
    const request = http.expectOne(`${ROOM}/ensure`);
    expect(request.request.method).toBe('POST');
    request.flush(goldenMaster(STATE, 'ensureRefinementSession'));
    await settle();
    expect(fixture.componentInstance.changed).toBe(1);
  });

  it('Stop ends the session', async () => {
    button('Stop')!.click();
    await settle();
    http.expectOne(`${ROOM}/stop`).flush(goldenMaster(STATE, 'stopRefinementSession'));
    await settle();
    expect(fixture.componentInstance.changed).toBe(1);
  });

  it('Discard asks twice, then tears the room down', async () => {
    button('Discard room')!.click();
    fixture.detectChanges();
    http.expectNone(`${ROOM}/discard`);
    button('Confirm discard?')!.click();
    await settle();
    http.expectOne(`${ROOM}/discard`).flush(goldenMaster(STATE, 'discardRefinement'));
    await settle();
    expect(fixture.componentInstance.discarded).toBe(1);
  });

  it('says a refusal in the service’s words', async () => {
    button('Stop')!.click();
    await settle();
    http
      .expectOne(`${ROOM}/stop`)
      .flush({ message: 'Not your room.' }, { status: 403, statusText: 'Forbidden' });
    await settle();
    fixture.detectChanges();
    expect(text()).toContain('Could not stop the session — Not your room.');
    expect(fixture.componentInstance.changed).toBe(0);
  });

  it('offers no Read again: the page follows the session live', () => {
    expect(button('Read again')).toBeUndefined();
  });

  it('attaches the terminal to a running session’s command, and detaches when it stops', () => {
    expect(sockets).toHaveLength(0);
    fixture.componentInstance.room.set({
      ...recorded('getRefinement'),
      runtimeStatus: 'RUNNING',
      commandId: 'desk-command-1',
      agentId: 'agent-1',
    });
    fixture.detectChanges();
    expect(sockets.map((s) => s.url)).toEqual([
      'wss://workspaces.qits.example/workspaces/agent/agent-1/tui',
    ]);
    sockets[0].open();
    fixture.detectChanges();
    expect(text()).toContain('Attached');
    fixture.componentInstance.room.set(recorded('stopRefinementSession'));
    fixture.detectChanges();
    expect(sockets[0].closed).toBe(true);
  });

  it('says how to get a terminal when the running session names no agent, and attaches nowhere', () => {
    fixture.componentInstance.room.set({
      ...recorded('getRefinement'),
      runtimeStatus: 'RUNNING',
      commandId: 'desk-command-1',
    });
    fixture.detectChanges();
    expect(sockets).toHaveLength(0);
    expect(text()).toContain('The session names no agent, so there is no terminal to show.');
    expect(button('Stop')).toBeDefined();
  });

  it('attaches to the recorded room’s agent', () => {
    const { refinement } = goldenMaster(
      'a project whose agents qits-workspaces runs',
      'getRefinement',
    );
    fixture.componentInstance.room.set(refinement);
    fixture.detectChanges();
    expect(sockets.map((s) => s.url)).toEqual([
      `wss://workspaces.qits.example/workspaces/agent/${refinement.agentId}/tui`,
    ]);
  });

  it('uploads pasted images to the running refinement room’s agent (qits-6045)', async () => {
    fixture.componentInstance.room.set({
      ...recorded('getRefinement'),
      runtimeStatus: 'RUNNING',
      commandId: 'desk-command-1',
      agentId: 'agent-1',
    });
    fixture.detectChanges();
    sockets[0].open();
    fixture.detectChanges();
    await settle();

    const group = (fixture.nativeElement as HTMLElement).querySelector(
      'ui-terminal-screen [role="group"]',
    )!;
    const paste = new Event('paste', { cancelable: true, bubbles: true }) as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', { value: { files: [pngFile()], items: [] } });
    group.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    await settle();

    const upload = http.expectOne(
      'https://workspaces.qits.example/workspaces/agent/agent-1/images',
    );
    expect(upload.request.method).toBe('POST');
    upload.flush(
      { path: '/var/tmp/qits-agent-images/agent-1/room.png' },
      { status: 201, statusText: 'Created' },
    );
    await settle();
    expect(sockets[0].sent).toContain(
      JSON.stringify({
        type: 'data',
        data: '\x1b[200~/var/tmp/qits-agent-images/agent-1/room.png\x1b[201~',
      }),
    );
  });

  it('shows Voice Live for CLAUDE and AGY refinement agents, hides it for unknown harnesses, and tears down when the session stops (qits-6046, qits-6089)', async () => {
    const audioSockets: { url: string; closed: boolean; open: () => void }[] = [];
    const disposed: boolean[] = [];
    const activeList = signal<{ agentId: string; harness: string }[]>([
      { agentId: 'agy-room-agent', harness: 'AGY' },
      { agentId: 'claude-room-agent', harness: 'CLAUDE' },
      { agentId: 'unknown-room-agent', harness: 'UNKNOWN' },
    ]);

    TestBed.resetTestingModule();
    sockets = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideTestPlatformOrigins({
          projects: 'https://projects.qits.example',
          workspaces: 'https://workspaces.qits.example',
        }),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
        {
          provide: ActiveAgents,
          useValue: { agents: activeList, resource: { isLoading: () => false } },
        },
        {
          provide: WEB_SOCKET,
          useValue: (url: string) => {
            const socket = new FakeSocket(url);
            sockets.push(socket);
            return socket;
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
    fixture = TestBed.createComponent(Host);

    // Unknown-harness refinement agent -> no Voice Live button.
    fixture.componentInstance.room.set({
      ...recorded('getRefinement'),
      runtimeStatus: 'RUNNING',
      commandId: 'cmd-0',
      agentId: 'unknown-room-agent',
    });
    fixture.detectChanges();
    sockets[0].open();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('button.voice-live')).toBeNull();

    // CLAUDE refinement agent -> Voice Live button shown, sends /voice call\r, tears down on room change.
    fixture.componentInstance.room.set({
      ...recorded('getRefinement'),
      runtimeStatus: 'RUNNING',
      commandId: 'cmd-1',
      agentId: 'claude-room-agent',
    });
    fixture.detectChanges();
    sockets[1].open();
    fixture.detectChanges();

    const claudeBtn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button.voice-live',
    );
    expect(claudeBtn).not.toBeNull();
    claudeBtn!.click();
    await settle();
    fixture.detectChanges();
    expect(audioSockets.map((s) => s.url)).toEqual([
      'wss://workspaces.qits.example/workspaces/agent/claude-room-agent/audio',
    ]);
    audioSockets[0].open();
    fixture.detectChanges();
    expect(sockets[1].sent).toContain(JSON.stringify({ type: 'data', data: '/voice call\r' }));

    // AGY refinement agent -> tears down CLAUDE session, connects AGY audio socket, tears down on stop.
    fixture.componentInstance.room.set({
      ...recorded('getRefinement'),
      runtimeStatus: 'RUNNING',
      commandId: 'cmd-2',
      agentId: 'agy-room-agent',
    });
    fixture.detectChanges();
    expect(audioSockets[0].closed).toBe(true);
    expect(disposed).toEqual([true]);
    sockets[2].open();
    fixture.detectChanges();

    const voiceBtn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button.voice-live',
    );
    expect(voiceBtn).not.toBeNull();
    voiceBtn!.click();
    await settle();
    fixture.detectChanges();
    expect(audioSockets.map((s) => s.url)).toEqual([
      'wss://workspaces.qits.example/workspaces/agent/claude-room-agent/audio',
      'wss://workspaces.qits.example/workspaces/agent/agy-room-agent/audio',
    ]);
    audioSockets[1].open();
    fixture.detectChanges();
    expect(sockets[2].sent).toContain(JSON.stringify({ type: 'data', data: '/voice live\r' }));

    fixture.componentInstance.room.set(recorded('stopRefinementSession'));
    fixture.detectChanges();
    expect(audioSockets[1].closed).toBe(true);
    expect(disposed).toEqual([true, true]);
  });

  it('mounts the image preview dialog for a running refinement session and unmounts on close (qits-6094)', async () => {
    fixture.componentInstance.room.set({
      ...recorded('getRefinement'),
      runtimeStatus: 'RUNNING',
      commandId: 'desk-command-1',
      agentId: 'agent-1',
    });
    fixture.detectChanges();
    sockets[0].open();
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('app-agent-image-dialog')).toBeNull();

    const sessionCmp = fixture.debugElement.children[0].componentInstance as unknown as {
      tui: { openImagePreview(id: string): void };
    };
    sessionCmp.tui.openImagePreview('agent-1');
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();

    expect(element.querySelector('app-agent-image-dialog')).not.toBeNull();
    http
      .expectOne('https://workspaces.qits.example/workspaces/agent/agent-1/images')
      .flush({ images: [] });
    await settle();
    fixture.detectChanges();

    element.querySelector<HTMLButtonElement>('app-agent-image-dialog button.close-images')!.click();
    fixture.detectChanges();
    expect(element.querySelector('app-agent-image-dialog')).toBeNull();
  });
});
