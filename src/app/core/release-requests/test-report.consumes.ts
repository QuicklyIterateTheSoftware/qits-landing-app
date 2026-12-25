import type { Consumed } from '@qits/angular';
import type {
  GetReleaseRequestTestReportResponses,
  GetReleaseRequestTestResponses,
  ListReleaseRequestTestsResponses,
} from '../../api/release';

/**
 * What the Tests tab reads of a release request's full test report (qits-5226).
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
  'released.request',
  'released.version',
  'released.numbers.tests',
  'released.numbers.failed',
  'released.numbers.skipped',
  'released.numbers.durationMs',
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
