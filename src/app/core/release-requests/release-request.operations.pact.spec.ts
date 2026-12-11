import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient as provideProjectsClient } from '../../api/projects/client/client.gen';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient as provideReleaseClient } from '../../api/release/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { addGoldenInteraction } from '@qits/angular/testing';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import {
  heldBy,
  projectsGoldenMasters,
  releaseGoldenMasters as masters,
} from '../../../testing/golden-masters';
import { UNBOUND_RELEASE_REQUEST } from './release-request.consumes';
import {
  APPROVAL_ELIGIBILITY,
  APPROVE_RELEASE,
  COMMIT_BUILDS,
  DECLINE_RELEASE,
  MOVE_SOURCE,
  OVERRIDE_UPSTREAM,
  RELEASE_ARTIFACTS,
  RELEASE_COMMITS,
  RELEASE_REQUEST,
  RERUN_AUTOMATION,
  RERUN_PHASE,
  SET_DEPLOY_HOLD,
  SET_SOURCE_PRIORITY,
  WAIVE_AUTOMATIONS,
  WITHDRAW_RELEASE,
} from './release-request.operations';
import {
  decisionParams,
  deployHoldParams,
  moveParams,
  overrideParams,
  priorityParams,
  rerunAutomationParams,
  rerunPhaseParams,
  waiveParams,
  withdrawParams,
} from './release-request-writes';

/**
 * The release request operations' part of qits-landing-app's pact with qits-release-service
 * (`release-request.operations.ts`, qits-3381), plus `listCommitBuilds` on qits-projects-service
 * until qits-ci retires (qits-3382).
 */
const CONSUMER = 'qits-landing-app';
const RELEASE_PROVIDER = 'qits-release-service';
const RELEASE_COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${RELEASE_PROVIDER}.json`);
const PROJECTS_PROVIDER = 'qits-projects-service';
const PROJECTS_COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROJECTS_PROVIDER}.json`);

const STATES = {
  folded: 'a folded release request with two branches',
  approval: 'a release request waiting for approval by a person',
  bump: 'a release request carrying a dependency bump',
  upstreamHeld: 'a release request held by an upstream request',
  failed: 'a mirrored release request whose build failed',
  finalized: 'a project with a finalized release request',
} as const;

const RELEASE_OPERATIONS: readonly OwnedOperation[] = [
  'getReleaseRequestApprovalEligibility',
  'getProjectReleaseRequest',
  'listReleaseRequestCommits',
  'getReleaseRequestArtifacts',
  'setReleaseSourcePriority',
  'setReleaseRequestDeployHold',
  'approveReleaseRequest',
  'declineReleaseRequest',
  'withdrawReleaseRequest',
  'rerunReleasePipelinePhase',
  'rerunReleaseRequestAutomation',
  'waiveReleaseRequestAutomations',
  'overrideReleaseRequestUpstream',
  'moveReleaseRequestSource',
];

/**
 * Owns `listCommitBuilds` in `pacts/qits-landing-app_qits-projects-service.json` and strips the
 * operations that moved to `qits-release-service` (qits-3381).
 */
const PROJECTS_OPERATIONS: readonly OwnedOperation[] = [
  'listCommitBuilds',
  'getReleaseRequestApprovalEligibility',
  'getProjectReleaseRequest',
  'getReleaseRequest',
  'listReleaseRequestCommits',
  'getReleaseRequestArtifacts',
  'setReleaseSourcePriority',
  'setReleaseRequestDeployHold',
  'approveReleaseRequest',
  'declineReleaseRequest',
  'withdrawReleaseRequest',
  'rerunReleasePipelinePhase',
  'rerunReleaseRequestAutomation',
  'waiveReleaseRequestAutomations',
  'overrideReleaseRequestUpstream',
  'moveReleaseRequestSource',
  'listRepositoryReleaseRequests',
  'listReleaseRequestChanges',
  'listReleaseRequestDependencyChanges',
  'getReleaseRequestChangeDiff',
  'getReleaseRequestSubmoduleChanges',
  'getReleaseRequestSubmoduleChangeDiff',
];

const UNBOUND: ReadonlySet<string> = new Set(
  ['request', 'from', 'to'].flatMap((key) =>
    UNBOUND_RELEASE_REQUEST.map((path) => path.replace(/^request\./, `${key}.`)),
  ),
);
const bindable = (consumes: readonly string[]) => consumes.filter((path) => !UNBOUND.has(path));

const GROWING_ARRAYS = [
  'qualityGates',
  'qualityGates[*].checks',
  'participants',
  'items',
  'sourceMoves',
  'approvalRequirements',
  'sources',
];

function openEndedGrowingArrays(pactPath: string): void {
  const pact = JSON.parse(readFileSync(pactPath, 'utf8')) as {
    interactions: {
      response?: {
        matchingRules?: {
          body?: Record<
            string,
            { combine?: string; matchers?: { match?: string; min?: number }[] }
          >;
        };
      };
    }[];
  };
  for (const interaction of pact.interactions) {
    const body = interaction.response?.matchingRules?.body;
    if (!body) continue;
    for (const key of ['request', 'from', 'to']) {
      for (const field of GROWING_ARRAYS) {
        const path = `$.${key}.${field}`;
        if (!body[path]) continue;
        body[path] = { combine: 'AND', matchers: [{ match: 'type' }] };
      }
    }
  }
  writeFileSync(pactPath, `${JSON.stringify(pact, null, 2)}\n`);
}

interface Bound {
  readonly provider: string;
  readonly operationId: string;
  readonly consumes: readonly string[];
}

function atRelease<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideReleaseClient(releaseClient),
    ],
  });
  releaseClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

function atProjects<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideProjectsClient(projectsClient),
    ],
  });
  projectsClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

function recorded(state: string, operationId: string) {
  const op = masters.operation(state, operationId);
  return {
    repoId: op.params['repoId'],
    requestId: op.params['requestId'],
    path: op.path,
    body: (op.body ?? {}) as Record<string, string>,
  };
}

describe('qits-landing-app → qits-release-service pact: one release request', () => {
  let dir = '';
  let pact: PactV4;

  const given = (slug: InteractionSlug, state: string, op: Bound) => {
    if (op.provider !== RELEASE_PROVIDER)
      throw new Error(`${op.operationId} is not ${RELEASE_PROVIDER}'s`);
    return addGoldenInteraction(pact, masters, {
      provider: RELEASE_PROVIDER,
      state,
      operationId: op.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
      consumes: heldBy(masters, state, op.operationId, bindable(op.consumes)),
    });
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'qits-landing-release-pact-'));
    pact = new PactV4({ consumer: CONSUMER, provider: RELEASE_PROVIDER, dir, logLevel: 'warn' });
  });

  afterAll(() => {
    releaseClient.setConfig({ baseUrl: '' });
    try {
      const generated = join(dir, `${CONSUMER}-${RELEASE_PROVIDER}.json`);
      openEndedGrowingArrays(generated);
      assertPactPart(generated, RELEASE_COMMITTED, RELEASE_OPERATIONS, 'QITS_GOLDEN_UPDATE');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('show-release-request: the request, read through its project by its logical id', () =>
    given('show-release-request', STATES.folded, RELEASE_REQUEST).executeTest(async (server) => {
      const { params } = masters.operation(STATES.folded, 'getProjectReleaseRequest');
      const ref = params['qualifiedId'];
      const { data } = await atRelease(server.url, () =>
        RELEASE_REQUEST.fetch({ path: { projectId: params['projectId'], ref } }),
      );
      expect(data?.request?.id).toBe(params['requestId']);
      expect(data?.request?.repoId).toBe(params['repoId']);
      expect(data?.request?.qualifiedId).toBe(ref);
    }));

  it('show-release-request: the commits its fold brought in', () =>
    given('show-release-request', STATES.folded, RELEASE_COMMITS).executeTest(async (server) => {
      const { repoId, requestId } = recorded(STATES.folded, 'listReleaseRequestCommits');
      const { data } = await atRelease(server.url, () =>
        RELEASE_COMMITS.fetch({ path: { repoId, requestId } }),
      );
      expect(Array.isArray(data?.commits)).toBe(true);
    }));

  it('show-release-request: what it published', () =>
    given('show-release-request', STATES.finalized, RELEASE_ARTIFACTS).executeTest(
      async (server) => {
        const { repoId, requestId } = recorded(STATES.finalized, 'getReleaseRequestArtifacts');
        const { data } = await atRelease(server.url, () =>
          RELEASE_ARTIFACTS.fetch({ path: { repoId, requestId } }),
        );
        expect(Array.isArray(data?.artifacts)).toBe(true);
      },
    ));

  it('show-release-request: what the viewer may approve', () =>
    given('show-release-request', STATES.approval, APPROVAL_ELIGIBILITY).executeTest(
      async (server) => {
        const { repoId, requestId } = recorded(
          STATES.approval,
          'getReleaseRequestApprovalEligibility',
        );
        const { data } = await atRelease(server.url, () =>
          APPROVAL_ELIGIBILITY.fetch({ path: { repoId, requestId } }),
        );
        expect(data?.eligibility).toBeTruthy();
      },
    ));

  it('set-release-source-priority: a branch’s priority changes', () =>
    given('set-release-source-priority', STATES.folded, SET_SOURCE_PRIORITY).executeTest(
      async (server) => {
        const { repoId, requestId, body } = recorded(STATES.folded, 'setReleaseSourcePriority');
        const { data } = await atRelease(server.url, () =>
          SET_SOURCE_PRIORITY.fetch(
            priorityParams({ repoId, requestId }, body['branch'], body['priority']),
          ),
        );
        expect(data?.request?.id).toBe(requestId);
      },
    ));

  it('set-release-deploy-hold: a person holds the deploy for approval, saying why', () =>
    given('set-release-deploy-hold', STATES.folded, SET_DEPLOY_HOLD).executeTest(async (server) => {
      const { repoId, requestId, body } = recorded(STATES.folded, 'setReleaseRequestDeployHold');
      const { data } = await atRelease(server.url, () =>
        SET_DEPLOY_HOLD.fetch(deployHoldParams({ repoId, requestId }, true, body['reason'])),
      );
      expect(data?.request?.deployHold).toBe(true);
      expect(data?.request?.deployHoldReason).toBe(body['reason']);
    }));

  it('approve-release-request: a person approves the fold', () =>
    given('approve-release-request', STATES.approval, APPROVE_RELEASE).executeTest(
      async (server) => {
        const { repoId, requestId, body } = recorded(STATES.approval, 'approveReleaseRequest');
        const { data } = await atRelease(server.url, () =>
          APPROVE_RELEASE.fetch(
            decisionParams({ repoId, requestId }, body['mergedSha'], body['note']),
          ),
        );
        expect(data?.request?.approvalState).toBe('APPROVED');
      },
    ));

  it('decline-release-request: a person declines the fold', () =>
    given('decline-release-request', STATES.approval, DECLINE_RELEASE).executeTest(
      async (server) => {
        const { repoId, requestId, body } = recorded(STATES.approval, 'declineReleaseRequest');
        const { data } = await atRelease(server.url, () =>
          DECLINE_RELEASE.fetch(
            decisionParams({ repoId, requestId }, body['mergedSha'], body['note']),
          ),
        );
        expect(data?.request?.approvalState).toBe('DECLINED');
      },
    ));

  it('withdraw-release-request: a person calls the ask off', () =>
    given('withdraw-release-request', STATES.folded, WITHDRAW_RELEASE).executeTest(
      async (server) => {
        const { repoId, requestId, body } = recorded(STATES.folded, 'withdrawReleaseRequest');
        const { data } = await atRelease(server.url, () =>
          WITHDRAW_RELEASE.fetch(withdrawParams({ repoId, requestId }, body['reason'])),
        );
        expect(data?.request?.state).toBe('WITHDRAWN');
      },
    ));

  it('move-release-request-source: a branch moves to the next request', () =>
    given('move-release-request-source', STATES.folded, MOVE_SOURCE).executeTest(async (server) => {
      const { repoId, requestId, body } = recorded(STATES.folded, 'moveReleaseRequestSource');
      const { data: outcome } = await atRelease(server.url, () =>
        MOVE_SOURCE.fetch(moveParams({ repoId, requestId }, body['branch'], body['reason'])),
      );
      expect(outcome?.from?.id).toBe(requestId);
      expect(outcome?.to?.id).toBeTruthy();
      expect(outcome?.to?.id).not.toBe(requestId);
    }));

  it('override-release-upstream: a person lets the request start QA past one upstream', () =>
    given('override-release-upstream', STATES.upstreamHeld, OVERRIDE_UPSTREAM).executeTest(
      async (server) => {
        const { repoId, requestId, body } = recorded(
          STATES.upstreamHeld,
          'overrideReleaseRequestUpstream',
        );
        const { data } = await atRelease(server.url, () =>
          OVERRIDE_UPSTREAM.fetch(
            overrideParams({ repoId, requestId }, body['upstreamRequestId'], body['note']),
          ),
        );
        expect(data?.request?.id).toBe(requestId);
        expect((data?.request?.qualityGates ?? []).length).toBeGreaterThan(0);
      },
    ));

  it('rerun-release-phase: a failed test run runs again', () =>
    given('rerun-release-phase', STATES.failed, RERUN_PHASE).executeTest(async (server) => {
      const { repoId, requestId, path } = recorded(STATES.failed, 'rerunReleasePipelinePhase');
      const phase = /\/pipeline\/([^/]+)\/rerun$/.exec(path)![1];
      const { data } = await atRelease(server.url, () =>
        RERUN_PHASE.fetch(rerunPhaseParams({ repoId, requestId }, phase)),
      );
      expect(data?.request?.id).toBe(requestId);
    }));

  it('rerun-release-automation: a failed automation runs again', () =>
    given('rerun-release-automation', STATES.bump, RERUN_AUTOMATION).executeTest(async (server) => {
      const { repoId, requestId, path } = recorded(STATES.bump, 'rerunReleaseRequestAutomation');
      const kind = /\/automations\/([^/]+)\/runs$/.exec(path)![1];
      const { response } = await atRelease(server.url, () =>
        RERUN_AUTOMATION.fetch(rerunAutomationParams({ repoId, requestId }, kind)),
      );
      expect(response?.status).toBe(202);
    }));

  it('waive-release-automations: a person waives the automations gate for the fold', () =>
    given('waive-release-automations', STATES.bump, WAIVE_AUTOMATIONS).executeTest(
      async (server) => {
        const { repoId, requestId, body } = recorded(STATES.bump, 'waiveReleaseRequestAutomations');
        const { data } = await atRelease(server.url, () =>
          WAIVE_AUTOMATIONS.fetch(
            waiveParams({ repoId, requestId }, body['foldSha'], body['reason']),
          ),
        );
        expect(data?.request?.id).toBe(requestId);
      },
    ));
});

describe('qits-landing-app → qits-projects-service pact: commit builds', () => {
  let dir = '';
  let pact: PactV4;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'qits-landing-commit-builds-pact-'));
    pact = new PactV4({ consumer: CONSUMER, provider: PROJECTS_PROVIDER, dir, logLevel: 'warn' });
  });

  afterAll(() => {
    projectsClient.setConfig({ baseUrl: '' });
    try {
      assertPactPart(
        join(dir, `${CONSUMER}-${PROJECTS_PROVIDER}.json`),
        PROJECTS_COMMITTED,
        PROJECTS_OPERATIONS,
        'QITS_GOLDEN_UPDATE',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  for (const state of [
    'a release request awaiting approval',
    'a refolded release request',
    'a released release request',
    'a released release request that published an image',
    'a release request rejected by its build',
  ]) {
    it(`show-release-request: the CI verdicts on a fold (${state})`, () =>
      addGoldenInteraction(pact, projectsGoldenMasters, {
        provider: PROJECTS_PROVIDER,
        state,
        operationId: COMMIT_BUILDS.operationId,
        trigger: { kind: 'ui', app: CONSUMER, interaction: 'show-release-request' },
        consumes: heldBy(
          projectsGoldenMasters,
          state,
          COMMIT_BUILDS.operationId,
          COMMIT_BUILDS.consumes,
        ),
      }).executeTest(async (server) => {
        const op = projectsGoldenMasters.operation(state, 'listCommitBuilds');
        const { data } = await atProjects(server.url, () =>
          COMMIT_BUILDS.fetch({
            path: { repoId: op.params['repositoryId'], commitHash: op.params['mergedSha'] },
          }),
        );
        expect(Array.isArray(data?.builds)).toBe(true);
      }));
  }
});
