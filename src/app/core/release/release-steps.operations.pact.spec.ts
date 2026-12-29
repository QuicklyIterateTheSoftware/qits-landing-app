import { mergedDoors } from '../../../testing/merged-doors';
import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { addGoldenInteraction } from '@qits/angular/testing';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient } from '../../api/release/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { heldBy, releaseGoldenMasters } from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import {
  CANCEL_RELEASE_STEP,
  PROJECT_RELEASE_STEP,
  PROJECT_RELEASE_STEPS,
  RELEASE_STEP_LOG,
  RERUN_RELEASE_STEP,
} from './release-steps.operations';

const masters = mergedDoors(releaseGoldenMasters);

/**
 * The Builds pages' part of qits-landing-app's pact with qits-release-service (qits-3953): the
 * project's step runs, one step, its log, Cancel and Rerun, each from qits-release's golden masters.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-release-service';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);
const OPERATIONS: readonly OwnedOperation[] = [
  'listReleaseSteps',
  'getReleaseStep',
  'getReleaseRequestStepLog',
  'cancelReleaseRequestStep',
  'rerunReleaseRequestStep',
];

/** Steps running, next (waiting for memory) and waiting, and the newest finished. */
const STEPS = 'a project with steps running, next and waiting';
/** A request whose build failed: its step's stored log, a refused cancel and a rerun. */
const FAILED = 'a mirrored release request whose build failed';
/** Step 104 runs and counted a part of its tests; two of them failed; or none can guess the total. */
const COUNTED = 'a release request whose running build step counted a part of its tests';
const COUNTED_FAILED = 'a release request whose running build step counted failed tests';
const COUNTED_FIRST =
  'a release request whose running build step counts the tests of its repository for the first time';
/** No such request or step: a 404. */
const MISSING = 'no release request with the given id';

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-release-steps-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

const given = (
  slug: InteractionSlug,
  state: string,
  op: {
    readonly provider: string;
    readonly operationId: string;
    readonly consumes: readonly string[];
  },
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is not ${PROVIDER}'s`);
  const status = masters.operation(state, op.operationId).status ?? 200;
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
    consumes: status < 300 ? heldBy(masters, state, op.operationId, op.consumes) : [],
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

/** The recorded call's path params. */
const params = (state: string, operationId: string) => masters.operation(state, operationId).params;

/** The recorded call's step run id: its param, else the number its path names. */
function stepRunIdOf(state: string, operationId: string): number {
  const op = masters.operation(state, operationId);
  const named = op.params['stepRunId'] ?? /\/steps\/(\d+)/.exec(op.path)?.[1];
  return Number(named);
}

describe('qits-landing-app → qits-release-service pact: the Builds pages', () => {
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

  it('show-project-builds: the steps in the order they run, with their places and counts', () =>
    given('show-project-builds', STEPS, PROJECT_RELEASE_STEPS).executeTest(async (server) => {
      const { projectId } = params(STEPS, 'listReleaseSteps');
      const { data, error } = await at(server.url, () =>
        PROJECT_RELEASE_STEPS.fetch({ query: { project: [projectId] } }),
      );
      expect(error).toBeUndefined();
      const groups = (data?.steps ?? []).map((step) => step.queue?.group);
      // Kept as answered: running, next, waiting, then finished.
      expect(groups.indexOf('RUNNING')).toBe(0);
      expect(groups.lastIndexOf('RUNNING')).toBeLessThan(groups.indexOf('NEXT'));
      expect(groups.lastIndexOf('NEXT')).toBeLessThan(groups.indexOf('WAITING'));
      expect(groups.lastIndexOf('WAITING')).toBeLessThan(groups.indexOf('FINISHED'));
      expect(data?.steps?.find((step) => step.queue?.group === 'NEXT')?.queue?.reason).toContain(
        'MB free',
      );
      expect(data?.counts?.running).toBe(1);
      const places = new Set((data?.steps ?? []).map((step) => step.place));
      expect(places).toEqual(new Set(['PREPARER', 'CONTAINER']));
    }));

  it('show-release-step: one step, its place in the queue and its facts', () =>
    given('show-release-step', STEPS, PROJECT_RELEASE_STEP).executeTest(async (server) => {
      const { projectId } = params(STEPS, 'getReleaseStep');
      const stepRunId = stepRunIdOf(STEPS, 'getReleaseStep');
      const { data, error } = await at(server.url, () =>
        PROJECT_RELEASE_STEP.fetch({ path: { stepRunId } }),
      );
      expect(error).toBeUndefined();
      expect(data?.step?.id).toBe(stepRunId);
      expect(data?.step?.queue?.group).toBe('NEXT');
    }));

  it('show-project-builds: a running step with the tests it ran so far (qits-5228)', () =>
    given('show-project-builds', COUNTED, PROJECT_RELEASE_STEPS).executeTest(async (server) => {
      const { projectId } = params(COUNTED, 'listReleaseSteps');
      const { data, error } = await at(server.url, () =>
        PROJECT_RELEASE_STEPS.fetch({ query: { project: [projectId] } }),
      );
      expect(error).toBeUndefined();
      expect(data?.steps?.find((step) => step.tests)?.tests?.run).toBeGreaterThan(0);
    }));

  // Its count against a guess with the failed tests' names, and one nobody can guess the total of.
  for (const state of [COUNTED_FAILED, COUNTED_FIRST]) {
    it(`show-release-step: the tests it ran, in "${state}" (qits-5228)`, () =>
      given('show-release-step', state, PROJECT_RELEASE_STEP).executeTest(async (server) => {
        const { projectId } = params(state, 'getReleaseStep');
        const stepRunId = stepRunIdOf(state, 'getReleaseStep');
        const { data, error } = await at(server.url, () =>
          PROJECT_RELEASE_STEP.fetch({ path: { stepRunId } }),
        );
        expect(error).toBeUndefined();
        expect(data?.step?.tests?.run).toBeGreaterThan(0);
        expect(data?.step?.tests?.failedTests).toHaveLength(data?.step?.tests?.failed ?? -1);
        expect(data?.step?.tests?.expected === null).toBe(state === COUNTED_FIRST);
      }));
  }

  it('show-release-step: a step of no request of the project is a 404', () =>
    given('show-release-step', MISSING, PROJECT_RELEASE_STEP).executeTest(async (server) => {
      const { projectId } = params(MISSING, 'getReleaseStep');
      const stepRunId = stepRunIdOf(MISSING, 'getReleaseStep');
      const { response } = await at(server.url, () =>
        PROJECT_RELEASE_STEP.fetch({ path: { stepRunId } }),
      );
      expect(response?.status).toBe(404);
    }));

  it('show-release-step-log: the tail kept when the step failed', () =>
    given('show-release-step-log', FAILED, RELEASE_STEP_LOG).executeTest(async (server) => {
      const { repoId, requestId } = params(FAILED, 'getReleaseRequestStepLog');
      const stepRunId = stepRunIdOf(FAILED, 'getReleaseRequestStepLog');
      const { data, error } = await at(server.url, () =>
        RELEASE_STEP_LOG.fetch({ path: { repoId, requestId, stepRunId } }),
      );
      expect(error).toBeUndefined();
      expect(data?.source).toBe('STORED');
      expect(data?.text).toBeTruthy();
    }));

  it('cancel-release-step: a person stops a live step, saying why', () =>
    given('cancel-release-step', STEPS, CANCEL_RELEASE_STEP).executeTest(async (server) => {
      const op = masters.operation(STEPS, 'cancelReleaseRequestStep');
      const { repoId, requestId } = op.params;
      const stepRunId = stepRunIdOf(STEPS, 'cancelReleaseRequestStep');
      const reason = (op.body as { reason: string }).reason;
      const { data, error } = await at(server.url, () =>
        CANCEL_RELEASE_STEP.fetch({ path: { repoId, requestId, stepRunId }, body: { reason } }),
      );
      expect(error).toBeUndefined();
      expect(data?.step?.state).toBe('FAILED');
      expect(data?.step?.failure).toBe('CANCELLED');
    }));

  it('cancel-release-step: a step that ended is refused with a 409', () =>
    given('cancel-release-step', FAILED, CANCEL_RELEASE_STEP).executeTest(async (server) => {
      const op = masters.operation(FAILED, 'cancelReleaseRequestStep');
      const { repoId, requestId } = op.params;
      const stepRunId = stepRunIdOf(FAILED, 'cancelReleaseRequestStep');
      const body = (op.body ?? {}) as { reason?: string };
      const { response } = await at(server.url, () =>
        CANCEL_RELEASE_STEP.fetch({ path: { repoId, requestId, stepRunId }, body }),
      );
      expect(response?.status).toBe(409);
    }));

  it('rerun-release-step: an ended step’s pipeline runs again', () =>
    given('rerun-release-step', FAILED, RERUN_RELEASE_STEP).executeTest(async (server) => {
      const { repoId, requestId } = params(FAILED, 'rerunReleaseRequestStep');
      const stepRunId = stepRunIdOf(FAILED, 'rerunReleaseRequestStep');
      const { data, error } = await at(server.url, () =>
        RERUN_RELEASE_STEP.fetch({ path: { repoId, requestId, stepRunId } }),
      );
      expect(error).toBeUndefined();
      expect(data?.scope).toBe('QA');
      expect(data?.step?.id).toBe(stepRunId);
    }));
});
