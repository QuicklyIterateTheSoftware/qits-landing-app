import {
  AUDIO_FRAME_CLOSE,
  AUDIO_FRAME_DATA,
  AUDIO_FRAME_OPEN,
  AUDIO_FRAME_RESET,
  AUDIO_MAX_DATA_PAYLOAD,
  AUDIO_MAX_RESET_REASON_BYTES,
  decodeOuterFrame,
  decodeS16LeToFloat32,
  encodeMicwireErr,
  encodeMicwireFrame,
  encodeMicwireOk,
  encodeOuterDataChunks,
  encodeOuterFrame,
  encodeOuterReset,
  matchesMicwirePrefix,
  MICWIRE_FRAME_AUDIO,
  MICWIRE_FRAME_CLEAR,
  MICWIRE_MAX_ERR_REASON_BYTES,
  MICWIRE_MAX_FRAME_PAYLOAD,
  MicwireSpeakerParser,
  parseSpeakerHello,
} from './audio-bridge-protocol';

const enc = new TextEncoder();
const dec = new TextDecoder();

describe('audio-bridge-protocol', () => {
  describe('outer multiplexed WebSocket frames (5-byte BIG-ENDIAN header)', () => {
    it('encodes and decodes OPEN, DATA, CLOSE, RESET with big-endian streamID', () => {
      const streamId = 0x01020304;
      const open = encodeOuterFrame(AUDIO_FRAME_OPEN, streamId);
      expect(Array.from(open)).toEqual([0x01, 0x01, 0x02, 0x03, 0x04]);
      expect(decodeOuterFrame(open)).toEqual({
        kind: AUDIO_FRAME_OPEN,
        streamId,
        payload: new Uint8Array(0),
      });

      const payload = new Uint8Array([0xaa, 0xbb, 0xcc]);
      const data = encodeOuterFrame(AUDIO_FRAME_DATA, 0x0000002a, payload);
      expect(Array.from(data)).toEqual([0x02, 0x00, 0x00, 0x00, 0x2a, 0xaa, 0xbb, 0xcc]);
      const decodedData = decodeOuterFrame(data.buffer);
      expect(decodedData?.kind).toBe(AUDIO_FRAME_DATA);
      expect(decodedData?.streamId).toBe(42);
      expect(Array.from(decodedData!.payload)).toEqual([0xaa, 0xbb, 0xcc]);

      const close = encodeOuterFrame(AUDIO_FRAME_CLOSE, 7);
      expect(Array.from(close)).toEqual([0x03, 0x00, 0x00, 0x00, 0x07]);
      expect(decodeOuterFrame(close)?.kind).toBe(AUDIO_FRAME_CLOSE);

      const reset = encodeOuterReset(9, 'bad\nframe\r');
      const decodedReset = decodeOuterFrame(reset);
      expect(decodedReset?.kind).toBe(AUDIO_FRAME_RESET);
      expect(decodedReset?.streamId).toBe(9);
      expect(dec.decode(decodedReset!.payload)).toBe('bad frame');
    });

    it('chunks DATA payloads strictly at 32 KiB boundaries', () => {
      const big = new Uint8Array(AUDIO_MAX_DATA_PAYLOAD * 2 + 123);
      for (let i = 0; i < big.length; i++) big[i] = i & 0xff;
      const frames = encodeOuterDataChunks(5, big);
      expect(frames).toHaveLength(3);
      expect(decodeOuterFrame(frames[0])!.payload.byteLength).toBe(AUDIO_MAX_DATA_PAYLOAD);
      expect(decodeOuterFrame(frames[1])!.payload.byteLength).toBe(AUDIO_MAX_DATA_PAYLOAD);
      expect(decodeOuterFrame(frames[2])!.payload.byteLength).toBe(123);

      const reassembled = new Uint8Array(big.length);
      let off = 0;
      for (const frame of frames) {
        const p = decodeOuterFrame(frame)!.payload;
        reassembled.set(p, off);
        off += p.byteLength;
      }
      expect(reassembled).toEqual(big);
    });

    it('truncates RESET reasons cleanly to <= 256 UTF-8 bytes and rejects malformed frames', () => {
      const emoji = '🔥'.repeat(100); // 400 UTF-8 bytes
      const reset = encodeOuterReset(1, emoji);
      const decoded = decodeOuterFrame(reset)!;
      expect(decoded.payload.byteLength).toBeLessThanOrEqual(AUDIO_MAX_RESET_REASON_BYTES);
      expect(decoded.payload.byteLength % 4).toBe(0);

      expect(decodeOuterFrame(new Uint8Array([0x01, 0, 0, 0]))).toBeNull();
      expect(decodeOuterFrame(new Uint8Array([0x00, 0, 0, 0, 1]))).toBeNull();
      expect(decodeOuterFrame(new Uint8Array([0x05, 0, 0, 0, 1]))).toBeNull();
      expect(() => encodeOuterFrame(AUDIO_FRAME_OPEN, 1, new Uint8Array([1]))).toThrow();
      expect(() =>
        encodeOuterFrame(AUDIO_FRAME_DATA, 1, new Uint8Array(AUDIO_MAX_DATA_PAYLOAD + 1)),
      ).toThrow();
    });
  });

  describe('inner Antigravity micwire protocol (JETSKI-AUDIO/1 + 5-byte LITTLE-ENDIAN frames)', () => {
    it('parses speaker hello lines and validates rate bounds', () => {
      expect(parseSpeakerHello('JETSKI-AUDIO/1 speaker rate=24000\n')).toEqual({
        ok: true,
        rate: 24000,
      });
      expect(parseSpeakerHello('JETSKI-AUDIO/1 speaker rate=1\r\n')).toEqual({ ok: true, rate: 1 });
      expect(parseSpeakerHello('JETSKI-AUDIO/1 speaker rate=384000\n')).toEqual({
        ok: true,
        rate: 384000,
      });
      expect(parseSpeakerHello('JETSKI-AUDIO/1 speaker rate=0\n').ok).toBe(false);
      expect(parseSpeakerHello('JETSKI-AUDIO/1 speaker rate=384001\n').ok).toBe(false);
      expect(parseSpeakerHello('JETSKI-AUDIO/1 mic rate=16000\n').ok).toBe(false);
      expect(parseSpeakerHello('JETSKI-AUDIO/1 speaker rate=24000 extra\n').ok).toBe(false);
      expect(parseSpeakerHello('HTTP/1.1 200 OK\n').ok).toBe(false);
    });

    it('formats OK and single-line ERR replies capped at 235 UTF-8 bytes after ERR ', () => {
      expect(dec.decode(encodeMicwireOk())).toBe('JETSKI-AUDIO/1 OK\n');
      expect(dec.decode(encodeMicwireErr('line1\nline2\r\n'))).toBe(
        'JETSKI-AUDIO/1 ERR line1 line2\n',
      );
      const longReason = 'é'.repeat(200); // 400 UTF-8 bytes
      const errBytes = encodeMicwireErr(longReason);
      const errText = dec.decode(errBytes);
      expect(errText.startsWith('JETSKI-AUDIO/1 ERR ')).toBe(true);
      expect(errText.endsWith('\n')).toBe(true);
      const reasonPart = errText.slice('JETSKI-AUDIO/1 ERR '.length, -1);
      expect(enc.encode(reasonPart).byteLength).toBeLessThanOrEqual(MICWIRE_MAX_ERR_REASON_BYTES);
      expect(reasonPart).not.toContain('\uFFFD');
    });

    it('encodes micwire frame length in LITTLE-ENDIAN (opposite of outer big-endian streamID)', () => {
      const pcm = new Uint8Array(0x0102); // 258 bytes
      const frame = encodeMicwireFrame(MICWIRE_FRAME_AUDIO, pcm);
      expect(frame[0]).toBe(0x41); // 'A'
      // Little-endian 0x00000102 -> [0x02, 0x01, 0x00, 0x00]
      expect(Array.from(frame.subarray(1, 5))).toEqual([0x02, 0x01, 0x00, 0x00]);
    });

    it('matches micwire prefix across partial, full, and non-matching chunks', () => {
      expect(matchesMicwirePrefix(enc.encode('JETSKI'))).toBe('partial');
      expect(matchesMicwirePrefix(enc.encode('JETSKI-AUDIO/1 speaker rate=24000\n'))).toBe('match');
      expect(matchesMicwirePrefix(enc.encode('GET / HTTP/1.1'))).toBe('mismatch');
    });

    it('reassembles split and coalesced speaker hello, A PCM (with odd-byte carry), and C clear frames', () => {
      // Build 3 samples of s16le: 16384 (0.5), -16384 (-0.5), 0 (0.0) -> 6 bytes
      const pcmBuf = new ArrayBuffer(6);
      const pcmView = new DataView(pcmBuf);
      pcmView.setInt16(0, 16384, true);
      pcmView.setInt16(2, -16384, true);
      pcmView.setInt16(4, 0, true);
      const pcmBytes = new Uint8Array(pcmBuf);

      // Split the 6 bytes into two odd-sized 'A' frames (3 bytes + 3 bytes) followed by 'C' clear.
      const combined = new Uint8Array([
        ...enc.encode('JETSKI-AUDIO/1 speaker rate=24000\n'),
        ...encodeMicwireFrame(MICWIRE_FRAME_AUDIO, pcmBytes.subarray(0, 3)),
        ...encodeMicwireFrame(MICWIRE_FRAME_AUDIO, pcmBytes.subarray(3, 6)),
        ...encodeMicwireFrame(MICWIRE_FRAME_CLEAR),
      ]);

      // Feed byte-by-byte to prove arbitrary split reassembly.
      const parser = new MicwireSpeakerParser();
      const events = [];
      for (let i = 0; i < combined.byteLength; i++) {
        events.push(...parser.push(combined.subarray(i, i + 1)));
      }

      expect(events.map((e) => e.type)).toEqual(['hello', 'audio', 'audio', 'clear']);
      expect(events[0]).toEqual({ type: 'hello', rate: 24000 });
      const samples1 = (events[1] as { type: 'audio'; samples: Float32Array }).samples;
      const samples2 = (events[2] as { type: 'audio'; samples: Float32Array }).samples;
      expect(Array.from(samples1)).toEqual([0.5]);
      expect(Array.from(samples2)).toEqual([-0.5, 0]);
    });

    it('clears odd-byte carry on C barge-in frames and reports unknown type or > 1 MiB frames', () => {
      const parser = new MicwireSpeakerParser();
      const singleOddByte = new Uint8Array([0x00]);
      const validSample = new Uint8Array([0x00, 0x40]); // +16384 = +0.5
      const events = parser.push(
        new Uint8Array([
          ...enc.encode('JETSKI-AUDIO/1 speaker rate=24000\n'),
          ...encodeMicwireFrame(MICWIRE_FRAME_AUDIO, singleOddByte),
          ...encodeMicwireFrame(MICWIRE_FRAME_CLEAR),
          ...encodeMicwireFrame(MICWIRE_FRAME_AUDIO, validSample),
        ]),
      );
      expect(events.map((e) => e.type)).toEqual(['hello', 'clear', 'audio']);
      expect(Array.from((events[2] as { type: 'audio'; samples: Float32Array }).samples)).toEqual([
        0.5,
      ]);

      // Unknown frame type 'X' (0x58)
      const unknownErr = parser.push(encodeMicwireFrame(0x58, new Uint8Array([1, 2])));
      expect(unknownErr).toEqual([{ type: 'error', reason: 'unknown micwire frame type 0x58' }]);

      // Payload length > 1 MiB
      const oversized = new MicwireSpeakerParser();
      oversized.push(enc.encode('JETSKI-AUDIO/1 speaker rate=24000\n'));
      const badHeader = new Uint8Array(5);
      badHeader[0] = MICWIRE_FRAME_AUDIO;
      new DataView(badHeader.buffer).setUint32(1, MICWIRE_MAX_FRAME_PAYLOAD + 1, true);
      const sizeErr = oversized.push(badHeader);
      expect(sizeErr[0]?.type).toBe('error');
    });

    it('decodes s16le with odd trailing byte carry cleanly', () => {
      const first = decodeS16LeToFloat32(new Uint8Array([0x00, 0x40, 0x00]), null);
      expect(Array.from(first.samples)).toEqual([0.5]);
      expect(first.carryByte).toBe(0x00);

      const second = decodeS16LeToFloat32(new Uint8Array([0xc0]), first.carryByte);
      expect(Array.from(second.samples)).toEqual([-0.5]);
      expect(second.carryByte).toBeNull();
    });
  });
});
