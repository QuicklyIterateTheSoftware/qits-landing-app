/**
 * The tests of a release step's attempt (qits-5228), as qits-release counts them from its log while
 * it runs: `run` holds the failed and the skipped ones, `expected` is a guess of how many it will be
 * (null when there is none, and `run` may end above it), `failedTests` the first 20 names.
 */
export interface StepTests {
  readonly run?: number | null;
  readonly failed?: number | null;
  readonly skipped?: number | null;
  readonly expected?: number | null;
  readonly failedTests?: readonly string[] | null;
}

/** A count as it is shown, and as a tooltip and a screen reader say it. */
export interface TestCount {
  /** `1812 / ~4019`; `1812 tests` where there is nothing to hold it against. */
  readonly count: string;
  /** `2 failed`; `''` for none. */
  readonly failures: string;
  /** `1812 of about 4019 tests ran, 2 failed, 3 skipped`. */
  readonly said: string;
}

const plural = (n: number) => `${n} ${n === 1 ? 'test' : 'tests'}`;

/**
 * How `tests` reads, of a step that is `live` or has ended; null when nothing was counted (an older
 * service names none). An ended step says what it counted, without the guess; so does a running one
 * that ran past it, as a fraction above one says nothing. The numbers are written as the Tests tab
 * writes them, without a separator.
 */
export function testCount(tests: StepTests | null | undefined, live: boolean): TestCount | null {
  if (typeof tests?.run !== 'number') return null;
  const { run } = tests;
  const failed = tests.failed ?? 0;
  const skipped = tests.skipped ?? 0;
  const expected = live && tests.expected && tests.expected >= run ? tests.expected : 0;
  const failures = failed > 0 ? `${failed} failed` : '';
  return {
    count: expected ? `${run} / ~${expected}` : plural(run),
    failures,
    said: [
      expected
        ? `${run} of about ${plural(expected)} ran`
        : `${plural(run)} ran${live ? ' so far' : ''}`,
      failures,
      skipped > 0 ? `${skipped} skipped` : '',
    ]
      .filter(Boolean)
      .join(', '),
  };
}

/** The failed tests an answer names, and how many it does not. */
export function failedTests(tests: StepTests | null | undefined): {
  readonly names: readonly string[];
  readonly more: number;
} {
  const names = tests?.failedTests ?? [];
  return { names, more: Math.max(0, (tests?.failed ?? 0) - names.length) };
}

/** The phases whose steps may run tests: the only ones qits-release counts. */
const TEST_PHASES: ReadonlySet<string> = new Set(['build', 'automation']);

/** Whether `step` runs now and has a count, or may get one. */
export function countsTests(step: {
  readonly state?: string | null;
  readonly phase?: string | null;
}): boolean {
  return step.state === 'RUNNING' && TEST_PHASES.has((step.phase ?? '').toLowerCase());
}

/** Whether the step a request runs now (its `placement`) has a count, or may get one. */
export function placementCountsTests(
  placement:
    | {
        readonly stepRunId?: number | null;
        readonly phase?: string | null;
        readonly wait?: string | null;
      }
    | null
    | undefined,
): boolean {
  return (
    !!placement?.stepRunId &&
    !placement.wait &&
    countsTests({ state: 'RUNNING', phase: placement.phase })
  );
}
