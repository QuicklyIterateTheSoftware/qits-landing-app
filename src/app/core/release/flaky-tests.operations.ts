import { qitsOperation, type Consumed } from '@qits/angular';
import { listProjectFlakyTests, type ListProjectFlakyTestsResponses } from '../../api/release';

/**
 * What the Flaky tests page reads of `listProjectFlakyTests`: each test with how often it failed,
 * its newest failure (when, in which request, its error lines) and its ticket, null until it is
 * filed.
 */
export const LIST_PROJECT_FLAKY_TESTS = [
  'tests[].repoName',
  'tests[].name',
  'tests[].failures',
  'tests[].lastFailedAt',
  'tests[].requestQualifiedId',
  'tests[].lines',
  'tests[].ticket',
] as const;

/** The project's flaky tests, cut to what the page reads. */
export type ProjectFlakyTests = Consumed<
  ListProjectFlakyTestsResponses[200],
  typeof LIST_PROJECT_FLAKY_TESTS
>;

/** One flaky test. */
export type FlakyTest = NonNullable<ProjectFlakyTests['tests']>[number];

/**
 * The project's flaky tests (qits-4741, `listProjectFlakyTests`,
 * `GET /release/api/projects/{projectId}/flaky-tests`): the tests that passed, failed, and passed
 * again on the commit they failed at, the newest failure first. The qits CLI reads the same.
 */
export const PROJECT_FLAKY_TESTS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listProjectFlakyTests',
  method: 'GET',
  call: listProjectFlakyTests,
  consumes: LIST_PROJECT_FLAKY_TESTS,
});
