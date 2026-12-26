import { signal, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { liveStepTests, STEP_TESTS_POLL_MS, type LiveStepTests } from './live-step-tests';

describe('liveStepTests', () => {
  const shown = signal<object>({});
  const active = signal(true);
  let answers: ((steps: { id: number; tests: { run: number } | null }[] | undefined) => void)[];
  let fail: (() => void)[];
  let tests: Signal<LiveStepTests>;

  beforeEach(() => {
    vi.useFakeTimers();
    shown.set({});
    active.set(true);
    answers = [];
    fail = [];
    tests = TestBed.runInInjectionContext(() =>
      liveStepTests({
        shown,
        active,
        read: () =>
          new Promise((resolve, reject) => {
            answers.push(resolve);
            fail.push(() => reject(new Error('no answer')));
          }),
      }),
    );
    TestBed.tick();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  const pass = () => vi.advanceTimersByTimeAsync(STEP_TESTS_POLL_MS);
  const answer = async (run: number) => {
    answers.at(-1)!([
      { id: 104, tests: { run } },
      { id: 105, tests: null },
    ]);
    await vi.advanceTimersByTimeAsync(0);
  };

  it('reads the counts every ten seconds, and stops when no step runs', async () => {
    expect(answers).toHaveLength(0);
    await pass();
    await answer(10);
    expect([...tests()]).toEqual([[104, { run: 10 }]]);
    await pass();
    await answer(20);
    expect(tests().get(104)).toEqual({ run: 20 });
    active.set(false);
    TestBed.tick();
    await pass();
    await pass();
    expect(answers).toHaveLength(2);
  });

  it('asks once at a time', async () => {
    await pass();
    await pass();
    expect(answers).toHaveLength(1);
    await answer(10);
    await pass();
    expect(answers).toHaveLength(2);
  });

  it('drops its counts for a newer answer, and those asked for before it', async () => {
    await pass();
    await answer(10);
    await pass();
    shown.set({});
    expect(tests().size).toBe(0);
    await answer(20);
    expect(tests().size).toBe(0);
    await pass();
    await answer(30);
    expect(tests().get(104)).toEqual({ run: 30 });
  });

  it('keeps the counts when a read fails, and reads on', async () => {
    await pass();
    await answer(10);
    await pass();
    fail.at(-1)!();
    await vi.advanceTimersByTimeAsync(0);
    expect(tests().get(104)).toEqual({ run: 10 });
    await pass();
    await answer(20);
    expect(tests().get(104)).toEqual({ run: 20 });
  });
});
