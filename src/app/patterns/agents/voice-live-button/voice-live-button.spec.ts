import { Component, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { WEB_SOCKET_CLOSED, WEB_SOCKET_CONNECTING, WEB_SOCKET_OPEN } from '@qits/angular';
import {
  AGENT_AUDIO_ENGINE_FACTORY,
  AgentAudioError,
  type AgentAudioEngine,
} from '$core/workspaces/agent-audio-engine';
import { SUPERSEDED_ERROR } from '$core/workspaces/agent-voice-bridge';
import { AUDIO_WEB_SOCKET, type AudioWebSocketLike } from '$core/workspaces/audio-socket';
import { ActiveAgentContext } from '$core/workspaces/element-share';
import type { TerminalSocket } from '$core/workspaces/terminal-socket';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { VoiceLiveButton } from './voice-live-button';

class FakeAudioSocket implements AudioWebSocketLike {
  binaryType: BinaryType = 'blob';
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = WEB_SOCKET_CONNECTING;
  closed = false;
  readonly sent: BufferSource[] = [];
  constructor(readonly url: string) {}
  send(data: BufferSource): void {
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
    this.readyState = WEB_SOCKET_CLOSED;
  }
  open(): void {
    this.readyState = WEB_SOCKET_OPEN;
    this.onopen?.(new Event('open'));
  }
  serverClose(code: number, reason = ''): void {
    this.readyState = WEB_SOCKET_CLOSED;
    this.onclose?.(new CloseEvent('close', { code, reason, wasClean: code === 1000 }));
  }
}

class FakeEngine implements AgentAudioEngine {
  unlocked = false;
  disposed = false;
  captureError: Error | null = null;
  unlock(): void {
    this.unlocked = true;
  }
  async startCapture(): Promise<void> {
    if (this.captureError) throw this.captureError;
  }
  playPcm(): void {
    // no-op
  }
  clearPlayback(): void {
    // no-op
  }
  dispose(): void {
    this.disposed = true;
  }
}

@Component({
  imports: [VoiceLiveButton],
  template: `
    <app-voice-live-button
      [agentId]="agentId()"
      [harness]="harness()"
      [socket]="socket()"
      [attached]="attached()"
      (focusTerminal)="focused = focused + 1"
    />
  `,
})
class Host {
  readonly agentId = signal<string | null>('agent-1');
  readonly harness = signal<string | null>('AGY');
  readonly attached = signal(true);
  readonly sent: string[] = [];
  readonly socket = signal<TerminalSocket | null>({
    send: (data: string) => this.sent.push(data),
  } as unknown as TerminalSocket);
  focused = 0;
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('VoiceLiveButton', () => {
  let sockets: FakeAudioSocket[];
  let engines: FakeEngine[];
  let nextCaptureError: Error | null;

  beforeEach(() => {
    sockets = [];
    engines = [];
    nextCaptureError = null;
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideTestPlatformOrigins({ workspaces: 'https://workspaces.qits.example' }),
        {
          provide: AUDIO_WEB_SOCKET,
          useValue: (url: string) => {
            const ws = new FakeAudioSocket(url);
            sockets.push(ws);
            return ws;
          },
        },
        {
          provide: AGENT_AUDIO_ENGINE_FACTORY,
          useValue: () => {
            const engine = new FakeEngine();
            engine.captureError = nextCaptureError;
            engines.push(engine);
            return engine;
          },
        },
      ],
    });
  });

  it('renders for AGY and CLAUDE harness agents and hides on unknown harness or missing agentId', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('button.voice-live')?.textContent?.trim()).toBe('Voice Live');

    fixture.componentInstance.harness.set('CLAUDE');
    fixture.detectChanges();
    expect(el.querySelector('button.voice-live')?.textContent?.trim()).toBe('Voice Live');

    fixture.componentInstance.harness.set('UNKNOWN');
    fixture.detectChanges();
    expect(el.querySelector('button.voice-live')).toBeNull();

    fixture.componentInstance.harness.set(null);
    fixture.detectChanges();
    expect(el.querySelector('button.voice-live')).toBeNull();

    fixture.componentInstance.harness.set('AGY');
    fixture.componentInstance.agentId.set(null);
    fixture.detectChanges();
    expect(el.querySelector('button.voice-live')).toBeNull();

    fixture.componentInstance.harness.set('CLAUDE');
    fixture.detectChanges();
    expect(el.querySelector('button.voice-live')).toBeNull();
  });

  it('sends /voice call and /voice hangup for CLAUDE agents and tears down on harness change (qits-6089)', async () => {
    const fixture = TestBed.createComponent(Host);
    const activeCtx = TestBed.inject(ActiveAgentContext);
    fixture.componentInstance.harness.set('CLAUDE');
    fixture.detectChanges();
    const btn = () =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.voice-live')!;

    btn().click();
    await settle();
    sockets[0].open();
    fixture.detectChanges();

    expect(btn().textContent?.trim()).toBe('Stop Voice');
    expect(btn().getAttribute('aria-pressed')).toBe('true');
    expect(fixture.componentInstance.sent).toEqual(['/voice call\r']);
    expect(activeCtx.liveAgentId()).toBe('agent-1');

    // Explicit stop sends /voice hangup\r and clears ActiveAgentContext.
    btn().click();
    fixture.detectChanges();
    expect(fixture.componentInstance.sent).toEqual(['/voice call\r', '/voice hangup\r']);
    expect(sockets[0].closed).toBe(true);
    expect(engines[0].disposed).toBe(true);
    expect(activeCtx.liveAgentId()).toBeNull();

    // Switching harness while live tears down without sending /voice hangup\r to the new harness.
    fixture.componentInstance.sent.length = 0;
    btn().click();
    await settle();
    sockets[1].open();
    fixture.detectChanges();
    expect(fixture.componentInstance.sent).toEqual(['/voice call\r']);

    fixture.componentInstance.harness.set('AGY');
    fixture.detectChanges();
    expect(sockets[1].closed).toBe(true);
    expect(engines[1].disposed).toBe(true);
    expect(fixture.componentInstance.sent).toEqual(['/voice call\r']);
    expect(activeCtx.liveAgentId()).toBeNull();
  });

  it('disables when detached and toggles live/stopped with aria-pressed and focus return', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.attached.set(false);
    fixture.detectChanges();
    const btn = () =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.voice-live')!;
    expect(btn().disabled).toBe(true);

    fixture.componentInstance.attached.set(true);
    fixture.detectChanges();
    expect(btn().disabled).toBe(false);
    expect(btn().getAttribute('aria-pressed')).toBe('false');

    btn().click();
    expect(engines[0].unlocked).toBe(true);
    expect(fixture.componentInstance.focused).toBe(1);
    await settle();
    fixture.detectChanges();

    expect(sockets.map((s) => s.url)).toEqual([
      'wss://workspaces.qits.example/workspaces/agent/agent-1/audio',
    ]);
    expect(btn().textContent?.trim()).toBe('Connecting…');

    sockets[0].open();
    fixture.detectChanges();
    expect(btn().textContent?.trim()).toBe('Stop Voice');
    expect(btn().getAttribute('aria-pressed')).toBe('true');
    expect(fixture.componentInstance.sent).toEqual(['/voice live\r']);

    // Explicit stop sends /voice stop\r, closes socket, disposes engine, returns focus.
    btn().click();
    fixture.detectChanges();
    expect(fixture.componentInstance.sent).toEqual(['/voice live\r', '/voice stop\r']);
    expect(sockets[0].closed).toBe(true);
    expect(engines[0].disposed).toBe(true);
    expect(btn().textContent?.trim()).toBe('Voice Live');
    expect(btn().getAttribute('aria-pressed')).toBe('false');
    expect(fixture.componentInstance.focused).toBe(2);
  });

  it('tears down cleanly on agent switch (OSC 5113), terminal detach, and destroy without /voice stop', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const btn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button.voice-live',
    )!;

    btn.click();
    await settle();
    sockets[0].open();
    fixture.detectChanges();

    // Switch active agent -> tears down old voice session without sending /voice stop to the new agent.
    fixture.componentInstance.agentId.set('agent-2');
    fixture.detectChanges();
    expect(sockets[0].closed).toBe(true);
    expect(engines[0].disposed).toBe(true);
    expect(fixture.componentInstance.sent).toEqual(['/voice live\r']);

    // Start again on agent-2, then detach terminal -> tears down cleanly.
    btn.click();
    await settle();
    sockets[1].open();
    fixture.detectChanges();
    expect(sockets[1].url).toBe('wss://workspaces.qits.example/workspaces/agent/agent-2/audio');

    fixture.componentInstance.attached.set(false);
    fixture.detectChanges();
    expect(sockets[1].closed).toBe(true);
    expect(engines[1].disposed).toBe(true);

    // Start again, then destroy component -> tears down cleanly.
    fixture.componentInstance.attached.set(true);
    fixture.detectChanges();
    btn.click();
    await settle();
    sockets[2].open();
    fixture.destroy();
    expect(sockets[2].closed).toBe(true);
    expect(engines[2].disposed).toBe(true);
  });

  it('surfaces mic denial and superseded close as inline role="alert" errors', async () => {
    nextCaptureError = new AgentAudioError('mic-denied', 'Microphone access was denied.');
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('button.voice-live')!.click();
    await settle();
    fixture.detectChanges();

    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'Microphone access was denied.',
    );
    expect(engines[0].disposed).toBe(true);

    // Now succeed and trigger superseded close.
    nextCaptureError = null;
    el.querySelector<HTMLButtonElement>('button.voice-live')!.click();
    await settle();
    sockets[0].open();
    fixture.detectChanges();
    sockets[0].serverClose(1000, 'superseded');
    fixture.detectChanges();

    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe(SUPERSEDED_ERROR);
    expect(engines[1].disposed).toBe(true);
  });

  it('updates ActiveAgentContext when Voice Live starts, stops, switches agent, or closes', async () => {
    const fixture = TestBed.createComponent(Host);
    const activeCtx = TestBed.inject(ActiveAgentContext);
    fixture.detectChanges();
    const btn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button.voice-live',
    )!;

    expect(activeCtx.liveAgentId()).toBeNull();

    // Mic denial never registers a live agent.
    nextCaptureError = new AgentAudioError('mic-denied', 'Microphone access was denied.');
    btn.click();
    await settle();
    fixture.detectChanges();
    expect(activeCtx.liveAgentId()).toBeNull();

    // Going live registers agent-1.
    nextCaptureError = null;
    btn.click();
    await settle();
    sockets[0].open();
    fixture.detectChanges();
    expect(activeCtx.liveAgentId()).toBe('agent-1');

    // Explicit stop clears ActiveAgentContext.
    btn.click();
    fixture.detectChanges();
    expect(activeCtx.liveAgentId()).toBeNull();

    // Going live then switching agent clears ActiveAgentContext.
    btn.click();
    await settle();
    sockets[1].open();
    fixture.detectChanges();
    expect(activeCtx.liveAgentId()).toBe('agent-1');

    fixture.componentInstance.agentId.set('agent-2');
    fixture.detectChanges();
    expect(activeCtx.liveAgentId()).toBeNull();

    // Going live on agent-2 then server close (superseded) clears ActiveAgentContext.
    btn.click();
    await settle();
    sockets[2].open();
    fixture.detectChanges();
    expect(activeCtx.liveAgentId()).toBe('agent-2');

    sockets[2].serverClose(1000, 'superseded');
    fixture.detectChanges();
    expect(activeCtx.liveAgentId()).toBeNull();
  });
});
