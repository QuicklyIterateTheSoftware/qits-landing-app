import {
  floatToInt16,
  MIC_CHUNK_BYTES,
  MIC_CHUNK_SAMPLES,
  MIC_TARGET_SAMPLE_RATE,
  Pcm16kResampler,
} from './pcm-resampler';

function chunksToInt16(chunks: readonly Uint8Array[]): Int16Array {
  const totalBytes = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Int16Array(totalBytes / 2);
  let sampleOffset = 0;
  for (const chunk of chunks) {
    const view = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    for (let i = 0; i < chunk.byteLength; i += 2) {
      out[sampleOffset++] = view.getInt16(i, true);
    }
  }
  return out;
}

/** Estimates dominant frequency via positive zero-crossings over a steady-state slice. */
function measureFrequencyHz(samples: Int16Array, sampleRate: number): number {
  const start = Math.floor(samples.length * 0.2);
  const end = Math.floor(samples.length * 0.9);
  const crossings: number[] = [];
  for (let i = start + 1; i < end; i++) {
    if (samples[i - 1] <= 0 && samples[i] > 0) {
      const frac = -samples[i - 1] / (samples[i] - samples[i - 1]);
      crossings.push(i - 1 + frac);
    }
  }
  expect(crossings.length).toBeGreaterThan(5);
  const avgPeriod = (crossings[crossings.length - 1] - crossings[0]) / (crossings.length - 1);
  return sampleRate / avgPeriod;
}

describe('pcm-resampler', () => {
  it.each([
    [48_000, 1_000],
    [44_100, 1_000],
    [48_000, 440],
    [44_100, 440],
  ])(
    'resamples %i Hz sine (%i Hz) to 16 kHz mono s16le in 640-sample (1280-byte) chunks',
    (inputRate, toneHz) => {
      const resampler = new Pcm16kResampler(inputRate);
      const totalInputSamples = Math.ceil(inputRate * 0.25); // 250 ms
      const amplitude = 0.5;
      const chunks: Uint8Array[] = [];

      // Feed in realistic 128-sample Web Audio render quanta.
      for (let offset = 0; offset < totalInputSamples; offset += 128) {
        const len = Math.min(128, totalInputSamples - offset);
        const quantum = new Float32Array(len);
        for (let i = 0; i < len; i++) {
          quantum[i] = amplitude * Math.sin((2 * Math.PI * toneHz * (offset + i)) / inputRate);
        }
        chunks.push(...resampler.push(quantum));
      }

      // 250 ms at 16 kHz = 4,000 samples -> floor(4000 / 640) = 6 chunks (640 samples each).
      expect(chunks.length).toBe(6);
      for (const chunk of chunks) {
        expect(chunk.byteLength).toBe(MIC_CHUNK_BYTES);
      }

      const pcm = chunksToInt16(chunks);
      expect(pcm.length).toBe(6 * MIC_CHUNK_SAMPLES);

      const measuredHz = measureFrequencyHz(pcm, MIC_TARGET_SAMPLE_RATE);
      expect(Math.abs(measuredHz - toneHz)).toBeLessThan(10);

      // Verify amplitude accuracy in steady state (skip initial filter transient).
      let peak = 0;
      for (let i = 200; i < pcm.length; i++) {
        peak = Math.max(peak, Math.abs(pcm[i]));
      }
      const expectedPeak = amplitude * 32767;
      expect(Math.abs(peak - expectedPeak) / expectedPeak).toBeLessThan(0.05);
    },
  );

  it('passes 16 kHz mono input straight through and clamps out-of-range samples in s16le', () => {
    const resampler = new Pcm16kResampler(16_000, 16_000, 4);
    const chunks = resampler.push(new Float32Array([2.5, -2.5, 0.5, -0.5]));
    expect(chunks).toHaveLength(1);
    expect(chunks[0].byteLength).toBe(8);
    const view = new DataView(chunks[0].buffer);
    expect(view.getInt16(0, true)).toBe(32767);
    expect(view.getInt16(2, true)).toBe(-32768);
    expect(view.getInt16(4, true)).toBe(floatToInt16(0.5));
    expect(view.getInt16(6, true)).toBe(floatToInt16(-0.5));
  });
});
