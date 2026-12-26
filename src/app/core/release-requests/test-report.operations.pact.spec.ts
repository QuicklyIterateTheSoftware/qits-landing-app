import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { addGoldenInteraction } from '@qits/angular/testing';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import { assertPactPart } from '../../../testing/pact-part';
import { heldBy, releaseGoldenMasters as masters } from '../../../testing/golden-masters';
import type { InteractionSlug } from '../../interactions';
import { CHANGED_COVERAGE, REPORT_TEST, REPORT_TESTS, TEST_REPORT } from './test-report.operations';

/**
 * The Tests tab's and the Reports tab's (qits-5227) part of `pacts/qits-landing-app_qits-release-service.json` (qits-5226,
 * `test-report.operations.ts`; `assertPactPart`), from qits-release's recordings: a report with its
 * tests and one test whole, an outdated one and the refusal of a test after the report was replaced,
 * a pruned one, and a request that never had one.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS = [
  TEST_REPORT.operationId,
  REPORT_TESTS.operationId,
  REPORT_TEST.operationId,
  CHANGED_COVERAGE.operationId,
];

const REPORTED = 'a release request with a test report';
const OUTDATED = 'a release request whose newer test report is outdated';
const PRUNED = 'a release request whose test report was pruned';
const NONE = 'a release request without a test report';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-test-report-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** The interaction for `op` in `state`, binding `consumes` of its answer. */
const given = (
  op: { provider: string; operationId: string; consumes: readonly string[] },
  state: string,
  slug: InteractionSlug,
  consumes: readonly string[] = op.consumes,
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes,
  });
};

/** Runs `call` with the client pointed at the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(releaseClient),
    ],
  });
  releaseClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

/** `state`'s request, as its call names it. */
const path = (state: string, operationId: string) => {
  const { params } = masters.operation(state, operationId);
  return { repoId: params['repoId'], requestId: params['requestId'] };
};

describe('qits-landing-app → qits-release-service pact: test report', () => {
  afterAll(() => {
    releaseClient.setConfig({ baseUrl: '' });
    try {
      assertPactPart(
        join(dir, `${CONSUMER}-${PROVIDER}.json`),
        COMMITTED,
        OPERATIONS,
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    [REPORTED, { outdated: false, pruned: false }],
    [OUTDATED, { outdated: true, pruned: false }],
    [PRUNED, { outdated: false, pruned: true }],
    [NONE, undefined],
  ])('show-release-request-tests: the Tests tab reads %s', (state, expected) =>
    given(
      TEST_REPORT,
      state,
      'show-release-request-tests',
      expected ? TEST_REPORT.consumes : ['sha', 'report', 'released'],
    ).executeTest(async (server) => {
      const { data } = await at(server.url, () =>
        TEST_REPORT.fetch({ path: path(state, TEST_REPORT.operationId) }),
      );
      const report = data?.report;
      expect(report && { outdated: report.outdated, pruned: !!report.prunedAt }).toEqual(
        expected ?? null,
      );
      expect(!!data?.released).toBe(!!expected);
    }),
  );

  it.each([
    [REPORTED, 'UNCOVERED'],
    [OUTDATED, 'UNCOVERED'],
    [PRUNED, 'PRUNED'],
    [NONE, 'NO_REPORT'],
    ['a release request whose changed lines a test ran', 'NOTHING_UNCOVERED'],
    ['a release request whose changed lines are compared in part', 'INCOMPLETE'],
    ['a release request whose test report has no coverage', 'NO_COVERAGE'],
  ])('show-release-request-coverage: the Reports tab reads the changed lines of %s', (state, is) =>
    given(
      CHANGED_COVERAGE,
      state,
      'show-release-request-coverage',
      heldBy(masters, state, CHANGED_COVERAGE.operationId, CHANGED_COVERAGE.consumes),
    ).executeTest(async (server) => {
      const { data } = await at(server.url, () =>
        CHANGED_COVERAGE.fetch({ path: path(state, CHANGED_COVERAGE.operationId) }),
      );
      expect(data?.state).toBe(is);
    }),
  );

  it.each([REPORTED, OUTDATED])(
    'show-release-request-tests: the Tests tab lists the tests of %s',
    (state) =>
      given(REPORT_TESTS, state, 'show-release-request-tests').executeTest(async (server) => {
        const { data } = await at(server.url, () =>
          REPORT_TESTS.fetch({ path: path(state, REPORT_TESTS.operationId) }),
        );
        expect(data?.report?.stepRunId).toBe(105);
        expect(data?.tests).toHaveLength(4);
        expect(data?.tests?.[0].position).toBeDefined();
      }),
  );

  const test = (state: string) => ({
    path: { ...path(state, REPORT_TEST.operationId), position: 3 },
    query: {
      stepRunId: Number(masters.operation(state, REPORT_TEST.operationId).params['stepRunId']),
    },
  });

  it('show-release-request-test: an open test shows its message, stack and output', () =>
    given(REPORT_TEST, REPORTED, 'show-release-request-test').executeTest(async (server) => {
      const { data } = await at(server.url, () => REPORT_TEST.fetch(test(REPORTED)));
      expect(data).toMatchObject({
        name: 'shows <b>12:00</b>',
        message: 'Error: expected 12:00\nreceived 11:59',
        stack: 'at src/app/clock.spec.ts:12:5',
        output: 'rendered',
      });
    }));

  it.each([
    [OUTDATED, 409, 'TEST_REPORT_REPLACED'],
    [PRUNED, 410, 'TEST_REPORT_PRUNED'],
    [NONE, 404, 'NO_SUCH_TEST'],
  ])('show-release-request-test: a test of %s is refused', (state, status, code) =>
    given(REPORT_TEST, state, 'show-release-request-test', REPORT_TEST.errorConsumes).executeTest(
      async (server) => {
        const { error, response } = await at(server.url, () => REPORT_TEST.fetch(test(state)));
        expect(response?.status).toBe(status);
        expect(error).toMatchObject({ code });
      },
    ),
  );
});
