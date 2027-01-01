import { Component, ElementRef, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  QitsAgentVoiceService,
  WEB_SOCKET_CLOSED,
  WEB_SOCKET_CONNECTING,
  WEB_SOCKET_OPEN,
  type WebSocketLike,
} from '@qits/angular';
import { page } from 'vitest/browser';
import { WEB_SOCKET } from '$core/platform/web-socket';
import {
  AUDIO_FRAME_DATA,
  AUDIO_FRAME_OPEN,
  decodeOuterFrame,
  encodeMicwireFrame,
  encodeOuterFrame,
  MICWIRE_FRAME_AUDIO,
  MICWIRE_FRAME_CLEAR,
} from '$core/workspaces/audio-bridge-protocol';
import { AUDIO_WEB_SOCKET, type AudioWebSocketLike } from '$core/workspaces/audio-socket';
import { ActiveAgentContext } from '$core/workspaces/element-share';
import { MIC_CHUNK_BYTES } from '$core/workspaces/pcm-resampler';
import type { TerminalSocket } from '$core/workspaces/terminal-socket';
import { TerminalScreen, type ScreenFrames } from '$ui/components/terminal-screen/terminal-screen';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { VoiceLiveButton } from './voice-live-button';

const enc = new TextEncoder();
const dec = new TextDecoder();

class FakeBrowserCommandSocket implements WebSocketLike {
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = WEB_SOCKET_CONNECTING;
  readonly sent: string[] = [];
  closed = false;

  constructor(readonly url: string) {}

  send(data: string): void {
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
}

class FakeBrowserAudioSocket implements AudioWebSocketLike {
  binaryType: BinaryType = 'blob';
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = WEB_SOCKET_CONNECTING;
  closed = false;
  readonly sent: Uint8Array[] = [];

  constructor(readonly url: string) {}

  send(data: BufferSource): void {
    const bytes =
      data instanceof ArrayBuffer
        ? new Uint8Array(data.slice(0))
        : new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    this.sent.push(bytes);
  }

  close(): void {
    this.closed = true;
    this.readyState = WEB_SOCKET_CLOSED;
  }

  open(): void {
    this.readyState = WEB_SOCKET_OPEN;
    this.onopen?.(new Event('open'));
  }

  deliver(frame: Uint8Array): void {
    const copy = new Uint8Array(frame.byteLength);
    copy.set(frame);
    this.onmessage?.(new MessageEvent('message', { data: copy.buffer }));
  }
}

@Component({
  imports: [TerminalScreen, VoiceLiveButton],
  host: { class: 'block w-[36rem] p-4' },
  template: `
    <div class="mb-2 flex items-center gap-2">
      <app-voice-live-button
        [agentId]="agentId()"
        [harness]="harness()"
        [socket]="socket()"
        [attached]="attached()"
        (focusTerminal)="focusTerminal()"
      />
    </div>
    <div #pane class="h-48">
      <ui-terminal-screen [frames]="frames()" [attached]="attached()" label="AGY terminal" />
    </div>
  `,
})
class VoiceTerminalHost {
  readonly screen = viewChild.required(TerminalScreen);
  readonly pane = viewChild.required<ElementRef<HTMLElement>>('pane');
  readonly agentId = signal<string | null>('agy-agent-1');
  readonly harness = signal<string | null>('AGY');
  readonly attached = signal(true);
  readonly sent: string[] = [];
  readonly socket = signal<TerminalSocket | null>({
    send: (data: string) => this.sent.push(data),
  } as unknown as TerminalSocket);
  readonly frames = signal<ScreenFrames>({
    generation: 1,
    chunks: ['Antigravity ready.\r\n'],
  });

  focusTerminal(): void {
    this.pane().nativeElement.querySelector<HTMLTextAreaElement>('textarea')?.focus();
  }
}

describe('VoiceLiveButton (Chromium Web Audio pipeline)', () => {
  let sockets: FakeBrowserAudioSocket[];
  let commandSockets: FakeBrowserCommandSocket[];
  let sourceCtx: AudioContext | null;
  let origMediaDevices: MediaDevices | undefined;
  let capturedTrack: MediaStreamTrack | null;

  beforeEach(() => {
    sockets = [];
    commandSockets = [];
    sourceCtx = null;
    capturedTrack = null;
    origMediaDevices = navigator.mediaDevices;

    TestBed.configureTestingModule({
      providers: [
        provideTestPlatformOrigins({ workspaces: 'https://workspaces.test' }),
        {
          provide: WEB_SOCKET,
          useValue: (url: string) => {
            const ws = new FakeBrowserCommandSocket(url);
            commandSockets.push(ws);
            return ws;
          },
        },
        {
          provide: AUDIO_WEB_SOCKET,
          useValue: (url: string) => {
            const ws = new FakeBrowserAudioSocket(url);
            sockets.push(ws);
            return ws;
          },
        },
      ],
    });
  });

  afterEach(async () => {
    if (origMediaDevices !== undefined) {
      Object.defineProperty(navigator, 'mediaDevices', {
        value: origMediaDevices,
        configurable: true,
      });
    }
    if (sourceCtx && sourceCtx.state !== 'closed') {
      await sourceCtx.close();
    }
  });

  function installSynthesizedMic(): void {
    const ctx = new AudioContext();
    sourceCtx = ctx;
    const osc = ctx.createOscillator();
    osc.frequency.value = 440;
    const gain = ctx.createGain();
    gain.gain.value = 0.5;
    const dest = ctx.createMediaStreamDestination();
    osc.connect(gain);
    gain.connect(dest);
    osc.start();

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          await ctx.resume();
          const stream = dest.stream;
          capturedTrack = stream.getAudioTracks()[0] ?? null;
          return stream;
        },
      },
    });
  }

  it('runs real Chromium AudioWorklet mic capture + AudioBufferSourceNode playback, barge-in clear, and focus return', async () => {
    installSynthesizedMic();

    const fixture = TestBed.createComponent(VoiceTerminalHost);
    fixture.detectChanges();
    await fixture.componentInstance.screen().drawn();

    const button = page.getByRole('button', { name: 'Voice Live' });
    await expect.element(button).toBeVisible();
    await expect.element(button).toHaveAttribute('aria-pressed', 'false');

    await button.click();

    await expect.poll(() => sockets.length).toBe(1);
    expect(sockets[0].url).toBe('wss://workspaces.test/workspaces/agent/agy-agent-1/audio');
    expect(sockets[0].binaryType).toBe('arraybuffer');

    sockets[0].open();
    fixture.detectChanges();

    const activeCtx = TestBed.inject(ActiveAgentContext);
    expect(activeCtx.liveAgentId()).toBe('agy-agent-1');

    const stopBtn = page.getByRole('button', { name: 'Stop Voice' });
    await expect.element(stopBtn).toBeVisible();
    await expect.element(stopBtn).toHaveAttribute('aria-pressed', 'true');
    expect(fixture.componentInstance.sent).toEqual(['/voice live\r']);

    // Focus returned to xterm's helper textarea after clicking Voice Live.
    const textarea = (fixture.nativeElement as HTMLElement).querySelector<HTMLTextAreaElement>(
      'textarea.xterm-helper-textarea',
    );
    expect(textarea).not.toBeNull();
    expect(document.activeElement).toBe(textarea);

    // Simulate Antigravity opening stream 1 (mic) and stream 2 (speaker).
    sockets[0].deliver(encodeOuterFrame(AUDIO_FRAME_OPEN, 1));
    sockets[0].deliver(encodeOuterFrame(AUDIO_FRAME_OPEN, 2));
    sockets[0].deliver(
      encodeOuterFrame(AUDIO_FRAME_DATA, 2, enc.encode('JETSKI-AUDIO/1 speaker rate=24000\n')),
    );

    // Verify browser replied `JETSKI-AUDIO/1 OK\n` on stream 2.
    await expect
      .poll(() =>
        sockets[0].sent.some((frame) => {
          const decoded = decodeOuterFrame(frame);
          return (
            decoded?.kind === AUDIO_FRAME_DATA &&
            decoded.streamId === 2 &&
            dec.decode(decoded.payload) === 'JETSKI-AUDIO/1 OK\n'
          );
        }),
      )
      .toBe(true);

    // Wait for real Chromium AudioWorklet to classify stream 1 as mic and stream 1,280-byte
    // 16 kHz mono s16le chunks carrying non-zero sine energy.
    await expect
      .poll(
        () =>
          sockets[0].sent.some((frame) => {
            const decoded = decodeOuterFrame(frame);
            if (decoded?.kind !== AUDIO_FRAME_DATA || decoded.streamId !== 1) return false;
            if (decoded.payload.byteLength !== MIC_CHUNK_BYTES) return false;
            const view16 = new DataView(
              decoded.payload.buffer,
              decoded.payload.byteOffset,
              decoded.payload.byteLength,
            );
            for (let i = 0; i < decoded.payload.byteLength; i += 2) {
              if (Math.abs(view16.getInt16(i, true)) > 100) return true;
            }
            return false;
          }),
        { timeout: 5_000 },
      )
      .toBe(true);

    // Deliver speaker 'A' PCM frame (24 kHz sine chunk) followed by 'C' barge-in clear.
    const speakerPcm = new Uint8Array(960); // 480 samples = 20 ms @ 24 kHz
    const speakerView = new DataView(speakerPcm.buffer);
    for (let i = 0; i < 480; i++) {
      speakerView.setInt16(
        i * 2,
        Math.round(Math.sin((2 * Math.PI * 660 * i) / 24_000) * 8000),
        true,
      );
    }
    sockets[0].deliver(
      encodeOuterFrame(AUDIO_FRAME_DATA, 2, encodeMicwireFrame(MICWIRE_FRAME_AUDIO, speakerPcm)),
    );
    sockets[0].deliver(
      encodeOuterFrame(AUDIO_FRAME_DATA, 2, encodeMicwireFrame(MICWIRE_FRAME_CLEAR)),
    );

    // Click Stop Voice -> sends /voice stop\r, closes socket, stops mic track, returns focus.
    await stopBtn.click();
    fixture.detectChanges();
    expect(activeCtx.liveAgentId()).toBeNull();
    await expect.element(page.getByRole('button', { name: 'Voice Live' })).toBeVisible();
    expect(fixture.componentInstance.sent).toEqual(['/voice live\r', '/voice stop\r']);
    expect(sockets[0].closed).toBe(true);
    expect(capturedTrack?.readyState).toBe('ended');
    expect(document.activeElement).toBe(textarea);
  });

  it('runs CLAUDE Voice Live with /voice call, Chromium audio pipeline, and /voice hangup teardown (qits-6089)', async () => {
    installSynthesizedMic();

    const fixture = TestBed.createComponent(VoiceTerminalHost);
    fixture.componentInstance.agentId.set('claude-agent-1');
    fixture.componentInstance.harness.set('CLAUDE');
    fixture.detectChanges();
    await fixture.componentInstance.screen().drawn();

    const button = page.getByRole('button', { name: 'Voice Live' });
    await expect.element(button).toBeVisible();
    await button.click();

    await expect.poll(() => sockets.length).toBe(1);
    expect(sockets[0].url).toBe('wss://workspaces.test/workspaces/agent/claude-agent-1/audio');

    sockets[0].open();
    fixture.detectChanges();

    const activeCtx = TestBed.inject(ActiveAgentContext);
    expect(activeCtx.liveAgentId()).toBe('claude-agent-1');

    const stopBtn = page.getByRole('button', { name: 'Stop Voice' });
    await expect.element(stopBtn).toBeVisible();
    expect(fixture.componentInstance.sent).toEqual(['/voice call\r']);

    // Simulate ALSA ioplug opening stream 1 (mic) and stream 2 (speaker).
    sockets[0].deliver(encodeOuterFrame(AUDIO_FRAME_OPEN, 1));
    sockets[0].deliver(encodeOuterFrame(AUDIO_FRAME_OPEN, 2));
    sockets[0].deliver(
      encodeOuterFrame(AUDIO_FRAME_DATA, 2, enc.encode('JETSKI-AUDIO/1 speaker rate=24000\n')),
    );

    await expect
      .poll(() =>
        sockets[0].sent.some((frame) => {
          const decoded = decodeOuterFrame(frame);
          return (
            decoded?.kind === AUDIO_FRAME_DATA &&
            decoded.streamId === 2 &&
            dec.decode(decoded.payload) === 'JETSKI-AUDIO/1 OK\n'
          );
        }),
      )
      .toBe(true);

    await expect
      .poll(
        () =>
          sockets[0].sent.some((frame) => {
            const decoded = decodeOuterFrame(frame);
            return (
              decoded?.kind === AUDIO_FRAME_DATA &&
              decoded.streamId === 1 &&
              decoded.payload.byteLength === MIC_CHUNK_BYTES
            );
          }),
        { timeout: 5_000 },
      )
      .toBe(true);

    // Click Stop Voice -> sends /voice hangup\r, closes socket, stops mic track, clears context.
    await stopBtn.click();
    fixture.detectChanges();
    expect(activeCtx.liveAgentId()).toBeNull();
    await expect.element(page.getByRole('button', { name: 'Voice Live' })).toBeVisible();
    expect(fixture.componentInstance.sent).toEqual(['/voice call\r', '/voice hangup\r']);
    expect(sockets[0].closed).toBe(true);
    expect(capturedTrack?.readyState).toBe('ended');
  });

  it('syncs a dock-owned QitsAgentVoiceService session with VoiceLiveButton, mute state, and ActiveAgentContext across terminal unmount (qits-6140)', async () => {
    installSynthesizedMic();

    const voice = TestBed.inject(QitsAgentVoiceService);
    const activeCtx = TestBed.inject(ActiveAgentContext);

    void voice.start({
      workspacesOrigin: 'https://workspaces.test',
      agentId: 'agy-agent-1',
      agentLabel: 'AGY Agent',
      harness: 'AGY',
      sessionOrigin: 'dock',
    });

    await expect.poll(() => sockets.length).toBe(1);
    sockets[0].open();
    await expect.poll(() => commandSockets.length).toBe(1);
    commandSockets[0].open();
    expect(commandSockets[0].sent).toEqual([
      JSON.stringify({ type: 'data', data: '/voice live\r' }),
    ]);
    expect(activeCtx.liveAgentId()).toBe('agy-agent-1');

    // Mount terminal view: reflects live dock session without opening a duplicate audio socket.
    const fixture = TestBed.createComponent(VoiceTerminalHost);
    fixture.detectChanges();
    await fixture.componentInstance.screen().drawn();

    expect(sockets).toHaveLength(1);
    const stopBtn = page.getByRole('button', { name: 'Stop Voice' });
    await expect.element(stopBtn).toBeVisible();
    await expect.element(stopBtn).toHaveAttribute('aria-pressed', 'true');

    // Muting in QitsAgentVoiceService disables the real Chromium mic track and updates VoiceLiveButton.
    voice.toggleMute();
    fixture.detectChanges();
    expect(capturedTrack?.enabled).toBe(false);
    const mutedBtn = page.getByRole('button', { name: 'Stop Voice (Muted)' });
    await expect.element(mutedBtn).toBeVisible();
    await expect.element(mutedBtn).toHaveAttribute('data-voice-muted', 'true');

    // Unmounting the terminal view leaves the dock-owned session running.
    fixture.destroy();
    expect(sockets[0].closed).toBe(false);
    expect(capturedTrack?.readyState).toBe('live');
    expect(voice.live()).toBe(true);
    expect(activeCtx.liveAgentId()).toBe('agy-agent-1');

    // Unmute, remount terminal, and stop from VoiceLiveButton.
    voice.setMuted(false);
    expect(capturedTrack?.enabled).toBe(true);
    const remounted = TestBed.createComponent(VoiceTerminalHost);
    remounted.detectChanges();
    await remounted.componentInstance.screen().drawn();

    const remountedStop = page.getByRole('button', { name: 'Stop Voice' });
    await expect.element(remountedStop).toBeVisible();
    await remountedStop.click();
    remounted.detectChanges();

    expect(sockets[0].closed).toBe(true);
    expect(capturedTrack?.readyState).toBe('ended');
    expect(activeCtx.liveAgentId()).toBeNull();
    await expect.poll(() => commandSockets.length).toBe(2);
    commandSockets[1].open();
    expect(commandSockets[1].sent).toEqual([
      JSON.stringify({ type: 'data', data: '/voice stop\r' }),
    ]);
  });
});
