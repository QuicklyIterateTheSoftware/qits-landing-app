import { qitsOperation } from '@qits/angular';
import {
  getReleaseRequestChangedCoverage,
  getReleaseRequestTest,
  getReleaseRequestTestReport,
  listReleaseRequestTests,
} from '../../api/release';
import {
  GET_CHANGED_COVERAGE,
  GET_REPORT_TEST,
  GET_TEST_REPORT,
  LIST_REPORT_TESTS,
  REPORT_TEST_REFUSAL,
} from './test-report.consumes';

/**
 * qits-release's reads of a release request's full test report (qits-5225), for the request page's
 * Tests tab (qits-5226) and the coverage on its Reports tab (qits-5227). `test-report.operations.pact.spec.ts` binds each.
 */

/** The report's commit and numbers, and the newest released version's to compare with. */
export const TEST_REPORT = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestTestReport',
  method: 'GET',
  call: getReleaseRequestTestReport,
  consumes: GET_TEST_REPORT,
});

/** Every test of the report, the failed ones first, without the long texts. */
export const REPORT_TESTS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listReleaseRequestTests',
  method: 'GET',
  call: listReleaseRequestTests,
  consumes: LIST_REPORT_TESTS,
});

/** One test with its message, stack and output, by its position in the report `stepRunId` names. */
export const REPORT_TEST = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestTest',
  method: 'GET',
  call: getReleaseRequestTest,
  consumes: GET_REPORT_TEST,
  errorConsumes: REPORT_TEST_REFUSAL,
});

/**
 * The changed lines of the report's commit that no test ran (qits-5227). The service works them out
 * at each read, which may take seconds.
 */
export const CHANGED_COVERAGE = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'getReleaseRequestChangedCoverage',
  method: 'GET',
  call: getReleaseRequestChangedCoverage,
  consumes: GET_CHANGED_COVERAGE,
});
