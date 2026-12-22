import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MatchersV3, PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { client as releaseClient } from '../../api/release/client.gen';
import { provideHeyApiClient as provideReleaseClient } from '../../api/release/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { addGoldenInteraction, type GoldenMasters } from '@qits/angular/testing';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import { heldBy, releaseGoldenMasters } from '../../../testing/golden-masters';
import { foldFolderNote } from './release-builds';
import { UNBOUND_RELEASE_REQUEST } from './release-request.consumes';
import {
  APPROVAL_ELIGIBILITY,
  APPROVE_RELEASE,
  DECLINE_RELEASE,
  MOVE_SOURCE,
  OVERRIDE_UPSTREAM,
  RELEASE_ARTIFACTS,
  RELEASE_BUILDS,
  RELEASE_COMMITS,
  RELEASE_REQUEST,
  RERUN_AUTOMATION,
  RELOCATE_RELEASE,
  RERUN_PHASE,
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
  approval: 'a release request waiting for approval by a person',
  bump: 'a release request carrying a dependency bump',
  upstreamHeld: 'a release request held by an upstream request',
  failed: 'a mirrored release request whose build failed',
  finalized: 'a project with a finalized release request',
  refolded: 'a release request folded again after its release failed',
  kept: 'a finalized release request that kept the preparation of its fold',
  waitingForMemory: 'a mirrored release request waiting for release memory',
  buildingOnMemory: 'a mirrored release request building on release memory',
} as const;

const RELEASE_OPERATIONS: readonly OwnedOperation[] = [
  'getReleaseRequestApprovalEligibility',
  'getProjectReleaseRequest',
  'listReleaseRequestCommits',
  'getReleaseRequestArtifacts',
  'getReleaseRequestBuilds',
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
  'relocateReleaseRequest',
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

/**
 * Expands `{param}` placeholders in recorded request bodies from `op.params` into Pact
 * `ProviderState` generators (`${param}` with the recorded example), so the pact sends real
 * examples to the mock server and provider verification substitutes the runtime state values.
 */
const masters: GoldenMasters = {
  operation(state, operationId) {
    const op = releaseGoldenMasters.operation(state, operationId);
    if (!op.body || typeof op.body !== 'object' || Array.isArray(op.body)) return op;
    const body = Object.fromEntries(
      Object.entries(op.body as Record<string, unknown>).map(([key, value]) => {
        if (typeof value !== 'string' || !/\{\w+}/.test(value)) return [key, value];
        const example = value.replace(/\{(\w+)}/g, (_, name: string) => op.params[name]);
        return [key, MatchersV3.fromProviderState(value.replace(/\{(\w+)}/g, '$${$1}'), example)];
      }),
    );
    return { ...op, body: body as typeof op.body };
  },
  body: (state, operationId) => releaseGoldenMasters.body(state, operationId),
  text: (state, operationId) => releaseGoldenMasters.text(state, operationId),
};

function recorded(state: string, operationId: string) {
  const op = releaseGoldenMasters.operation(state, operationId);
  const raw = (op.body ?? {}) as Record<string, string>;
  const body = Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [
      key,
      typeof value === 'string'
        ? value.replace(/\{(\w+)}/g, (_, name: string) => op.params[name])
        : value,
    ]),
  );
  return {
    repoId: op.params['repoId'],
    requestId: op.params['requestId'],
    path: op.path,
    body,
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

  // Where the request runs and what it does there (qits-3961): its placement while a step runs, and
  // while it waits for release memory. The page's screenshots show both.
  for (const state of [STATES.buildingOnMemory, STATES.waitingForMemory]) {
    it(`show-release-request: the request in "${state}", with its placement`, () =>
      given('show-release-request', state, RELEASE_REQUEST).executeTest(async (server) => {
        const { params } = masters.operation(state, 'getProjectReleaseRequest');
        const ref = params['qualifiedId'];
        const { data } = await atRelease(server.url, () =>
          RELEASE_REQUEST.fetch({ path: { projectId: params['projectId'], ref } }),
        );
        expect(data?.request?.id).toBe(params['requestId']);
        expect(data?.request?.placement?.node).toBe('workstation');
      }));
  }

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

  it('show-release-request-builds: every fold, the current one first, with its release and builds', () =>
    given('show-release-request-builds', STATES.refolded, RELEASE_BUILDS).executeTest(
      async (server) => {
        const { repoId, requestId } = recorded(STATES.refolded, 'getReleaseRequestBuilds');
        const { data } = await atRelease(server.url, () =>
          RELEASE_BUILDS.fetch({ path: { repoId, requestId } }),
        );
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
        const { repoId, requestId } = recorded(STATES.kept, 'getReleaseRequestBuilds');
        const { data } = await atRelease(server.url, () =>
          RELEASE_BUILDS.fetch({ path: { repoId, requestId } }),
        );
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
            approveParams(
              { repoId, requestId },
              body['mergedSha'],
              body['note'],
              body['kind'] as ApprovalKind | undefined,
            ),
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

  it('relocate-release-request: a person moves a waiting request to a node with room', () =>
    given('relocate-release-request', STATES.waitingForMemory, RELOCATE_RELEASE).executeTest(
      async (server) => {
        const { repoId, requestId, body } = recorded(
          STATES.waitingForMemory,
          'relocateReleaseRequest',
        );
        const { data } = await atRelease(server.url, () =>
          RELOCATE_RELEASE.fetch(relocateParams({ repoId, requestId }, body['target'])),
        );
        expect(data?.to).toBe(body['target']);
        expect(data?.waitsForStep).toBe(false);
      },
    ));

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
