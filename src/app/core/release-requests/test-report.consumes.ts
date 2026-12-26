import type { Consumed } from '@qits/angular';
import type {
  GetReleaseRequestChangedCoverageResponses,
  GetReleaseRequestTestReportResponses,
  GetReleaseRequestTestResponses,
  ListReleaseRequestTestsResponses,
} from '../../api/release';

/**
 * What the Tests tab (qits-5226) and the Reports tab's coverage (qits-5227) read of a release
 * request's full test report.
 * `test-report.operations.ts` declares each list as `consumes`, and
 * `test-report.operations.pact.spec.ts` binds exactly these fields.
 */

/**
 * `TEST_REPORT` (`getReleaseRequestTestReport`): the report's commit and numbers, and those of the
 * newest released version. `report` is null while the request never had one, `released` while no
 * released version has one.
 */
export const GET_TEST_REPORT = [
  'sha',
  'report.sha',
  'report.outdated',
  'report.storedAt',
  'report.stepRunId',
  'report.prunedAt',
  'report.warnings',
  'report.numbers.tests',
  'report.numbers.failed',
  'report.numbers.skipped',
  'report.numbers.durationMs',
  'report.numbers.lines',
  'report.numbers.covered',
  'released.request',
  'released.version',
  'released.numbers.tests',
  'released.numbers.failed',
  'released.numbers.skipped',
  'released.numbers.durationMs',
  'released.numbers.lines',
  'released.numbers.covered',
] as const;

/** `REPORT_TESTS` (`listReleaseRequestTests`): every test, and the report they are of. */
export const LIST_REPORT_TESTS = [
  'report.stepRunId',
  'tests[].position',
  'tests[].suite',
  'tests[].name',
  'tests[].status',
  'tests[].durationMs',
  'tests[].message',
] as const;

/** `REPORT_TEST` (`getReleaseRequestTest`): one test with its long texts. */
export const GET_REPORT_TEST = ['suite', 'name', 'file', 'message', 'stack', 'output'] as const;

/** `REPORT_TEST`'s refusal: the report was replaced or pruned, or has no such test. */
export const REPORT_TEST_REFUSAL = ['code'] as const;

/**
 * `CHANGED_COVERAGE` (`getReleaseRequestChangedCoverage`, qits-5227): the lines the report's commit
 * changed against `base` that no test ran, in that commit's line numbers. `leftOut` names the files
 * that were not compared.
 */
export const GET_CHANGED_COVERAGE = [
  'report.sha',
  'report.outdated',
  'report.stepRunId',
  'state',
  'base',
  'baseTag',
  'changedFiles',
  'measuredFiles',
  'files[].path',
  'files[].uncovered',
  'leftOut[].path',
  'leftOut[].reason',
] as const;

/** A request's test report. */
export type TestReportAnswer = Consumed<
  GetReleaseRequestTestReportResponses[200],
  typeof GET_TEST_REPORT
>;

/** Counts and the test time of a report. */
export type TestNumbers = NonNullable<NonNullable<TestReportAnswer['report']>['numbers']>;

/** One test of the list. */
export type ListedTest = NonNullable<
  Consumed<ListReleaseRequestTestsResponses[200], typeof LIST_REPORT_TESTS>['tests']
>[number];

/** One test, whole. */
export type ReportTest = Consumed<GetReleaseRequestTestResponses[200], typeof GET_REPORT_TEST>;

/** The changed lines no test ran. */
export type ChangedCoverage = Consumed<
  GetReleaseRequestChangedCoverageResponses[200],
  typeof GET_CHANGED_COVERAGE
>;
