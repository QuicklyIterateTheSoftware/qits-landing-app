/**
 * Re-exports `@qits/angular`'s shared 16 kHz microphone PCM resampler and inline
 * `AudioWorkletProcessor` source (qits-6046, qits-6140).
 */
export {
  floatToInt16,
  MIC_CHUNK_BYTES,
  MIC_CHUNK_SAMPLES,
  MIC_TARGET_SAMPLE_RATE,
  MIC_WORKLET_NAME,
  MIC_WORKLET_PROCESSOR_SOURCE,
  Pcm16kResampler,
} from '@qits/angular';
