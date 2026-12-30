import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { REREAD_FOR_STREAM_MS, rereadForStream } from './reread-for-stream';

describe('rereadForStream (nodes-153)', () => {
  /** The stream's newest row: when it came, and what the read lacks of it. */
  const row = signal<{ at: number; lacks: string } | undefined>(undefined);
  let reads: number[];
  let start: number;

  beforeEach(() => {
    vi.useFakeTimers();
    start = Date.now();
    reads = [];
    row.set({ at: 0, lacks: '' });
    TestBed.runInInjectionContext(() =>
      rereadForStream(
        { reload: () => reads.push(Date.now() - start) } as unknown as Parameters<
          typeof rereadForStream
        >[0],
        () => row() !== undefined,
        () => row()!.lacks,
      ),
    );
    TestBed.tick();
  });
  afterEach(() => vi.useRealTimers());

  /** A row each second for `seconds`, all lacking the same. */
  const rows = async (lacks: string, seconds: number) => {
    for (let n = 0; n < seconds; n++) {
      row.set({ at: Date.now(), lacks });
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(1_000);
    }
  };

  it('reads three times for the same, while rows keep coming, and then no more', async () => {
    await rows('a:1', 600);
    const [first, second, third] = REREAD_FOR_STREAM_MS;
    expect(reads).toEqual([first, first + second, first + second + third]);
  });

  it('reads no more once the read has it, and again for something else', async () => {
    await rows('a:1', 3);
    await rows('', 100);
    expect(reads).toEqual([2_000]);
    await rows('a:2', 3);
    expect(reads).toEqual([2_000, 105_000]);
  });

  it('does not start over when the same comes and goes', async () => {
    for (let n = 0; n < 60; n++) {
      await rows('a:1', 70);
      await rows('', 1);
    }
    expect(reads).toHaveLength(3);
  });

  it('reads once when the stream is lost', async () => {
    row.set(undefined);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(reads).toEqual([0]);
  });
});
