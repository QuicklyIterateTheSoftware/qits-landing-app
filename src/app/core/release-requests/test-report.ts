import { elapsed, percentText, pointsDelta } from '$core/reports/reports';
import type { ReleaseRequest } from './release-request.consumes';
import type { ListedTest, TestNumbers, TestReportAnswer } from './test-report.consumes';

/** The test report's rules (qits-5226, qits-5227), over what qits-release answers. */

/**
 * A test as an address names it: its suite and name, and which of the tests of one name it is (from
 * 1). Its position counts anew in every report, so it names no test.
 */
export interface TestRef {
  readonly suite: string;
  readonly name: string;
  readonly nth: number;
}

/** One test of the list as it is shown. */
export interface TestRow extends TestRef {
  readonly key: string;
  readonly position: number;
  readonly status: string;
  readonly durationMs: number;
  /** The first line of why it failed or was skipped; `''` for none. */
  readonly message: string;
  /** What the search looks in: suite and name, in lower case. */
  readonly text: string;
}

/** Which tests a list shows; the failed ones include the errors, as the numbers count them. */
export type TestFilter = 'all' | 'failed' | 'skipped' | 'passed';

/** What `ref` is told apart by. */
export const testKey = ({ suite, name, nth }: TestRef): string => `${suite}\n${name}\n${nth}`;

/** The tests in the order they came, each named; tests of one name are counted by position. */
export function testRows(tests: readonly ListedTest[] | null | undefined): readonly TestRow[] {
  const seen = new Map<string, number>();
  const nths = new Map<ListedTest, number>();
  for (const test of [...(tests ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))) {
    const named = `${test.suite}\n${test.name}`;
    const nth = (seen.get(named) ?? 0) + 1;
    seen.set(named, nth);
    nths.set(test, nth);
  }
  return (tests ?? []).map((test) => {
    const ref = { suite: test.suite ?? '', name: test.name ?? '', nth: nths.get(test) ?? 1 };
    return {
      ...ref,
      key: testKey(ref),
      position: test.position ?? 0,
      status: test.status ?? '',
      durationMs: test.durationMs ?? 0,
      message: test.message ?? '',
      text: `${ref.suite}\n${ref.name}`.toLowerCase(),
    };
  });
}

/** Whether a test of `status` failed: `failed` or `error`. */
export const hasFailed = (status: string): boolean => status === 'failed' || status === 'error';

/** The tests of `filter` with `search` in their suite or name; the one open stays among them. */
export function filterTests(
  rows: readonly TestRow[],
  filter: TestFilter,
  search: string,
  open: string | undefined,
): readonly TestRow[] {
  const text = search.trim().toLowerCase();
  if (filter === 'all' && !text) return rows;
  return rows.filter(
    (row) =>
      row.key === open ||
      ((filter === 'all' ||
        (filter === 'failed' ? hasFailed(row.status) : row.status === filter)) &&
        row.text.includes(text)),
  );
}

/** One suite's totals. */
export interface SuiteTotals {
  readonly suite: string;
  readonly tests: number;
  readonly failed: number;
  readonly skipped: number;
  readonly durationMs: number;
}

/** The totals per suite: the ones with the most failures first, then the longest. */
export function suiteTotals(rows: readonly TestRow[]): readonly SuiteTotals[] {
  const suites = new Map<string, { -readonly [K in keyof SuiteTotals]: SuiteTotals[K] }>();
  for (const { suite, status, durationMs } of rows) {
    let totals = suites.get(suite);
    if (!totals) {
      totals = { suite, tests: 0, failed: 0, skipped: 0, durationMs: 0 };
      suites.set(suite, totals);
    }
    totals.tests++;
    totals.durationMs += durationMs;
    if (hasFailed(status)) totals.failed++;
    else if (status === 'skipped') totals.skipped++;
  }
  return [...suites.values()].sort(
    (a, b) =>
      b.failed - a.failed || b.durationMs - a.durationMs || a.suite.localeCompare(b.suite, 'en'),
  );
}

/** How long tests took: `50 ms`, `4.4 s`, `2 min 5 s`. */
export const testTime = (ms: number): string => (ms < 1000 ? `${Math.round(ms)} ms` : elapsed(ms));

/** `now` against `before`, with its sign: `+2`, `−0.4 s`, `±0`. */
export function change(
  now: number,
  before: number,
  text: (n: number) => string = (n) => `${n}`,
): string {
  if (now === before) return '±0';
  return `${now > before ? '+' : '−'}${text(Math.abs(now - before))}`;
}

/** One figure of a report: its value, and its change where there is a report to compare with. */
export interface TestFigure {
  readonly label: string;
  readonly value: string;
  readonly change?: string;
  /** Whether the change is for the worse or the better; neither when it says nothing by itself. */
  readonly tone?: 'worse' | 'better';
}

/** The released report `answer` is compared with; none when it is `request`'s own release. */
export function comparedReport(
  answer: TestReportAnswer | undefined,
  request: string | null | undefined,
): TestReportAnswer['released'] {
  const released = answer?.released;
  return released && released.request !== request ? released : null;
}

/** Why {@link comparedReport} found none, as a sentence. */
export const nothingToCompare = (answer: TestReportAnswer | undefined): string =>
  answer?.released
    ? 'This request is the newest released version, so there is no other to compare with.'
    : 'No released version has a test report to compare with.';

/**
 * How many of the measured lines a test ran, in percent; undefined when none was measured. Rounding
 * never says 100 while a line is left, nor 0 while one ran.
 */
export function coveragePercent(numbers: TestNumbers | null | undefined): number | undefined {
  if (!numbers?.lines) return undefined;
  const covered = numbers.covered ?? 0;
  const percent = (covered / numbers.lines) * 100;
  if (covered >= numbers.lines || !covered) return percent;
  return Math.min(99.9, Math.max(0.1, percent));
}

/** The coverage, with its change in points against `before` where both were measured. */
export function coverageFigure(
  numbers: TestNumbers,
  before: TestNumbers | null | undefined,
): TestFigure {
  const label = 'Coverage';
  const [now, was] = [coveragePercent(numbers), coveragePercent(before)];
  if (now === undefined) return { label, value: 'Not measured' };
  const value = percentText(now);
  if (was === undefined) return { label, value };
  const points = pointsDelta(now - was);
  const tone = points.startsWith('+') ? 'better' : points.startsWith('−') ? 'worse' : undefined;
  return { label, value, change: `${points} points`, tone };
}

/** The report's figures, each with its change against `before`. */
export function testFigures(
  numbers: TestNumbers,
  before: TestNumbers | null | undefined,
): readonly TestFigure[] {
  const figure = (
    label: string,
    key: keyof TestNumbers,
    text?: (n: number) => string,
  ): TestFigure => {
    const now = numbers[key] ?? 0;
    const value = text ? text(now) : `${now}`;
    if (!before) return { label, value };
    const was = before[key] ?? 0;
    const tone = key !== 'failed' || now === was ? undefined : now > was ? 'worse' : 'better';
    return { label, value, change: change(now, was, text), tone };
  };
  return [
    figure('Tests', 'tests'),
    figure('Failed', 'failed'),
    figure('Skipped', 'skipped'),
    figure('Test time', 'durationMs', testTime),
    coverageFigure(numbers, before),
  ];
}

/**
 * The step that made the request's build red, with what the request says of it; undefined while the
 * build is not red.
 */
export function failedBuildStep(
  request: Pick<ReleaseRequest, 'pipeline' | 'buildVerdict'>,
): { stepRunId: number; detail: string } | undefined {
  const stepRunId = request.buildVerdict?.state === 'RED' ? request.buildVerdict.stepRunId : null;
  const qa = request.pipeline?.phases?.find(({ phase }) => phase === 'QA');
  return typeof stepRunId === 'number' ? { stepRunId, detail: qa?.detail ?? '' } : undefined;
}

/** Whether the request's build runs now, so a report is on its way. */
export function buildRuns(request: Pick<ReleaseRequest, 'pipeline' | 'buildVerdict'>): boolean {
  return (
    request.buildVerdict?.state === 'RUNNING' ||
    !!request.pipeline?.phases?.some(({ phase, state }) => phase === 'QA' && state === 'RUNNING')
  );
}
