import {
  SpanStatusCode,
  trace,
  type Attributes,
  type Span,
  type SpanOptions,
  type Tracer,
} from '@opentelemetry/api';
import { WEB_SOCKET_CLOSED, WEB_SOCKET_CONNECTING, WEB_SOCKET_OPEN } from '@qits/angular';
import {
  AgentAudioError,
  BrowserAgentAudioEngine,
  classifyMediaError,
  FALLBACK_AUDIO_CONSTRAINTS,
  PREFERRED_AUDIO_CONSTRAINTS,
  type AgentAudioEngine,
} from './agent-audio-engine';
import {
  AgentVoiceBridge,
  CLAUDE_NO_OPEN_HINT,
  isVoiceLiveHarness,
  MIC_CLASSIFICATION_DELAY_MS,
  NO_OPEN_HINT,
  NO_OPEN_HINT_DELAY_MS,
  SUPERSEDED_ERROR,
  VOICE_LIVE_TRACER_NAME,
  voiceLiveCommands,
} from './agent-voice-bridge';
import {
  AUDIO_FRAME_CLOSE,
  AUDIO_FRAME_DATA,
  AUDIO_FRAME_OPEN,
  AUDIO_FRAME_RESET,
  decodeOuterFrame,
  encodeMicwireFrame,
  encodeOuterFrame,
  MICWIRE_FRAME_AUDIO,
  MICWIRE_FRAME_CLEAR,
} from './audio-bridge-protocol';
import type { AudioWebSocketLike } from './audio-socket';

const enc = new TextEncoder();
const dec = new TextDecoder();

class FakeAudioSocket implements AudioWebSocketLike {
  binaryType: BinaryType = 'blob';
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readyState = WEB_SOCKET_CONNECTING;
  readonly sent: Uint8Array[] = [];
  closed = false;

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

  serverClose(code: number, reason = '', withError = false): void {
    this.readyState = WEB_SOCKET_CLOSED;
    if (withError) this.onerror?.(new Event('error'));
    this.onclose?.(new CloseEvent('close', { code, reason, wasClean: code === 1000 }));
  }
}

class FakeAudioEngine implements AgentAudioEngine {
  unlocked = false;
  disposed = false;
  clearCount = 0;
  readonly played: { readonly samples: Float32Array; readonly sampleRate: number }[] = [];
  onChunk: ((pcm: Uint8Array) => void) | null = null;
  unlockError: Error | null = null;
  captureError: Error | null = null;
  capturePromise: Promise<void> | null = null;
  playError: Error | null = null;

  unlock(): void {
    if (this.unlockError) throw this.unlockError;
    this.unlocked = true;
  }

  async startCapture(onChunk: (pcm16kS16Le: Uint8Array) => void): Promise<void> {
    if (this.capturePromise) await this.capturePromise;
    if (this.captureError) throw this.captureError;
    this.onChunk = onChunk;
  }

  playPcm(samples: Float32Array, sampleRate: number): void {
    if (this.playError) throw this.playError;
    this.played.push({ samples, sampleRate });
  }

  clearPlayback(): void {
    this.clearCount++;
  }

  dispose(): void {
    this.disposed = true;
  }
}

describe('AgentVoiceBridge', () => {
  let sockets: FakeAudioSocket[];
  let engines: FakeAudioEngine[];
  let terminalSent: string[];
  let bridge: AgentVoiceBridge;

  beforeEach(() => {
    vi.useFakeTimers();
    sockets = [];
    engines = [];
    terminalSent = [];
    bridge = new AgentVoiceBridge(
      (url) => {
        const ws = new FakeAudioSocket(url);
        sockets.push(ws);
        return ws;
      },
      () => {
        const engine = new FakeAudioEngine();
        engines.push(engine);
        return engine;
      },
    );
  });

  afterEach(() => {
    bridge.stop();
    vi.useRealTimers();
  });

  async function startLive() {
    const startPromise = bridge.start({
      workspacesOrigin: 'https://workspaces.qits.example',
      agentId: 'agent-42',
      sendTerminalInput: (data) => terminalSent.push(data),
    });
    expect(engines[0].unlocked).toBe(true);
    expect(bridge.state()).toBe('requesting-mic');
    await startPromise;
    expect(bridge.state()).toBe('connecting');
    expect(sockets.map((s) => s.url)).toEqual([
      'wss://workspaces.qits.example/workspaces/agent/agent-42/audio',
    ]);
    expect(sockets[0].binaryType).toBe('arraybuffer');

    sockets[0].open();
    expect(bridge.state()).toBe('live');
    expect(terminalSent).toEqual(['/voice live\r']);
    return { ws: sockets[0], engine: engines[0] };
  }

  it('runs concurrent speaker + mic streams, barge-in clear, and clean /voice stop teardown', async () => {
    const { ws, engine } = await startLive();

    // Antigravity opens stream 1 (mic) and stream 2 (speaker).
    ws.deliver(encodeOuterFrame(AUDIO_FRAME_OPEN, 1));
    ws.deliver(encodeOuterFrame(AUDIO_FRAME_OPEN, 2));

    // Stream 2 sends speaker hello immediately.
    ws.deliver(
      encodeOuterFrame(AUDIO_FRAME_DATA, 2, enc.encode('JETSKI-AUDIO/1 speaker rate=24000\n')),
    );
    expect(ws.sent).toHaveLength(1);
    const okFrame = decodeOuterFrame(ws.sent[0])!;
    expect(okFrame.kind).toBe(AUDIO_FRAME_DATA);
    expect(okFrame.streamId).toBe(2);
    expect(dec.decode(okFrame.payload)).toBe('JETSKI-AUDIO/1 OK\n');

    // Stream 1 stays silent for the classification window -> classified as mic.
    vi.advanceTimersByTime(MIC_CLASSIFICATION_DELAY_MS);
    const micChunk = new Uint8Array(1280);
    micChunk[0] = 0x34;
    micChunk[1] = 0x12;
    engine.onChunk?.(micChunk);

    expect(ws.sent).toHaveLength(2);
    const sentMic = decodeOuterFrame(ws.sent[1])!;
    expect(sentMic.kind).toBe(AUDIO_FRAME_DATA);
    expect(sentMic.streamId).toBe(1);
    expect(sentMic.payload.byteLength).toBe(1280);
    expect(sentMic.payload[0]).toBe(0x34);

    // Speaker delivers 'A' PCM frame then 'C' barge-in clear frame.
    const pcm = new Uint8Array(4);
    new DataView(pcm.buffer).setInt16(0, 16384, true);
    new DataView(pcm.buffer).setInt16(2, -16384, true);
    ws.deliver(encodeOuterFrame(AUDIO_FRAME_DATA, 2, encodeMicwireFrame(MICWIRE_FRAME_AUDIO, pcm)));
    expect(engine.played).toHaveLength(1);
    expect(engine.played[0].sampleRate).toBe(24000);
    expect(Array.from(engine.played[0].samples)).toEqual([0.5, -0.5]);

    ws.deliver(encodeOuterFrame(AUDIO_FRAME_DATA, 2, encodeMicwireFrame(MICWIRE_FRAME_CLEAR)));
    expect(engine.clearCount).toBe(1);

    // Explicit user stop sends /voice stop\r, closes WS, and disposes engine.
    bridge.stop({ sendStopCommand: true });
    expect(terminalSent).toEqual(['/voice live\r', '/voice stop\r']);
    expect(ws.closed).toBe(true);
    expect(engine.disposed).toBe(true);
    expect(bridge.state()).toBe('idle');
  });

  it('uses /voice call, /voice hangup, and Claude no-open hint when harness is CLAUDE (qits-6089)', async () => {
    expect(isVoiceLiveHarness('AGY')).toBe(true);
    expect(isVoiceLiveHarness('CLAUDE')).toBe(true);
    expect(isVoiceLiveHarness('OTHER')).toBe(false);
    expect(isVoiceLiveHarness(null)).toBe(false);
    expect(isVoiceLiveHarness(undefined)).toBe(false);
    expect(voiceLiveCommands('AGY')).toEqual({
      start: '/voice live\r',
      stop: '/voice stop\r',
      noOpenHint: NO_OPEN_HINT,
    });
    expect(voiceLiveCommands('CLAUDE')).toEqual({
      start: '/voice call\r',
      stop: '/voice hangup\r',
      noOpenHint: CLAUDE_NO_OPEN_HINT,
    });

    await bridge.start({
      workspacesOrigin: 'https://workspaces.qits.example',
      agentId: 'claude-42',
      harness: 'CLAUDE',
      sendTerminalInput: (data) => terminalSent.push(data),
    });
    const ws = sockets[0];
    const engine = engines[0];
    ws.open();

    expect(bridge.state()).toBe('live');
    expect(terminalSent).toEqual(['/voice call\r']);

    // No-open hint uses Claude wording and clears when OPEN arrives.
    vi.advanceTimersByTime(NO_OPEN_HINT_DELAY_MS);
    expect(bridge.hint()).toBe(CLAUDE_NO_OPEN_HINT);
    ws.deliver(encodeOuterFrame(AUDIO_FRAME_OPEN, 1));
    expect(bridge.hint()).toBeNull();

    // Explicit stop sends /voice hangup\r.
    bridge.stop({ sendStopCommand: true });
    expect(terminalSent).toEqual(['/voice call\r', '/voice hangup\r']);
    expect(ws.closed).toBe(true);
    expect(engine.disposed).toBe(true);
    expect(bridge.state()).toBe('idle');

    // Non-command stop omits /voice hangup\r.
    terminalSent.length = 0;
    await bridge.start({
      workspacesOrigin: 'https://workspaces.qits.example',
      agentId: 'claude-42',
      harness: 'CLAUDE',
      sendTerminalInput: (data) => terminalSent.push(data),
    });
    sockets[1].open();
    bridge.stop({ sendStopCommand: false });
    expect(terminalSent).toEqual(['/voice call\r']);
  });

  it('transitions a mic-classified stream to speaker if a late speaker hello arrives (jitter safety)', async () => {
    const { ws, engine } = await startLive();
    ws.deliver(encodeOuterFrame(AUDIO_FRAME_OPEN, 7));
    vi.advanceTimersByTime(MIC_CLASSIFICATION_DELAY_MS);

    // Mic audio flows first while hello is delayed.
    engine.onChunk?.(new Uint8Array(1280));
    expect(ws.sent).toHaveLength(1);

    // Delayed speaker hello arrives on stream 7 -> transitions to speaker, replies OK, stops mic writes.
    ws.deliver(
      encodeOuterFrame(AUDIO_FRAME_DATA, 7, enc.encode('JETSKI-AUDIO/1 speaker rate=24000\n')),
    );
    expect(ws.sent).toHaveLength(2);
    expect(dec.decode(decodeOuterFrame(ws.sent[1])!.payload)).toBe('JETSKI-AUDIO/1 OK\n');

    // Subsequent mic chunks must NOT go to stream 7.
    engine.onChunk?.(new Uint8Array(1280));
    expect(ws.sent).toHaveLength(2);

    const pcm = new Uint8Array([0x00, 0x40]);
    ws.deliver(encodeOuterFrame(AUDIO_FRAME_DATA, 7, encodeMicwireFrame(MICWIRE_FRAME_AUDIO, pcm)));
    expect(engine.played).toHaveLength(1);
    expect(Array.from(engine.played[0].samples)).toEqual([0.5]);
  });

  it('handles superseded close (1000 "superseded") with clean teardown and no reconnect', async () => {
    const { ws, engine } = await startLive();
    ws.serverClose(1000, 'superseded');
    expect(bridge.state()).toBe('error');
    expect(bridge.error()).toBe(SUPERSEDED_ERROR);
    expect(engine.disposed).toBe(true);
    vi.advanceTimersByTime(30_000);
    expect(sockets).toHaveLength(1);
  });

  it('cleans up resources on mic denial, unsupported browser, or WS handshake failure', async () => {
    // Mic denial
    const denied = new AgentVoiceBridge(
      (url) => new FakeAudioSocket(url),
      () => {
        const e = new FakeAudioEngine();
        e.captureError = new AgentAudioError('mic-denied', 'Microphone access was denied.');
        engines.push(e);
        return e;
      },
    );
    await denied.start({
      workspacesOrigin: 'https://workspaces.qits.example',
      agentId: 'a1',
      sendTerminalInput: () => undefined,
    });
    expect(denied.state()).toBe('error');
    expect(denied.error()).toBe('Microphone access was denied.');
    expect(engines.at(-1)!.disposed).toBe(true);

    // WS 1006 handshake failure
    await bridge.start({
      workspacesOrigin: 'https://workspaces.qits.example',
      agentId: 'a1',
      sendTerminalInput: () => undefined,
    });
    sockets[0].serverClose(1006, '', true);
    expect(bridge.state()).toBe('error');
    expect(bridge.error()).toBe('Could not connect voice audio for this agent.');
    expect(engines.at(-1)!.disposed).toBe(true);
  });

  it('shows a gentle hint after 5 s with no OPEN frame and clears it once OPEN arrives', async () => {
    const { ws } = await startLive();
    expect(bridge.hint()).toBeNull();
    vi.advanceTimersByTime(NO_OPEN_HINT_DELAY_MS);
    expect(bridge.hint()).toBe(NO_OPEN_HINT);
    ws.deliver(encodeOuterFrame(AUDIO_FRAME_OPEN, 1));
    expect(bridge.hint()).toBeNull();
  });

  it('sends ERR and RESET on invalid speaker frame or fatal playback failure', async () => {
    const { ws, engine } = await startLive();
    ws.deliver(encodeOuterFrame(AUDIO_FRAME_OPEN, 3));
    ws.deliver(
      encodeOuterFrame(AUDIO_FRAME_DATA, 3, enc.encode('JETSKI-AUDIO/1 speaker rate=24000\n')),
    );
    engine.playError = new AgentAudioError('playback-failed', 'audio device lost');
    ws.deliver(
      encodeOuterFrame(
        AUDIO_FRAME_DATA,
        3,
        encodeMicwireFrame(MICWIRE_FRAME_AUDIO, new Uint8Array([0x00, 0x40])),
      ),
    );
    const errFrame = decodeOuterFrame(ws.sent[1])!;
    expect(errFrame.kind).toBe(AUDIO_FRAME_DATA);
    expect(dec.decode(errFrame.payload)).toBe('JETSKI-AUDIO/1 ERR audio device lost\n');
    const resetFrame = decodeOuterFrame(ws.sent[2])!;
    expect(resetFrame.kind).toBe(AUDIO_FRAME_RESET);
    expect(resetFrame.streamId).toBe(3);

    // CLOSE / RESET cleanup on stream removal
    ws.deliver(encodeOuterFrame(AUDIO_FRAME_CLOSE, 3));
  });

  it('disposes the engine cleanly if stopped while awaiting microphone permission', async () => {
    let releaseCapture!: () => void;
    const pendingEngine = new FakeAudioEngine();
    pendingEngine.capturePromise = new Promise((resolve) => (releaseCapture = resolve));
    const cancelling = new AgentVoiceBridge(
      (url) => {
        const ws = new FakeAudioSocket(url);
        sockets.push(ws);
        return ws;
      },
      () => pendingEngine,
    );
    const starting = cancelling.start({
      workspacesOrigin: 'https://workspaces.qits.example',
      agentId: 'a1',
      sendTerminalInput: () => undefined,
    });
    expect(cancelling.state()).toBe('requesting-mic');
    cancelling.stop();
    releaseCapture();
    await starting;
    expect(pendingEngine.disposed).toBe(true);
    expect(sockets).toHaveLength(0);
    expect(cancelling.state()).toBe('idle');
  });

  describe('OpenTelemetry error reporting', () => {
    interface RecordedSpan {
      name: string;
      attributes: Attributes;
      exceptions: unknown[];
      status: { code: SpanStatusCode; message?: string } | null;
      ended: boolean;
    }

    let recordedSpans: RecordedSpan[];
    let tracerSpy: ReturnType<typeof vi.fn<(name: string) => void>>;

    beforeEach(() => {
      recordedSpans = [];
      tracerSpy = vi.fn<(name: string) => void>();
      const fakeTracer = {
        startSpan: (name: string, options?: SpanOptions): Span => {
          const entry: RecordedSpan = {
            name,
            attributes: { ...(options?.attributes ?? {}) },
            exceptions: [],
            status: null,
            ended: false,
          };
          recordedSpans.push(entry);
          return {
            setAttribute: (k: string, v: unknown) => {
              entry.attributes[k] = v as Attributes[string];
            },
            setAttributes: (attrs: Attributes) => {
              Object.assign(entry.attributes, attrs);
            },
            recordException: (ex: unknown) => {
              entry.exceptions.push(ex);
            },
            setStatus: (status: { code: SpanStatusCode; message?: string }) => {
              entry.status = status;
            },
            end: () => {
              entry.ended = true;
            },
          } as unknown as Span;
        },
      } as unknown as Tracer;
      trace.disable();
      trace.setGlobalTracerProvider({
        getTracer: (name: string) => {
          tracerSpy(name);
          return fakeTracer;
        },
      });
    });

    afterEach(() => {
      trace.disable();
    });

    it('records OTel error spans for capture, playback, and unexpected WebSocket failures', async () => {
      // 1. Capture failure with fallback attempted
      const captureBridge = new AgentVoiceBridge(
        (url) => new FakeAudioSocket(url),
        () => {
          const e = new FakeAudioEngine();
          e.captureError = new AgentAudioError(
            'mic-failed',
            'Could not open the microphone (NotReadableError: Could not start audio source).',
            {
              errorName: 'NotReadableError',
              fallbackAttempted: true,
              stage: 'capture',
            },
          );
          return e;
        },
      );
      await captureBridge.start({
        workspacesOrigin: 'https://workspaces.qits.example',
        agentId: 'a1',
        sendTerminalInput: () => undefined,
      });

      expect(tracerSpy).toHaveBeenCalledWith(VOICE_LIVE_TRACER_NAME);
      expect(recordedSpans).toHaveLength(1);
      expect(recordedSpans[0]).toMatchObject({
        name: 'voice-live.capture',
        attributes: {
          'voice.stage': 'capture',
          'voice.error_kind': 'mic-failed',
          'voice.error_name': 'NotReadableError',
          'voice.fallback_attempted': true,
        },
        status: {
          code: SpanStatusCode.ERROR,
          message:
            'Could not open the microphone (NotReadableError: Could not start audio source).',
        },
        ended: true,
      });
      expect(recordedSpans[0].exceptions).toHaveLength(1);

      // 2. AudioWorklet init failure
      const workletBridge = new AgentVoiceBridge(
        (url) => new FakeAudioSocket(url),
        () => {
          const e = new FakeAudioEngine();
          e.captureError = new AgentAudioError(
            'mic-failed',
            'Could not initialize browser audio capture.',
            {
              errorName: 'AbortError',
              fallbackAttempted: false,
              stage: 'worklet-init',
            },
          );
          return e;
        },
      );
      await workletBridge.start({
        workspacesOrigin: 'https://workspaces.qits.example',
        agentId: 'a1',
        sendTerminalInput: () => undefined,
      });
      expect(recordedSpans.at(-1)).toMatchObject({
        name: 'voice-live.worklet-init',
        attributes: {
          'voice.stage': 'worklet-init',
          'voice.error_kind': 'mic-failed',
          'voice.error_name': 'AbortError',
          'voice.fallback_attempted': false,
        },
        status: { code: SpanStatusCode.ERROR },
        ended: true,
      });

      // 3. Playback failure and unexpected WS close (1011)
      const { ws, engine } = await startLive();
      ws.deliver(encodeOuterFrame(AUDIO_FRAME_OPEN, 3));
      ws.deliver(
        encodeOuterFrame(AUDIO_FRAME_DATA, 3, enc.encode('JETSKI-AUDIO/1 speaker rate=24000\n')),
      );
      engine.playError = new AgentAudioError('playback-failed', 'Speaker buffer error: bad rate', {
        errorName: 'RangeError',
        stage: 'playback',
      });
      ws.deliver(
        encodeOuterFrame(
          AUDIO_FRAME_DATA,
          3,
          encodeMicwireFrame(MICWIRE_FRAME_AUDIO, new Uint8Array([0x00, 0x40])),
        ),
      );
      expect(recordedSpans.at(-1)).toMatchObject({
        name: 'voice-live.playback',
        attributes: {
          'voice.stage': 'playback',
          'voice.error_kind': 'playback-failed',
          'voice.error_name': 'RangeError',
        },
        status: { code: SpanStatusCode.ERROR },
        ended: true,
      });

      ws.serverClose(1011, 'upstream crashed', true);
      expect(recordedSpans.at(-1)).toMatchObject({
        name: 'voice-live.ws-close',
        attributes: {
          'voice.stage': 'ws-close',
          'voice.error_kind': 'ws-failed',
          'voice.ws_close_code': 1011,
        },
        status: {
          code: SpanStatusCode.ERROR,
          message: 'Voice audio connection closed unexpectedly.',
        },
        ended: true,
      });

      // 4. WS connect handshake failure (1006)
      await bridge.start({
        workspacesOrigin: 'https://workspaces.qits.example',
        agentId: 'a1',
        sendTerminalInput: () => undefined,
      });
      sockets.at(-1)!.serverClose(1006, '', true);
      expect(recordedSpans.at(-1)).toMatchObject({
        name: 'voice-live.ws-connect',
        attributes: {
          'voice.stage': 'ws-connect',
          'voice.error_kind': 'ws-failed',
          'voice.ws_close_code': 1006,
        },
        status: {
          code: SpanStatusCode.ERROR,
          message: 'Could not connect voice audio for this agent.',
        },
        ended: true,
      });
    });

    it('does not record OTel error spans for normal toggle-off, clean 1000 close, or 1000 superseded', async () => {
      const { ws } = await startLive();
      bridge.stop({ sendStopCommand: true });
      expect(ws.closed).toBe(true);
      expect(recordedSpans).toHaveLength(0);

      sockets.length = 0;
      engines.length = 0;
      terminalSent.length = 0;
      const second = await startLive();
      second.ws.serverClose(1000, '');
      expect(bridge.state()).toBe('idle');
      expect(recordedSpans).toHaveLength(0);

      sockets.length = 0;
      engines.length = 0;
      terminalSent.length = 0;
      const third = await startLive();
      third.ws.serverClose(1000, 'superseded');
      expect(bridge.state()).toBe('error');
      expect(bridge.error()).toBe(SUPERSEDED_ERROR);
      expect(recordedSpans).toHaveLength(0);
    });

    it('redacts bearer and query tokens before recording OTel spans or exceptions', async () => {
      const leakySocketBridge = new AgentVoiceBridge(
        () => {
          const err = new Error(
            'Dial failed with Bearer super-secret-jwt qits-bearer.abc.def.ghi https://host/ws?access_token=topsecret123',
          );
          err.stack = `Error: ${err.message}\n    at openAudioSocket (audio-socket.ts:12:3)`;
          throw err;
        },
        () => new FakeAudioEngine(),
      );

      await leakySocketBridge.start({
        workspacesOrigin: 'https://workspaces.qits.example',
        agentId: 'a1',
        sendTerminalInput: () => undefined,
      });

      expect(recordedSpans).toHaveLength(1);
      const serialized = JSON.stringify(recordedSpans[0]);
      expect(serialized).not.toContain('super-secret-jwt');
      expect(serialized).not.toContain('abc.def.ghi');
      expect(serialized).not.toContain('topsecret123');
      expect(serialized).toContain('Bearer [REDACTED]');
      expect(serialized).toContain('qits-bearer.[REDACTED]');
      expect(serialized).toContain('access_token=[REDACTED]');
    });

    it('propagates fallbackAttempted and errorName from BrowserAgentAudioEngine into OTel error spans', async () => {
      const origCtx = globalThis.AudioContext;
      const origWorklet = globalThis.AudioWorkletNode;
      const origMediaDevices = navigator.mediaDevices;

      class MinimalAudioContext {
        state: AudioContextState = 'running';
        audioWorklet = { addModule: vi.fn(async () => undefined) };
        resume = vi.fn(async () => undefined);
        close = vi.fn(async () => undefined);
      }
      class MinimalWorkletNode {}

      const getUserMedia = vi.fn(async () => {
        throw new DOMException('Could not start audio source', 'NotReadableError');
      });

      Object.defineProperty(globalThis, 'AudioContext', {
        value: MinimalAudioContext,
        configurable: true,
      });
      Object.defineProperty(globalThis, 'AudioWorkletNode', {
        value: MinimalWorkletNode,
        configurable: true,
      });
      Object.defineProperty(navigator, 'mediaDevices', {
        value: { getUserMedia },
        configurable: true,
      });

      try {
        const realBridge = new AgentVoiceBridge(
          (url) => new FakeAudioSocket(url),
          () => new BrowserAgentAudioEngine(),
        );
        await realBridge.start({
          workspacesOrigin: 'https://workspaces.qits.example',
          agentId: 'a1',
          sendTerminalInput: () => undefined,
        });

        expect(getUserMedia).toHaveBeenCalledTimes(2);
        expect(recordedSpans).toHaveLength(1);
        expect(recordedSpans[0]).toMatchObject({
          name: 'voice-live.capture',
          attributes: {
            'voice.stage': 'capture',
            'voice.error_kind': 'mic-failed',
            'voice.error_name': 'NotReadableError',
            'voice.fallback_attempted': true,
          },
          status: {
            code: SpanStatusCode.ERROR,
            message:
              'Could not open the microphone (NotReadableError: Could not start audio source).',
          },
          ended: true,
        });
      } finally {
        Object.defineProperty(globalThis, 'AudioContext', { value: origCtx, configurable: true });
        Object.defineProperty(globalThis, 'AudioWorkletNode', {
          value: origWorklet,
          configurable: true,
        });
        Object.defineProperty(navigator, 'mediaDevices', {
          value: origMediaDevices,
          configurable: true,
        });
      }
    });
  });
});

describe('BrowserAgentAudioEngine', () => {
  interface BrowserAudioEnv {
    readonly trackStop: ReturnType<typeof vi.fn>;
    readonly ctxClose: ReturnType<typeof vi.fn>;
    readonly ctxResume: ReturnType<typeof vi.fn>;
    readonly addModule: ReturnType<typeof vi.fn>;
    readonly startedAt: number[];
    readonly stoppedNodes: number[];
    readonly getUserMedia: ReturnType<typeof vi.fn>;
    readonly restore: () => void;
  }

  function installMockBrowserAudio(
    getUserMediaImpl?: (constraints?: MediaStreamConstraints) => Promise<unknown>,
  ): BrowserAudioEnv {
    const trackStop = vi.fn();
    const ctxClose = vi.fn(async () => undefined);
    const ctxResume = vi.fn(async () => undefined);
    const addModule = vi.fn(async () => undefined);
    const startedAt: number[] = [];
    const stoppedNodes: number[] = [];
    let nodeCounter = 0;

    class MockAudioContext {
      state: AudioContextState = 'suspended';
      currentTime = 1.0;
      destination = {};
      audioWorklet = { addModule };
      resume = ctxResume;
      close = ctxClose;
      createMediaStreamSource = () => ({ connect: vi.fn(), disconnect: vi.fn() });
      createGain = () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() });
      createBuffer = (_ch: number, len: number, rate: number) => ({
        duration: len / rate,
        copyToChannel: vi.fn(),
      });
      createBufferSource = () => {
        const id = ++nodeCounter;
        return {
          buffer: null,
          onended: null as (() => void) | null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: (when: number) => startedAt.push(when),
          stop: () => stoppedNodes.push(id),
        };
      };
    }

    class MockWorkletNode {
      port = { onmessage: null as ((ev: MessageEvent) => void) | null };
      connect = vi.fn();
      disconnect = vi.fn();
    }

    const getUserMedia = vi.fn(
      getUserMediaImpl ??
        (async () => ({
          getTracks: () => [{ stop: trackStop }],
        })),
    );

    const origCtx = globalThis.AudioContext;
    const origWorklet = globalThis.AudioWorkletNode;
    const origMediaDevices = navigator.mediaDevices;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;

    Object.defineProperty(globalThis, 'AudioContext', {
      value: MockAudioContext,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'AudioWorkletNode', {
      value: MockWorkletNode,
      configurable: true,
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true,
    });
    URL.createObjectURL = vi.fn(() => 'blob:mock-worklet');
    URL.revokeObjectURL = vi.fn();

    return {
      trackStop,
      ctxClose,
      ctxResume,
      addModule,
      startedAt,
      stoppedNodes,
      getUserMedia,
      restore: () => {
        Object.defineProperty(globalThis, 'AudioContext', { value: origCtx, configurable: true });
        Object.defineProperty(globalThis, 'AudioWorkletNode', {
          value: origWorklet,
          configurable: true,
        });
        Object.defineProperty(navigator, 'mediaDevices', {
          value: origMediaDevices,
          configurable: true,
        });
        URL.createObjectURL = origCreateObjectURL;
        URL.revokeObjectURL = origRevokeObjectURL;
      },
    };
  }

  it('requests mic without forcing 16 kHz, stops tracks and closes AudioContext on dispose', async () => {
    const env = installMockBrowserAudio();
    try {
      const engine = new BrowserAgentAudioEngine();
      engine.unlock();
      expect(env.ctxResume).toHaveBeenCalled();

      await engine.startCapture(() => undefined);
      expect(env.getUserMedia).toHaveBeenCalledTimes(1);
      expect(env.getUserMedia).toHaveBeenCalledWith(PREFERRED_AUDIO_CONSTRAINTS);
      expect(env.addModule).toHaveBeenCalledWith('blob:mock-worklet');
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-worklet');

      // Schedule two gapless 24 kHz chunks (480 samples = 20 ms each).
      engine.playPcm(new Float32Array(480), 24_000);
      engine.playPcm(new Float32Array(480), 24_000);
      expect(env.startedAt).toEqual([1.05, 1.07]);

      // Barge-in clear immediately stops both active nodes.
      engine.clearPlayback();
      expect(env.stoppedNodes).toEqual([1, 2]);

      engine.dispose();
      expect(env.trackStop).toHaveBeenCalledTimes(1);
      expect(env.ctxClose).toHaveBeenCalledTimes(1);
    } finally {
      env.restore();
    }
  });

  it.each(['NotReadableError', 'AbortError', 'OverconstrainedError'] as const)(
    'falls back once to { audio: true } when preferred constraints fail with %s, wires worklet, and stops fallback tracks on dispose',
    async (errorName) => {
      const fallbackTrackStop = vi.fn();
      let calls = 0;
      const env = installMockBrowserAudio(async () => {
        calls++;
        if (calls === 1) {
          throw new DOMException('Could not start audio source', errorName);
        }
        return { getTracks: () => [{ stop: fallbackTrackStop }] };
      });
      try {
        const engine = new BrowserAgentAudioEngine();
        await engine.startCapture(() => undefined);

        expect(env.getUserMedia).toHaveBeenCalledTimes(2);
        expect(env.getUserMedia).toHaveBeenNthCalledWith(1, PREFERRED_AUDIO_CONSTRAINTS);
        expect(env.getUserMedia).toHaveBeenNthCalledWith(2, FALLBACK_AUDIO_CONSTRAINTS);
        expect(env.addModule).toHaveBeenCalledWith('blob:mock-worklet');

        engine.dispose();
        expect(fallbackTrackStop).toHaveBeenCalledTimes(1);
        expect(env.ctxClose).toHaveBeenCalledTimes(1);
      } finally {
        env.restore();
      }
    },
  );

  it('surfaces classified fallback error when both preferred and fallback getUserMedia calls reject', async () => {
    let calls = 0;
    const env = installMockBrowserAudio(async () => {
      calls++;
      if (calls === 1) {
        throw new DOMException('Hardware AEC unsupported', 'OverconstrainedError');
      }
      throw new DOMException('Could not start audio source.\n', 'NotReadableError');
    });
    try {
      const engine = new BrowserAgentAudioEngine();
      let caught: unknown;
      try {
        await engine.startCapture(() => undefined);
      } catch (error) {
        caught = error;
      }

      expect(env.getUserMedia).toHaveBeenCalledTimes(2);
      expect(env.getUserMedia).toHaveBeenNthCalledWith(1, PREFERRED_AUDIO_CONSTRAINTS);
      expect(env.getUserMedia).toHaveBeenNthCalledWith(2, FALLBACK_AUDIO_CONSTRAINTS);
      expect(caught).toBeInstanceOf(AgentAudioError);
      const audioErr = caught as AgentAudioError;
      expect(audioErr.kind).toBe('mic-failed');
      expect(audioErr.message).toBe(
        'Could not open the microphone (NotReadableError: Could not start audio source).',
      );
      expect(audioErr.errorName).toBe('NotReadableError');
      expect(audioErr.fallbackAttempted).toBe(true);
      expect(audioErr.stage).toBe('capture');
    } finally {
      env.restore();
    }
  });

  it.each([
    {
      name: 'NotAllowedError',
      detail: 'Permission dismissed',
      kind: 'mic-denied',
      expected:
        'Microphone access was denied. Allow microphone access in your browser and try again.',
    },
    {
      name: 'PermissionDeniedError',
      detail: 'Denied',
      kind: 'mic-denied',
      expected:
        'Microphone access was denied. Allow microphone access in your browser and try again.',
    },
    {
      name: 'SecurityError',
      detail: 'Insecure origin',
      kind: 'mic-denied',
      expected:
        'Microphone access was denied. Allow microphone access in your browser and try again.',
    },
    {
      name: 'NotFoundError',
      detail: 'Requested device not found',
      kind: 'mic-not-found',
      expected: 'No microphone was found on this device.',
    },
    {
      name: 'DevicesNotFoundError',
      detail: 'No device',
      kind: 'mic-not-found',
      expected: 'No microphone was found on this device.',
    },
    {
      name: 'TypeError',
      detail: 'Illegal invocation',
      kind: 'mic-failed',
      expected: 'Could not start microphone capture (TypeError: Illegal invocation).',
    },
  ] as const)(
    'does not retry fallback on $name and surfaces classified error',
    async ({ name, detail, kind, expected }) => {
      const env = installMockBrowserAudio(async () => {
        const err = new Error(detail);
        err.name = name;
        throw err;
      });
      try {
        const engine = new BrowserAgentAudioEngine();
        let caught: unknown;
        try {
          await engine.startCapture(() => undefined);
        } catch (error) {
          caught = error;
        }

        expect(env.getUserMedia).toHaveBeenCalledTimes(1);
        expect(caught).toBeInstanceOf(AgentAudioError);
        const audioErr = caught as AgentAudioError;
        expect(audioErr.kind).toBe(kind);
        expect(audioErr.message).toBe(expected);
        expect(audioErr.fallbackAttempted).toBe(false);
      } finally {
        env.restore();
      }
    },
  );

  it('skips fallback when disposed before first getUserMedia rejects with NotReadableError', async () => {
    let rejectFirst!: (reason: unknown) => void;
    const env = installMockBrowserAudio(
      () =>
        new Promise((_resolve, reject) => {
          rejectFirst = reject;
        }),
    );
    try {
      const engine = new BrowserAgentAudioEngine();
      const capture = engine.startCapture(() => undefined);
      engine.dispose();
      rejectFirst(new DOMException('Could not start audio source', 'NotReadableError'));
      await expect(capture).resolves.toBeUndefined();
      expect(env.getUserMedia).toHaveBeenCalledTimes(1);
    } finally {
      env.restore();
    }
  });

  it('stops late fallback stream tracks immediately when disposed while fallback is in flight', async () => {
    const fallbackTrackStop = vi.fn();
    let resolveFallback!: (stream: unknown) => void;
    let calls = 0;
    const env = installMockBrowserAudio(() => {
      calls++;
      if (calls === 1) {
        return Promise.reject(new DOMException('Audio source busy', 'NotReadableError'));
      }
      return new Promise((resolve) => {
        resolveFallback = resolve;
      });
    });
    try {
      const engine = new BrowserAgentAudioEngine();
      const capture = engine.startCapture(() => undefined);
      await vi.waitFor(() => expect(env.getUserMedia).toHaveBeenCalledTimes(2));

      engine.dispose();
      resolveFallback({ getTracks: () => [{ stop: fallbackTrackStop }] });
      await expect(capture).resolves.toBeUndefined();

      expect(fallbackTrackStop).toHaveBeenCalledTimes(1);
      expect(env.addModule).not.toHaveBeenCalled();
    } finally {
      env.restore();
    }
  });
});

describe('classifyMediaError', () => {
  it('returns existing AgentAudioError unchanged', () => {
    const existing = new AgentAudioError('mic-denied', 'Already classified');
    expect(classifyMediaError(existing)).toBe(existing);
  });

  it('formats NotReadableError, AbortError, and OverconstrainedError with and without message', () => {
    expect(
      classifyMediaError(new DOMException('Could not start audio source', 'NotReadableError'))
        .message,
    ).toBe('Could not open the microphone (NotReadableError: Could not start audio source).');
    expect(classifyMediaError(new DOMException('', 'AbortError')).message).toBe(
      'Could not open the microphone (AbortError).',
    );
    expect(
      classifyMediaError({ name: 'OverconstrainedError', message: 'channelCount unsupported' })
        .message,
    ).toBe('Could not open the microphone (OverconstrainedError: channelCount unsupported).');
  });

  it('sanitizes control chars, whitespace, trailing dots, duplicate name prefixes, long text, and non-object errors', () => {
    // Control chars, newlines, tabs, trailing dots
    expect(
      classifyMediaError({
        name: 'NotReadableError\n',
        message: '  Could\tnot\r\nstart\u0000audio   source...  ',
      }).message,
    ).toBe('Could not open the microphone (NotReadableError: Could not start audio source).');

    // Duplicate name / `${name}: ${name}` prefix
    expect(
      classifyMediaError({
        name: 'NotReadableError',
        message: 'NotReadableError',
      }).message,
    ).toBe('Could not open the microphone (NotReadableError).');
    expect(
      classifyMediaError({
        name: 'NotReadableError',
        message: 'NotReadableError: Hardware AEC busy...',
      }).message,
    ).toBe('Could not open the microphone (NotReadableError: Hardware AEC busy).');

    // Long name (> 60) and long message (> 120) truncation with ellipsis
    const longName = 'CustomAudioError'.repeat(6);
    const longMessage = 'x'.repeat(160);
    const longResult = classifyMediaError({ name: longName, message: longMessage });
    expect(longResult.kind).toBe('mic-failed');
    expect(longResult.message).toMatch(/^Could not start microphone capture \(.+…: .+…\)\.$/);
    const inner = longResult.message.slice(
      'Could not start microphone capture ('.length,
      -').'.length,
    );
    const [partName, partMessage] = inner.split(': ');
    expect(partName.length).toBeLessThanOrEqual(60);
    expect(partMessage.length).toBeLessThanOrEqual(120);

    // Non-object errors and empty objects
    expect(classifyMediaError(null).message).toBe('Could not start microphone capture.');
    expect(classifyMediaError(undefined).message).toBe('Could not start microphone capture.');
    expect(classifyMediaError(42).message).toBe('Could not start microphone capture.');
    expect(classifyMediaError('raw string error').message).toBe(
      'Could not start microphone capture.',
    );
    expect(classifyMediaError({}).message).toBe('Could not start microphone capture.');

    // Hostile getter that throws
    const hostile = Object.defineProperty({}, 'name', {
      get() {
        throw new Error('boom');
      },
    });
    expect(classifyMediaError(hostile).message).toBe('Could not start microphone capture.');
  });
});
