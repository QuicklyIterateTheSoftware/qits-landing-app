import { WEB_SOCKET_CLOSED, WEB_SOCKET_CONNECTING, WEB_SOCKET_OPEN } from '@qits/angular';
import {
  AgentAudioError,
  BrowserAgentAudioEngine,
  type AgentAudioEngine,
} from './agent-audio-engine';
import {
  AgentVoiceBridge,
  MIC_CLASSIFICATION_DELAY_MS,
  NO_OPEN_HINT,
  NO_OPEN_HINT_DELAY_MS,
  SUPERSEDED_ERROR,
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
});

describe('BrowserAgentAudioEngine', () => {
  it('requests mic without forcing 16 kHz, stops tracks and closes AudioContext on dispose', async () => {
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

    const getUserMedia = vi.fn(async () => ({
      getTracks: () => [{ stop: trackStop }],
    }));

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

    try {
      const engine = new BrowserAgentAudioEngine();
      engine.unlock();
      expect(ctxResume).toHaveBeenCalled();

      await engine.startCapture(() => undefined);
      expect(getUserMedia).toHaveBeenCalledWith({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      expect(addModule).toHaveBeenCalledWith('blob:mock-worklet');
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-worklet');

      // Schedule two gapless 24 kHz chunks (480 samples = 20 ms each).
      engine.playPcm(new Float32Array(480), 24_000);
      engine.playPcm(new Float32Array(480), 24_000);
      expect(startedAt).toEqual([1.05, 1.07]);

      // Barge-in clear immediately stops both active nodes.
      engine.clearPlayback();
      expect(stoppedNodes).toEqual([1, 2]);

      engine.dispose();
      expect(trackStop).toHaveBeenCalledTimes(1);
      expect(ctxClose).toHaveBeenCalledTimes(1);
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
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });
});
