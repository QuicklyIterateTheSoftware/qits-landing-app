import { qitsOperation, type Consumed } from '@qits/angular';
import { listFlakyTests, type ListFlakyTestsResponses } from '../../api/release';

/**
 * What the Flaky tests page reads of `listFlakyTests`: each test with its project, how often it failed,
 * its newest failure (when, in which request, its error lines) and its ticket, null until it is
 * filed.
 */
export const LIST_PROJECT_FLAKY_TESTS = [
  'tests[].projectSlug',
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
  ListFlakyTestsResponses[200],
  typeof LIST_PROJECT_FLAKY_TESTS
>;

/** One flaky test. */
export type FlakyTest = NonNullable<ProjectFlakyTests['tests']>[number];

/**
 * The flaky tests of the projects that `project` names, or of all (qits-4741, qits-5892,
 * `listFlakyTests`, `GET /release/api/flaky-tests`): the tests that passed, failed, and passed
 * again on the commit they failed at, the newest failure first. The qits CLI reads the same.
 */
export const PROJECT_FLAKY_TESTS = qitsOperation({
  provider: 'qits-release-service',
  operationId: 'listFlakyTests',
  method: 'GET',
  call: listFlakyTests,
  consumes: LIST_PROJECT_FLAKY_TESTS,
});
