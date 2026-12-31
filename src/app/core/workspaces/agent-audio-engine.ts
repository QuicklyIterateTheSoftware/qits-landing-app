import { InjectionToken } from '@angular/core';
import { MIC_WORKLET_NAME, MIC_WORKLET_PROCESSOR_SOURCE } from './pcm-resampler';

/** Categorized audio setup/runtime error surfaced by {@link AgentAudioEngine}. */
export type AgentAudioErrorKind =
  'unsupported' | 'mic-denied' | 'mic-not-found' | 'mic-failed' | 'playback-failed';

export class AgentAudioError extends Error {
  constructor(
    readonly kind: AgentAudioErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'AgentAudioError';
  }
}

/** Browser microphone capture + speaker PCM playback engine for one Voice Live session. */
export interface AgentAudioEngine {
  /**
   * Creates and resumes the shared `AudioContext` synchronously inside the button click gesture
   * so autoplay policies allow immediate speaker playback.
   */
  unlock(): void;
  /** Acquires the browser microphone and starts streaming 16 kHz mono s16le PCM chunks. */
  startCapture(onChunk: (pcm16kS16Le: Uint8Array) => void): Promise<void>;
  /** Schedules mono Float32 PCM samples at `sampleRate` Hz for gapless Web Audio playback. */
  playPcm(samples: Float32Array, sampleRate: number): void;
  /** Immediately stops and disconnects all queued/playing speaker audio (barge-in clear). */
  clearPlayback(): void;
  /** Releases microphone tracks, disconnects audio graph nodes, and closes the `AudioContext`. */
  dispose(): void;
}

export type AgentAudioEngineFactory = () => AgentAudioEngine;

/** Injectable factory for {@link AgentAudioEngine}, overridden in jsdom unit specs. */
export const AGENT_AUDIO_ENGINE_FACTORY = new InjectionToken<AgentAudioEngineFactory>(
  'AGENT_AUDIO_ENGINE_FACTORY',
  {
    providedIn: 'root',
    factory: () => () => new BrowserAgentAudioEngine(),
  },
);

const JITTER_MIN_HEADROOM_S = 0.01;
const JITTER_PRIME_CUSHION_S = 0.05;
const MAX_QUEUED_LOOKAHEAD_S = 2.0;

type AudioContextConstructor = typeof AudioContext;

function resolveAudioContextCtor(): AudioContextConstructor | null {
  if (typeof globalThis === 'undefined') return null;
  const g = globalThis as typeof globalThis & {
    webkitAudioContext?: AudioContextConstructor;
  };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

function classifyMediaError(error: unknown): AgentAudioError {
  if (error instanceof AgentAudioError) return error;
  const name =
    error instanceof Error || (typeof error === 'object' && error !== null && 'name' in error)
      ? String((error as { name: unknown }).name)
      : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return new AgentAudioError(
      'mic-denied',
      'Microphone access was denied. Allow microphone access in your browser and try again.',
    );
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return new AgentAudioError('mic-not-found', 'No microphone was found on this device.');
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return new AgentAudioError(
      'mic-failed',
      'Could not open the microphone because another application is using it.',
    );
  }
  return new AgentAudioError('mic-failed', 'Could not start microphone capture.');
}

/**
 * Web Audio API implementation of {@link AgentAudioEngine}:
 * - One unlocked `AudioContext` per session.
 * - `getUserMedia` with hardware AEC/NS/AGC at the device's native sample rate (never forcing
 *   `sampleRate: 16000` in constraints).
 * - Inline-Blob `AudioWorkletNode` resampling to 16 kHz mono s16le 640-sample chunks, routed
 *   through a zero-gain `GainNode` to `destination` so Chromium/WebKit pull audio with zero
 *   local sidetone.
 * - Jitter-buffered `AudioBufferSourceNode` scheduler for speaker playback with instant barge-in
 *   flush on `'C'` clear frames.
 */
export class BrowserAgentAudioEngine implements AgentAudioEngine {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private silentGain: GainNode | null = null;
  private readonly activeSources = new Set<AudioBufferSourceNode>();
  private nextPlayTime = 0;
  private disposed = false;

  unlock(): void {
    if (this.disposed) return;
    if (!this.context) {
      const Ctor = resolveAudioContextCtor();
      if (!Ctor) {
        throw new AgentAudioError(
          'unsupported',
          'Voice Live is not supported in this browser (Web Audio API unavailable).',
        );
      }
      this.context = new Ctor();
    }
    if (this.context.state === 'suspended') {
      void this.context.resume().catch(() => undefined);
    }
  }

  async startCapture(onChunk: (pcm16kS16Le: Uint8Array) => void): Promise<void> {
    if (this.disposed) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      throw new AgentAudioError(
        'unsupported',
        'Microphone capture is unavailable in this browser or non-secure context.',
      );
    }
    this.unlock();
    const ctx = this.context;
    if (!ctx || !ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') {
      throw new AgentAudioError(
        'unsupported',
        'Voice Live requires AudioWorklet support in a secure context.',
      );
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (error) {
      throw classifyMediaError(error);
    }

    if (this.disposed) {
      stopMediaStream(stream);
      return;
    }
    this.stream = stream;

    const blob = new Blob([MIC_WORKLET_PROCESSOR_SOURCE], { type: 'application/javascript' });
    const moduleUrl = URL.createObjectURL(blob);
    try {
      await ctx.audioWorklet.addModule(moduleUrl);
    } catch {
      throw new AgentAudioError('mic-failed', 'Could not initialize browser audio capture.');
    } finally {
      URL.revokeObjectURL(moduleUrl);
    }

    if (this.disposed) return;

    try {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => undefined);
      }
      const source = ctx.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(ctx, MIC_WORKLET_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
      });
      const silent = ctx.createGain();
      silent.gain.value = 0;

      worklet.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        if (this.disposed) return;
        if (event.data instanceof ArrayBuffer) {
          onChunk(new Uint8Array(event.data));
        }
      };

      source.connect(worklet);
      worklet.connect(silent);
      silent.connect(ctx.destination);

      this.sourceNode = source;
      this.workletNode = worklet;
      this.silentGain = silent;
    } catch {
      throw new AgentAudioError('mic-failed', 'Could not wire microphone audio graph.');
    }
  }

  playPcm(samples: Float32Array, sampleRate: number): void {
    const ctx = this.context;
    if (this.disposed || !ctx || ctx.state === 'closed' || samples.length === 0) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    let buffer: AudioBuffer;
    try {
      buffer = ctx.createBuffer(1, samples.length, sampleRate);
      buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'invalid audio buffer';
      throw new AgentAudioError('playback-failed', `Speaker buffer error: ${detail}`);
    }

    const now = ctx.currentTime;
    if (this.nextPlayTime > now + MAX_QUEUED_LOOKAHEAD_S) {
      this.clearPlayback();
    }
    if (this.nextPlayTime < now + JITTER_MIN_HEADROOM_S) {
      this.nextPlayTime = now + JITTER_PRIME_CUSHION_S;
    }

    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);
    this.activeSources.add(node);
    node.onended = () => {
      this.activeSources.delete(node);
      try {
        node.disconnect();
      } catch {
        // Already disconnected.
      }
    };
    node.start(this.nextPlayTime);
    this.nextPlayTime += buffer.duration;
  }

  clearPlayback(): void {
    for (const node of this.activeSources) {
      node.onended = null;
      try {
        node.stop();
      } catch {
        // Node may have already ended.
      }
      try {
        node.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.activeSources.clear();
    this.nextPlayTime = 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearPlayback();

    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      try {
        this.workletNode.disconnect();
      } catch {
        // Ignore disconnect errors during teardown.
      }
      this.workletNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore disconnect errors during teardown.
      }
      this.sourceNode = null;
    }
    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {
        // Ignore disconnect errors during teardown.
      }
      this.silentGain = null;
    }
    if (this.stream) {
      stopMediaStream(this.stream);
      this.stream = null;
    }
    if (this.context) {
      const ctx = this.context;
      this.context = null;
      if (ctx.state !== 'closed') {
        void ctx.close().catch(() => undefined);
      }
    }
  }
}

function stopMediaStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore track stop errors.
    }
  }
}
