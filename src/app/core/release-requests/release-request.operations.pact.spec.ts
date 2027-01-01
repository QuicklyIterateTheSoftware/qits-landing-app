import { mergedDoors } from '../../../testing/merged-doors';
import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient as provideReleaseClient } from '../../api/release/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { NOTHING } from '@qits/angular';
import { addGoldenInteraction, exampleBody } from '@qits/angular/testing';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import { heldBy, releaseGoldenMasters } from '../../../testing/golden-masters';
import { foldFolderNote } from './release-builds';
import {
  APPROVAL_ELIGIBILITY,
  APPROVE_RELEASE,
  DECLINE_RELEASE,
  MOVE_SOURCE,
  OVERRIDE_UPSTREAM,
  RELEASE_ARTIFACTS,
  RELEASE_AUTOMATIONS,
  RELEASE_BUILDS,
  RELEASE_COMMITS,
  RELEASE_REQUEST,
  RERUN_AUTOMATION,
  RELOCATE_RELEASE,
  RERUN_PHASE,
  REVOKE_RELEASE_APPROVAL,
  SET_DEPLOY_HOLD,
  SET_SOURCE_PRIORITY,
  WAIVE_AUTOMATIONS,
  WITHDRAW_RELEASE,
} from './release-request.operations';
import type { ApprovalKind } from '../../api/release';
import {
  approveParams,
  decisionParams,
  deployHoldParams,
  moveParams,
  overrideParams,
  priorityParams,
  relocateParams,
  rerunAutomationParams,
  rerunPhaseParams,
  revokeApprovalParams,
  waiveParams,
  withdrawParams,
} from './release-request-writes';

/**
 * The release request operations' part of qits-landing-app's pact with qits-release-service
 * (`release-request.operations.ts`, qits-3381).
 */
const CONSUMER = 'qits-landing-app';
const RELEASE_PROVIDER = 'qits-release-service';
const RELEASE_COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${RELEASE_PROVIDER}.json`);

const STATES = {
  folded: 'a folded release request with two branches',
  nested: 'a folded release request with a branch merged into another',
  approval: 'a release request waiting for approval by a person',
  approved: 'a release request approved by a person',
  bump: 'a release request carrying a dependency bump',
  upstreamHeld: 'a release request held by an upstream request',
  failed: 'a mirrored release request whose build failed',
  finalized: 'a project with a finalized release request',
  refolded: 'a release request folded again after its release failed',
  kept: 'a finalized release request that kept the preparation of its fold',
  waitingForMemory: 'a mirrored release request waiting for release memory',
  buildingOnMemory: 'a mirrored release request building on release memory',
  counted: 'a release request whose running build step counted a part of its tests',
  countedFailed: 'a release request whose running build step counted failed tests',
  countedFirst:
    'a release request whose running build step counts the tests of its repository for the first time',
} as const;

const RELEASE_OPERATIONS: readonly OwnedOperation[] = [
  'getReleaseRequestApprovalEligibility',
  'getReleaseRequestByRef',
  'listReleaseRequestCommits',
  'listReleaseRequestAutomations',
  'getReleaseRequestArtifacts',
  'getReleaseRequestBuilds',
  'setReleaseSourcePriority',
  'setReleaseRequestDeployHold',
  'approveReleaseRequest',
  'revokeReleaseRequestApproval',
  'declineReleaseRequest',
  'withdrawReleaseRequest',
  'rerunReleasePipelinePhase',
  'rerunReleaseRequestAutomation',
  'waiveReleaseRequestAutomations',
  'overrideReleaseRequestUpstream',
  'moveReleaseRequestSource',
  'relocateReleaseRequest',
];

const GROWING_ARRAYS = [
  'qualityGates',
  'qualityGates[*].checks',
  'participantDetails',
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
    // `listReleaseRequestAutomations`: one row per automation the repository declares.
    if (body['$.automations']) {
      body['$.automations'] = { combine: 'AND', matchers: [{ match: 'type' }] };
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

const masters = mergedDoors(releaseGoldenMasters);

/** What the call for `operationId` sends in `state`: its address and body, with the state's values. */
function recorded(state: string, operationId: string) {
  const op = masters.operation(state, operationId);
  return {
    address: {
      path: { repoId: op.params['repoId'], requestId: op.params['requestId'] },
      query: {},
    },
    path: op.path,
    body: (exampleBody(op) ?? {}) as Record<string, string>,
  };
}

describe('qits-landing-app → qits-release-service pact: one release request', () => {
  let dir = '';
  let pact: PactV4;

  const given = (
    slug: InteractionSlug,
    state: string,
    op: Bound,
    consumes: readonly string[] = op.consumes,
  ) => {
    if (op.provider !== RELEASE_PROVIDER)
      throw new Error(`${op.operationId} is not ${RELEASE_PROVIDER}'s`);
    return addGoldenInteraction(pact, masters, {
      provider: RELEASE_PROVIDER,
      state,
      operationId: op.operationId,
      trigger: { kind: 'ui', app: CONSUMER, interaction: slug },
      consumes: heldBy(masters, state, op.operationId, consumes),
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
      const { params } = masters.operation(STATES.folded, 'getReleaseRequestByRef');
      const ref = params['qualifiedId'];
      const { data } = await atRelease(server.url, () => RELEASE_REQUEST.fetch({ path: { ref } }));
      expect(data?.request?.qualifiedId).toBe(ref);
    }));

  it('show-release-request: a branch merged into another keeps its own head (qits-5178)', () =>
    given('show-release-request', STATES.nested, RELEASE_REQUEST).executeTest(async (server) => {
      const { params } = masters.operation(STATES.nested, 'getReleaseRequestByRef');
      const { data } = await atRelease(server.url, () =>
        RELEASE_REQUEST.fetch({
          path: { ref: params['qualifiedId'] },
        }),
      );
      const sources = data?.request?.sources ?? [];
      expect(sources.length).toBeGreaterThan(0);
      expect(sources.every(({ headSha }) => !!headSha)).toBe(true);
    }));

  // Where the request runs and what it does there (qits-3961): its placement while a step runs, and
  // while it waits for release memory. The page's screenshots show both.
  for (const state of [STATES.buildingOnMemory, STATES.waitingForMemory]) {
    it(`show-release-request: the request in "${state}", with its placement`, () =>
      given('show-release-request', state, RELEASE_REQUEST).executeTest(async (server) => {
        const { params } = masters.operation(state, 'getReleaseRequestByRef');
        const ref = params['qualifiedId'];
        const { data } = await atRelease(server.url, () =>
          RELEASE_REQUEST.fetch({ path: { ref } }),
        );
        expect(data?.request?.qualifiedId).toBe(ref);
        const { request } = masters.body<{ request: { placement: { node: string } } }>(
          state,
          'getReleaseRequestByRef',
        );
        expect(request.placement.node).toBeTruthy();
        expect(data?.request?.placement?.node).toBe(request.placement.node);
      }));
  }

  // How many tests the step it runs ran so far (qits-5228), with failures, and without a guess.
  for (const state of [STATES.counted, STATES.countedFailed, STATES.countedFirst]) {
    it(`show-release-request: the running step's tests, in "${state}"`, () =>
      given('show-release-request', state, RELEASE_REQUEST).executeTest(async (server) => {
        const { params } = masters.operation(state, 'getReleaseRequestByRef');
        const ref = params['qualifiedId'];
        const { data } = await atRelease(server.url, () =>
          RELEASE_REQUEST.fetch({ path: { ref } }),
        );
        const tests = data?.request?.placement?.tests;
        expect(tests?.run).toBeGreaterThan(0);
        expect(tests?.expected === null).toBe(state === STATES.countedFirst);
      }));
  }

  it('show-release-request: the commits its fold brought in', () =>
    given('show-release-request', STATES.folded, RELEASE_COMMITS).executeTest(async (server) => {
      const { address } = recorded(STATES.folded, 'listReleaseRequestCommits');
      const { data } = await atRelease(server.url, () => RELEASE_COMMITS.fetch(address));
      expect(Array.isArray(data?.commits)).toBe(true);
    }));

  it('show-release-request: the commits of a branch merged into another (qits-5178)', () =>
    given('show-release-request', STATES.nested, RELEASE_COMMITS).executeTest(async (server) => {
      const { address } = recorded(STATES.nested, 'listReleaseRequestCommits');
      const { data } = await atRelease(server.url, () => RELEASE_COMMITS.fetch(address));
      expect(data?.commits?.length).toBeGreaterThan(0);
    }));

  it('show-release-request: the automations of a fold a dependency bump stands on (qits-5178)', () =>
    given('show-release-request', STATES.nested, RELEASE_AUTOMATIONS).executeTest(
      async (server) => {
        const { address } = recorded(STATES.nested, 'listReleaseRequestAutomations');
        const { data } = await atRelease(server.url, () => RELEASE_AUTOMATIONS.fetch(address));
        expect(data?.foldSha).toBeTruthy();
      },
    ));

  it('show-release-request: the automations of its fold (qits-5158)', () =>
    given('show-release-request', STATES.bump, RELEASE_AUTOMATIONS).executeTest(async (server) => {
      const { address } = recorded(STATES.bump, 'listReleaseRequestAutomations');
      const { data } = await atRelease(server.url, () => RELEASE_AUTOMATIONS.fetch(address));
      expect(data?.foldSha).toBeTruthy();
      expect(data?.automations.map(({ kind, state }) => [kind, state])).toEqual([
        ['cli-tapes', 'FAILED'],
      ]);
    }));

  it('show-release-request: what it published', () =>
    given('show-release-request', STATES.finalized, RELEASE_ARTIFACTS).executeTest(
      async (server) => {
        const { address } = recorded(STATES.finalized, 'getReleaseRequestArtifacts');
        const { data } = await atRelease(server.url, () => RELEASE_ARTIFACTS.fetch(address));
        expect(Array.isArray(data?.artifacts)).toBe(true);
      },
    ));

  it('show-release-request-builds: every fold, the current one first, with its release and builds', () =>
    given('show-release-request-builds', STATES.refolded, RELEASE_BUILDS).executeTest(
      async (server) => {
        const { address } = recorded(STATES.refolded, 'getReleaseRequestBuilds');
        const { data } = await atRelease(server.url, () => RELEASE_BUILDS.fetch(address));
        const folds = data?.folds ?? [];
        expect(folds.length).toBeGreaterThan(1);
        expect(folds[0].current).toBe(true);
        expect(folds[0].foldSha).toBe(data?.currentFoldSha);
        // The earlier fold's release failed; that is its history, not the current fold's.
        expect(folds[1].current).toBe(false);
        expect(folds[1].release?.attempts).toBeGreaterThan(0);
      },
    ));

  it('show-release-request-builds: a release that kept its fold’s preparation says so (qits-4253)', () =>
    given('show-release-request-builds', STATES.kept, RELEASE_BUILDS).executeTest(
      async (server) => {
        const { address } = recorded(STATES.kept, 'getReleaseRequestBuilds');
        const { data } = await atRelease(server.url, () => RELEASE_BUILDS.fetch(address));
        const runs = data?.folds?.[0].pipelines ?? [];
        const release = runs.find((run) => run.worktreeKind === 'RELEASE')!;
        expect(foldFolderNote(release)).toBe(
          'Works in the fold build’s folder, so nothing is prepared twice.',
        );
      },
    ));

  it('show-release-request: what the viewer may approve', () =>
    given('show-release-request', STATES.approval, APPROVAL_ELIGIBILITY).executeTest(
      async (server) => {
        const { address } = recorded(STATES.approval, 'getReleaseRequestApprovalEligibility');
        const { data } = await atRelease(server.url, () => APPROVAL_ELIGIBILITY.fetch(address));
        expect(data?.eligibility).toBeTruthy();
        expect(data?.eligibility?.heldRoles).toContain('person');
      },
    ));

  it('show-release-request: what the viewer may pre-approve on a folded request without requirements (qits-6100)', () =>
    given('show-release-request', STATES.folded, APPROVAL_ELIGIBILITY).executeTest(
      async (server) => {
        const { address } = recorded(STATES.folded, 'getReleaseRequestApprovalEligibility');
        const { data } = await atRelease(server.url, () => APPROVAL_ELIGIBILITY.fetch(address));
        expect(data?.eligibility?.heldRoles).toContain('person');
        expect(data?.eligibility?.eligibleRequirementIds).toEqual([]);
      },
    ));

  it('set-release-source-priority: a branch’s priority changes', () =>
    given('set-release-source-priority', STATES.folded, SET_SOURCE_PRIORITY).executeTest(
      async (server) => {
        const { address, body } = recorded(STATES.folded, 'setReleaseSourcePriority');
        const { data } = await atRelease(server.url, () =>
          SET_SOURCE_PRIORITY.fetch(priorityParams(address, body['branch'], body['priority'])),
        );
        expect(data?.request?.qualifiedId).toBeTruthy();
      },
    ));

  it('set-release-deploy-hold: a person holds the deploy for approval, saying why', () =>
    given('set-release-deploy-hold', STATES.folded, SET_DEPLOY_HOLD).executeTest(async (server) => {
      const { address, body } = recorded(STATES.folded, 'setReleaseRequestDeployHold');
      const { data } = await atRelease(server.url, () =>
        SET_DEPLOY_HOLD.fetch(deployHoldParams(address, true, body['reason'])),
      );
      expect(data?.request?.deployHold).toBe(true);
      expect(data?.request?.deployHoldReason).toBe(body['reason']);
    }));

  it('approve-release-request: a person approves the fold', () =>
    given('approve-release-request', STATES.approval, APPROVE_RELEASE).executeTest(
      async (server) => {
        const { address, body } = recorded(STATES.approval, 'approveReleaseRequest');
        const { data } = await atRelease(server.url, () =>
          APPROVE_RELEASE.fetch(
            approveParams(
              address,
              body['mergedSha'],
              body['note'],
              body['kind'] as ApprovalKind | undefined,
            ),
          ),
        );
        expect(data?.request?.approvalState).toBe('APPROVED');
        expect(data?.request?.approvedKind).toBe('SHA');
      },
    ));

  it('approve-release-request: a person pre-approves a folded request without requirements (qits-6100)', () =>
    given('approve-release-request', STATES.folded, APPROVE_RELEASE).executeTest(async (server) => {
      const { address, body } = recorded(STATES.folded, 'approveReleaseRequest');
      const { data } = await atRelease(server.url, () =>
        APPROVE_RELEASE.fetch(
          approveParams(
            address,
            body['mergedSha'],
            body['note'],
            body['kind'] as ApprovalKind | undefined,
          ),
        ),
      );
      expect(data?.request?.approvedKind).toBe('SHA');
      expect(data?.request?.approvalState).toBe('NOT_REQUIRED');
      expect(data?.request?.approvalRequired).toBe(false);
    }));

  it('approve-release-request: a person upgrades a fold approval to the whole request (qits-6100)', () =>
    given('approve-release-request', STATES.approved, APPROVE_RELEASE).executeTest(
      async (server) => {
        const { address, body } = recorded(STATES.approved, 'approveReleaseRequest');
        const { data } = await atRelease(server.url, () =>
          APPROVE_RELEASE.fetch(
            approveParams(
              address,
              body['mergedSha'],
              body['note'],
              body['kind'] as ApprovalKind | undefined,
            ),
          ),
        );
        expect(data?.request?.approvedKind).toBe('REQUEST');
        expect(data?.request?.approvalState).toBe('APPROVED');
      },
    ));

  it('revoke-release-approval: a person revokes an active approval (qits-6100)', () =>
    given('revoke-release-approval', STATES.approved, REVOKE_RELEASE_APPROVAL).executeTest(
      async (server) => {
        const { address } = recorded(STATES.approved, 'revokeReleaseRequestApproval');
        const { data } = await atRelease(server.url, () =>
          REVOKE_RELEASE_APPROVAL.fetch(revokeApprovalParams(address)),
        );
        expect(data?.request?.state).toBe('FOLDED');
        expect(data?.request?.approvedKind).toBeNull();
        expect(data?.request?.approvalState).toBe('WAITING');
      },
    ));

  it('revoke-release-approval: revoking an unapproved request answers 409 (qits-6100)', () =>
    given('revoke-release-approval', STATES.folded, REVOKE_RELEASE_APPROVAL, NOTHING).executeTest(
      async (server) => {
        const { address } = recorded(STATES.folded, 'revokeReleaseRequestApproval');
        const { data, response } = await atRelease(server.url, () =>
          REVOKE_RELEASE_APPROVAL.fetch(revokeApprovalParams(address)),
        );
        expect(data).toBeUndefined();
        expect(response?.status).toBe(409);
      },
    ));

  it('decline-release-request: a person declines the fold', () =>
    given('decline-release-request', STATES.approval, DECLINE_RELEASE).executeTest(
      async (server) => {
        const { address, body } = recorded(STATES.approval, 'declineReleaseRequest');
        const { data } = await atRelease(server.url, () =>
          DECLINE_RELEASE.fetch(decisionParams(address, body['mergedSha'], body['note'])),
        );
        expect(data?.request?.approvalState).toBe('DECLINED');
      },
    ));

  it('withdraw-release-request: a person calls the ask off', () =>
    given('withdraw-release-request', STATES.folded, WITHDRAW_RELEASE).executeTest(
      async (server) => {
        const { address, body } = recorded(STATES.folded, 'withdrawReleaseRequest');
        const { data } = await atRelease(server.url, () =>
          WITHDRAW_RELEASE.fetch(withdrawParams(address, body['reason'])),
        );
        expect(data?.request?.state).toBe('WITHDRAWN');
      },
    ));

  it('move-release-request-source: a branch moves to the next request', () =>
    given('move-release-request-source', STATES.folded, MOVE_SOURCE).executeTest(async (server) => {
      const { address, body } = recorded(STATES.folded, 'moveReleaseRequestSource');
      const { data: outcome } = await atRelease(server.url, () =>
        MOVE_SOURCE.fetch(moveParams(address, body['branch'], body['reason'])),
      );
      expect(outcome?.from?.qualifiedId).toBeTruthy();
      expect(outcome?.to?.qualifiedId).toBeTruthy();
      expect(outcome?.to?.qualifiedId).not.toBe(outcome?.from?.qualifiedId);
    }));

  it('relocate-release-request: a person moves a waiting request to a node with room', () =>
    given('relocate-release-request', STATES.waitingForMemory, RELOCATE_RELEASE).executeTest(
      async (server) => {
        const { address, body } = recorded(STATES.waitingForMemory, 'relocateReleaseRequest');
        const { data } = await atRelease(server.url, () =>
          RELOCATE_RELEASE.fetch(relocateParams(address, body['target'])),
        );
        expect(data?.to).toBe(body['target']);
        expect(data?.waitsForStep).toBe(false);
      },
    ));

  it('override-release-upstream: a person lets the request start QA past one upstream', () =>
    given('override-release-upstream', STATES.upstreamHeld, OVERRIDE_UPSTREAM).executeTest(
      async (server) => {
        const { address, body } = recorded(STATES.upstreamHeld, 'overrideReleaseRequestUpstream');
        const { data } = await atRelease(server.url, () =>
          OVERRIDE_UPSTREAM.fetch(overrideParams(address, body['upstreamRequestId'], body['note'])),
        );
        expect(data?.request?.qualifiedId).toBeTruthy();
        expect((data?.request?.qualityGates ?? []).length).toBeGreaterThan(0);
      },
    ));

  it('rerun-release-phase: a failed test run runs again', () =>
    given('rerun-release-phase', STATES.failed, RERUN_PHASE).executeTest(async (server) => {
      const { address, path } = recorded(STATES.failed, 'rerunReleasePipelinePhase');
      const phase = /\/pipeline\/([^/]+)\/rerun$/.exec(path)![1];
      const { data } = await atRelease(server.url, () =>
        RERUN_PHASE.fetch(rerunPhaseParams(address, phase)),
      );
      expect(data?.request?.qualifiedId).toBeTruthy();
    }));

  it('rerun-release-automation: a failed automation runs again', () =>
    given('rerun-release-automation', STATES.bump, RERUN_AUTOMATION).executeTest(async (server) => {
      const { address, path } = recorded(STATES.bump, 'rerunReleaseRequestAutomation');
      const kind = /\/automations\/([^/]+)\/runs$/.exec(path)![1];
      const { response } = await atRelease(server.url, () =>
        RERUN_AUTOMATION.fetch(rerunAutomationParams(address, kind)),
      );
      expect(response?.status).toBe(202);
    }));

  it('waive-release-automations: a person waives the automations gate for the fold', () =>
    given('waive-release-automations', STATES.bump, WAIVE_AUTOMATIONS).executeTest(
      async (server) => {
        const { address, body } = recorded(STATES.bump, 'waiveReleaseRequestAutomations');
        const { data } = await atRelease(server.url, () =>
          WAIVE_AUTOMATIONS.fetch(waiveParams(address, body['foldSha'], body['reason'])),
        );
        expect(data?.request?.qualifiedId).toBeTruthy();
      },
    ));
});
