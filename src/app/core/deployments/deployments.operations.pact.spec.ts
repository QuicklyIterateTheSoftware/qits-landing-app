import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { QitsOperationIdentity } from '@qits/angular';
import { addGoldenInteraction, assertPactFile } from '@qits/angular/testing';
import { client as deploymentsClient } from '../../api/deployments/client.gen';
import { provideHeyApiClient } from '../../api/deployments/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import {
  deploymentsGoldenMasters as masters,
  heldBy,
  isRecorded,
} from '../../../testing/golden-masters';
import {
  isCompletedRequest,
  isDeclined,
  isHeldForApproval,
  startsByItself,
  variantsToCome,
} from './deployment-requests';
import { pathState } from './public-edge';
import { isMoving, moveOf, nodeAnswer } from './service-moves';
import {
  APPROVE_DEPLOYMENT_REQUEST,
  DECLINE_DEPLOYMENT_REQUEST,
  DEPLOYMENT_REQUEST,
  APPLICATION_CONTAINERS,
  DEPLOYED_APPLICATIONS,
  MOVE_SERVICE,
  PROJECT_DEPLOYMENT_REQUESTS,
  PROJECT_TIER_DEPLOYMENTS,
  PUBLIC_EDGE,
  RELEASE_DEPLOYMENT_REQUESTS,
  REMOVE_AUTO_RESOLVE,
  SERVICE_HOMES,
  SERVICE_MOVES,
  SET_AUTO_RESOLVE,
  TIER_DEPLOYMENTS,
} from './deployments.operations';

/**
 * qits-landing-app's pact with qits-deployments-goservice (qits-2315), in
 * `pacts/qits-landing-app_qits-deployments-goservice.json`: the Deployments section's reads
 * (`deployments.operations.ts`). The operations are the only users of qits-deployments' client, so
 * this file is the whole pact.
 *
 * One project's deployment requests (`?projectId=`), in a project with one request held at the
 * gate and one deployed ACTIVE through a met gate, and in a project none was ever asked for. Every
 * request names its project by its slug, a repository by its name and a tier by its name
 * (qits-4898), so the reads are bound in the states recorded `… asked for by its …`, and no
 * interaction expects an id of an application, a tier or a repository.
 *
 * One deployment request's page (qits-2322): the request read in each state that records it (one
 * that deployed ACTIVE, one held for approval, one held to be declined), Approve and Decline (with
 * the recorded note) of the held ones, and the tier's deployments.
 *
 * What a held request waits for before it starts by itself (qits-5209): the request read in each state
 * of it, set to a release request and to a toggle, set again after it became impossible, removed,
 * approved all the same, and refused with a message (400, and 409 twice).
 *
 * One release's deployment requests (qits-2323,
 * `?projectId=&repoId=&version=&includeVariants=true`): a release whose main application and its
 * `private` variant both deployed, a release none was asked for, and a release that produced
 * exactly one request, which the page opens in its own place.
 *
 * The Public page (qits-5261): what the public ingress serves, once a pinned recording holds it, and the
 * refusal of an endpoint and its way back.
 *
 * A service that moves to another node (qits-5941): the moves with their steps, a node asked whether it
 * fits, its refusal, and the move begun. As the app does, each names the application by its name and
 * `?environment=` (qits-5969).
 *
 * Each interaction comes from the operation itself (`OP.operationId`, `OP.consumes`; `OP.provider`
 * checked against the spec's literal provider), and each test runs the operation's own `fetch`.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-deployments-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

const WITH_REQUESTS = 'a project with deployment requests asked for by its slug';
const DEPLOYED = 'a deployment request that deployed';
const HELD = 'a deployment request held for approval';
const HELD_FOR_DECLINE = 'a deployment request held for decline';
const IN_TIER = 'the deployments of an environment asked for by its name';
const RUNNING = 'an application running in an environment';
const WITHOUT_REQUESTS = 'a project with no deployment requests asked for by its slug';
const RELEASE_WITH_VARIANT = 'a release with a variant asked for by its repository name';
const RELEASE_WITHOUT_REQUESTS =
  'a release with no deployment requests asked for by its repository name';
const RELEASE_WITH_ONE = 'a release with one deployment request asked for by its repository name';
/** What a held deployment waits for before it starts by itself (qits-5209). */
const CAN_WAIT_FOR_REQUEST = 'a held deployment request that can wait for a release request';
const CAN_WAIT_FOR_TOGGLE = 'a held deployment request that can wait for a toggle';
const WAITS_FOR_REQUEST = 'a held deployment request that waits for a release request';
const WAITS_FOR_OTHER_PROJECT =
  'a held deployment request that waits for a release request of another project';
const WAITS_FOR_TOGGLE = 'a held deployment request that waits for a toggle';
const WAITS_FOR_SUCCESSOR = 'a held deployment request that waits for a successor';
const UNREAD = 'a held deployment request whose criterion could not be read';
const IMPOSSIBLE = 'a held deployment request whose criterion can no longer be met';
const STARTED = 'a deployment request started by its criterion';
const OWN_REQUEST = 'a held deployment request whose own release request is asked for';
const CIRCLE = 'a held deployment request that another one waits for';
const UNKNOWN_REQUEST = 'a held deployment request and a release request nobody knows';
/**
 * What the public ingress serves (qits-5261), with a path of each kind. The pinned recordings may not
 * hold it yet: the interaction skips itself until they do.
 */
const PUBLIC_INGRESS = 'a public ingress with a path that is down';
const ON_DEMAND = 'a public ingress with a path that opens on demand';
/** A service that moves to another node (qits-5941). */
const CAN_MOVE = 'a service that can move to another node asked for by its name';
const CAN_MOVE_ASKED = 'a service that can move to another node, only asked, asked for by its name';
const KEEPS_DATA = 'a service that keeps data on its node asked for by its name';
const MOVED = 'services that were moved';
const HOMES = 'services at home in Docker and at nodes-control';
const LIST = PROJECT_DEPLOYMENT_REQUESTS.operationId;
/** Whether the pinned golden masters record any state; until then the spec writes no pact. */
const RECORDED =
  isRecorded(WITH_REQUESTS, LIST, masters) ||
  isRecorded(WITHOUT_REQUESTS, LIST, masters) ||
  isRecorded(DEPLOYED, DEPLOYMENT_REQUEST.operationId, masters);

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-deployments-operations-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

/** Runs `call` against the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(deploymentsClient),
    ],
  });
  deploymentsClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

/** The interaction for `op` in `state`, triggered by `interaction`; `op` must be `PROVIDER`'s. */
const given = (
  op: QitsOperationIdentity & { readonly consumes: readonly string[] },
  state: string,
  interaction: InteractionSlug,
  consumes: readonly string[] = op.consumes,
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction },
    // A request that queued nothing records `deployment: null`: its fields bind where recorded.
    consumes: heldBy(masters, state, op.operationId, consumes),
  });
};

/** The request `state` recorded `operationId` for. */
const requestOf = (state: string, operationId: string): string =>
  masters.operation(state, operationId).params['id'];

/** The release (its project's slug, repository's name and version) `state` recorded its requests read for, variants included. */
const releaseOf = (state: string) => {
  const { params } = masters.operation(state, LIST);
  return {
    projectId: params['projectSlug'],
    repoId: params['repositoryName'],
    version: params['version'],
    includeVariants: true,
  };
};

/** The project's slug `state` recorded its requests read for. */
const projectOf = (state: string): string => masters.operation(state, LIST).params['projectSlug'];

describe('qits-landing-app → qits-deployments-goservice pact: the Deployments section', () => {
  afterAll(() => {
    deploymentsClient.setConfig({ baseUrl: '' });
    try {
      if (RECORDED)
        assertPactFile(join(dir, `${CONSUMER}-${PROVIDER}.json`), COMMITTED, 'QITS_GOLDEN_UPDATE');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(!isRecorded(WITH_REQUESTS, LIST, masters))(
    'show-project-deployment-requests: a request held at the gate and one deployed',
    () =>
      given(
        PROJECT_DEPLOYMENT_REQUESTS,
        WITH_REQUESTS,
        'show-project-deployment-requests',
      ).executeTest(async (server) => {
        const { data, error } = await at(server.url, () =>
          PROJECT_DEPLOYMENT_REQUESTS.fetch({ query: { projectId: projectOf(WITH_REQUESTS) } }),
        );
        expect(error).toBeUndefined();
        const [held, deployed] = data?.deploymentRequests ?? [];
        expect(held && isHeldForApproval(held)).toBe(true);
        expect(held && isCompletedRequest(held)).toBe(false);
        expect(deployed?.qualityGate).toBe('MET');
        expect(deployed?.deploymentStatus).toBe('ACTIVE');
        expect(deployed && isCompletedRequest(deployed)).toBe(true);
      }),
  );

  it.skipIf(!isRecorded(WITHOUT_REQUESTS, LIST, masters))(
    'show-project-deployment-requests: a project none was asked for',
    () =>
      given(
        PROJECT_DEPLOYMENT_REQUESTS,
        WITHOUT_REQUESTS,
        'show-project-deployment-requests',
      ).executeTest(async (server) => {
        const { data, error } = await at(server.url, () =>
          PROJECT_DEPLOYMENT_REQUESTS.fetch({
            query: { projectId: projectOf(WITHOUT_REQUESTS) },
          }),
        );
        expect(error).toBeUndefined();
        expect(data?.deploymentRequests).toEqual([]);
      }),
  );

  it.skipIf(!isRecorded(RELEASE_WITH_VARIANT, LIST, masters))(
    'show-release-deployment-requests: a release whose main application and variant deployed',
    () =>
      given(
        RELEASE_DEPLOYMENT_REQUESTS,
        RELEASE_WITH_VARIANT,
        'show-release-deployment-requests',
      ).executeTest(async (server) => {
        const query = releaseOf(RELEASE_WITH_VARIANT);
        const { data, error } = await at(server.url, () =>
          RELEASE_DEPLOYMENT_REQUESTS.fetch({ query }),
        );
        expect(error).toBeUndefined();
        const rows = data?.deploymentRequests ?? [];
        expect(rows).toHaveLength(2);
        expect(rows.every((row) => row.repositoryName === query.repoId)).toBe(true);
        expect(rows.every((row) => row.projectSlug === query.projectId)).toBe(true);
        expect(rows.every((row) => row.version === query.version)).toBe(true);
        const variant = rows.find((row) => row.variant);
        const main = rows.find((row) => !row.variant);
        expect(main?.variants).toContain(variant?.variant);
        expect(main && variantsToCome(main, rows)).toEqual([]);
      }),
  );

  it.skipIf(!isRecorded(RELEASE_WITHOUT_REQUESTS, LIST, masters))(
    'show-release-deployment-requests: a release none was asked for',
    () =>
      given(
        RELEASE_DEPLOYMENT_REQUESTS,
        RELEASE_WITHOUT_REQUESTS,
        'show-release-deployment-requests',
      ).executeTest(async (server) => {
        const { data, error } = await at(server.url, () =>
          RELEASE_DEPLOYMENT_REQUESTS.fetch({ query: releaseOf(RELEASE_WITHOUT_REQUESTS) }),
        );
        expect(error).toBeUndefined();
        expect(data?.deploymentRequests).toEqual([]);
      }),
  );

  it.skipIf(!isRecorded(RELEASE_WITH_ONE, LIST, masters))(
    'show-release-deployment-requests: a release that produced one request',
    () =>
      given(
        RELEASE_DEPLOYMENT_REQUESTS,
        RELEASE_WITH_ONE,
        'show-release-deployment-requests',
      ).executeTest(async (server) => {
        const { data, error } = await at(server.url, () =>
          RELEASE_DEPLOYMENT_REQUESTS.fetch({ query: releaseOf(RELEASE_WITH_ONE) }),
        );
        expect(error).toBeUndefined();
        const rows = data?.deploymentRequests ?? [];
        expect(rows.map((row) => row.id)).toEqual([
          masters.operation(RELEASE_WITH_ONE, LIST).params['deploymentRequestId'],
        ]);
        expect(rows[0]?.variant ?? null).toBeNull();
      }),
  );

  /** The request read in `state`, by the id it recorded. */
  const readIn = (state: string) =>
    given(DEPLOYMENT_REQUEST, state, 'show-deployment-request').executeTest(async (server) => {
      const id = requestOf(state, DEPLOYMENT_REQUEST.operationId);
      const { data, error } = await at(server.url, () =>
        DEPLOYMENT_REQUEST.fetch({ path: { id } }),
      );
      expect(error).toBeUndefined();
      expect(data?.deploymentRequest?.id).toBe(id);
      return data;
    });

  it.skipIf(!isRecorded(DEPLOYED, DEPLOYMENT_REQUEST.operationId, masters))(
    'show-deployment-request: a request that deployed ACTIVE',
    async () => {
      const data = await readIn(DEPLOYED);
      expect(data?.deploymentRequest?.qualityGate).toBe('MET');
      expect(data?.deployment?.status).toBe('ACTIVE');
    },
  );

  it.skipIf(!isRecorded(HELD, DEPLOYMENT_REQUEST.operationId, masters))(
    'show-deployment-request: a request held for approval',
    async () => {
      const data = await readIn(HELD);
      expect(data?.deploymentRequest && isHeldForApproval(data.deploymentRequest)).toBe(true);
      expect(data?.deployment ?? null).toBeNull();
    },
  );

  it.skipIf(!isRecorded(HELD_FOR_DECLINE, DEPLOYMENT_REQUEST.operationId, masters))(
    'show-deployment-request: a request held, to be declined',
    async () => {
      const data = await readIn(HELD_FOR_DECLINE);
      expect(data?.deploymentRequest && isHeldForApproval(data.deploymentRequest)).toBe(true);
    },
  );

  it.skipIf(!isRecorded(HELD, APPROVE_DEPLOYMENT_REQUEST.operationId, masters))(
    'approve-deployment-request: approving a held request queues its deployment',
    () =>
      given(APPROVE_DEPLOYMENT_REQUEST, HELD, 'approve-deployment-request').executeTest(
        async (server) => {
          const id = requestOf(HELD, APPROVE_DEPLOYMENT_REQUEST.operationId);
          const { data, error } = await at(server.url, () =>
            APPROVE_DEPLOYMENT_REQUEST.fetch({ path: { id } }),
          );
          expect(error).toBeUndefined();
          expect(data?.deploymentRequest?.qualityGate).toBe('MET');
          expect(data?.deploymentRequest?.approvedBy).toBeTruthy();
          expect(data?.deployment?.status).toBe('QUEUED');
        },
      ),
  );

  it.skipIf(!isRecorded(HELD_FOR_DECLINE, DECLINE_DEPLOYMENT_REQUEST.operationId, masters))(
    'decline-deployment-request: declining a held request, with a note, deploys nothing',
    () =>
      given(DECLINE_DEPLOYMENT_REQUEST, HELD_FOR_DECLINE, 'decline-deployment-request').executeTest(
        async (server) => {
          const op = masters.operation(HELD_FOR_DECLINE, DECLINE_DEPLOYMENT_REQUEST.operationId);
          const note = (op.body as { note?: string } | undefined)?.note;
          const { data, error } = await at(server.url, () =>
            DECLINE_DEPLOYMENT_REQUEST.fetch({ path: { id: op.params['id'] }, body: { note } }),
          );
          expect(error).toBeUndefined();
          expect(data?.deploymentRequest && isDeclined(data.deploymentRequest)).toBe(true);
          expect(data?.deployment ?? null).toBeNull();
        },
      ),
  );

  it('show-project-deployment-requests: a held request that starts by itself', () =>
    given(
      PROJECT_DEPLOYMENT_REQUESTS,
      WAITS_FOR_REQUEST,
      'show-project-deployment-requests',
    ).executeTest(async (server) => {
      const { data, error } = await at(server.url, () =>
        PROJECT_DEPLOYMENT_REQUESTS.fetch({ query: { projectId: projectOf(WAITS_FOR_REQUEST) } }),
      );
      expect(error).toBeUndefined();
      const [held] = data?.deploymentRequests ?? [];
      expect(held && startsByItself(held)).toBe(true);
    }));

  it.each([
    [CAN_WAIT_FOR_REQUEST, null],
    [
      WAITS_FOR_REQUEST,
      {
        releaseRequest: 'qprgs-rr-203',
        releaseRequestProjectSlug: 'qits',
        follows: null,
        state: 'WAITING',
      },
    ],
    [
      WAITS_FOR_OTHER_PROJECT,
      {
        releaseRequest: 'shop-web-rr-12',
        releaseRequestProjectSlug: 'shop',
        follows: null,
        state: 'WAITING',
      },
    ],
    [
      WAITS_FOR_SUCCESSOR,
      { releaseRequestProjectSlug: 'qits', follows: 'qprgs-rr-207', state: 'WAITING' },
    ],
    [WAITS_FOR_TOGGLE, { toggle: 'new-ui', value: true, state: 'WAITING' }],
    [UNREAD, { state: 'WAITING', detail: expect.stringContaining('could not be read') }],
    [IMPOSSIBLE, { state: 'IMPOSSIBLE', detail: expect.stringContaining('was withdrawn') }],
    [STARTED, { state: 'MET', endedAt: expect.any(String) }],
  ])('show-deployment-request: %s', async (state, expected) => {
    const set = (await readIn(state))?.deploymentRequest?.autoResolve;
    if (expected === null) expect(set ?? null).toBeNull();
    else expect(set).toMatchObject(expected);
  });

  /** The recorded write of what the request waits for in `state`, sent as recorded. */
  const setIn = (state: string, consumes?: readonly string[]) => {
    const { params, body } = masters.operation(state, SET_AUTO_RESOLVE.operationId);
    return given(SET_AUTO_RESOLVE, state, 'set-auto-resolve', consumes).executeTest((server) =>
      at(server.url, () =>
        SET_AUTO_RESOLVE.fetch({
          path: { id: params['id'] },
          body: body as Parameters<typeof SET_AUTO_RESOLVE.fetch>[0]['body'],
        }),
      ),
    );
  };

  it.each([
    [CAN_WAIT_FOR_REQUEST, { releaseRequest: 'qprgs-rr-203', state: 'WAITING' }],
    [CAN_WAIT_FOR_TOGGLE, { toggle: 'new-ui', value: true, state: 'WAITING' }],
    [IMPOSSIBLE, { toggle: 'new-ui', value: true, state: 'WAITING' }],
  ])('set-auto-resolve: %s', async (state, expected) => {
    const answered = await setIn(state);
    expect(answered?.error).toBeUndefined();
    const request = answered?.data?.deploymentRequest;
    expect(request && isHeldForApproval(request)).toBe(true);
    expect(request?.autoResolve).toMatchObject(expected);
  });

  it.each([
    [OWN_REQUEST, 409, 'is the release request of this deployment'],
    [CIRCLE, 409, 'they would wait for each other'],
    [UNKNOWN_REQUEST, 400, 'knows no release request'],
  ])('set-auto-resolve: refused, %s', async (state, status, words) => {
    const answered = await setIn(state, SET_AUTO_RESOLVE.errorConsumes);
    expect(answered?.response?.status).toBe(status);
    expect((answered?.error as { message?: string } | undefined)?.message).toContain(words);
  });

  it.each([WAITS_FOR_REQUEST, WAITS_FOR_TOGGLE])('remove-auto-resolve: %s', (state) =>
    given(REMOVE_AUTO_RESOLVE, state, 'remove-auto-resolve').executeTest(async (server) => {
      const id = requestOf(state, REMOVE_AUTO_RESOLVE.operationId);
      const { data, error } = await at(server.url, () =>
        REMOVE_AUTO_RESOLVE.fetch({ path: { id } }),
      );
      expect(error).toBeUndefined();
      expect(data?.deploymentRequest && isHeldForApproval(data.deploymentRequest)).toBe(true);
      expect(data?.deploymentRequest?.autoResolve ?? null).toBeNull();
    }),
  );

  it('approve-deployment-request: a request that waits can be approved all the same', () =>
    given(APPROVE_DEPLOYMENT_REQUEST, WAITS_FOR_REQUEST, 'approve-deployment-request').executeTest(
      async (server) => {
        const id = requestOf(WAITS_FOR_REQUEST, APPROVE_DEPLOYMENT_REQUEST.operationId);
        const { data, error } = await at(server.url, () =>
          APPROVE_DEPLOYMENT_REQUEST.fetch({ path: { id } }),
        );
        expect(error).toBeUndefined();
        expect(data?.deploymentRequest?.autoResolve?.state).toBe('NOT_USED');
        expect(data?.deployment?.status).toBe('QUEUED');
      },
    ));

  it.skipIf(!isRecorded(IN_TIER, TIER_DEPLOYMENTS.operationId, masters))(
    'show-deployment-request: the tier’s deployments',
    () =>
      given(TIER_DEPLOYMENTS, IN_TIER, 'show-deployment-request').executeTest(async (server) => {
        const op = masters.operation(IN_TIER, TIER_DEPLOYMENTS.operationId);
        const environmentId = op.params['environmentName'];
        const { data, error } = await at(server.url, () =>
          TIER_DEPLOYMENTS.fetch({ query: { environmentId } }),
        );
        expect(error).toBeUndefined();
        const [deployment] = data?.deployments ?? [];
        expect(deployment?.status).toBe('ACTIVE');
        expect(deployment?.applicationName).toBe(op.params['applicationName']);
      }),
  );

  it.each(['show-component-facts', 'link-metric-application', 'show-project-deployments'] as const)(
    '%s: every application, with the repository it is built from',
    (interaction) =>
      given(DEPLOYED_APPLICATIONS, RUNNING, interaction).executeTest(async (server) => {
        const { data, error } = await at(server.url, () => DEPLOYED_APPLICATIONS.fetch({}));
        expect(error).toBeUndefined();
        const [application] = data?.applications ?? [];
        expect(application?.name).toBeTruthy();
        expect(application?.repositoryName).toBeTruthy();
        expect(application?.projectSlug).toBeTruthy();
        expect(application?.environmentName).toBeTruthy();
      }),
  );

  it('show-component-facts: the tier’s deployments, with the swarm service each runs as', () =>
    given(APPLICATION_CONTAINERS, IN_TIER, 'show-component-facts').executeTest(async (server) => {
      const environmentId = masters.operation(IN_TIER, APPLICATION_CONTAINERS.operationId).params[
        'environmentName'
      ];
      const { data, error } = await at(server.url, () =>
        APPLICATION_CONTAINERS.fetch({ query: { environmentId } }),
      );
      expect(error).toBeUndefined();
      const [deployment] = data?.deployments ?? [];
      expect(deployment?.applicationName).toBeTruthy();
      expect(deployment?.environmentName).toBe(environmentId);
      expect(deployment?.containerName).toBeTruthy();
    }));

  it('show-project-deployments: the tier’s deployments, with version, status, service and timestamps', () =>
    given(PROJECT_TIER_DEPLOYMENTS, IN_TIER, 'show-project-deployments').executeTest(
      async (server) => {
        const environmentId = masters.operation(IN_TIER, PROJECT_TIER_DEPLOYMENTS.operationId)
          .params['environmentName'];
        const { data, error } = await at(server.url, () =>
          PROJECT_TIER_DEPLOYMENTS.fetch({ query: { environmentId } }),
        );
        expect(error).toBeUndefined();
        const [deployment] = data?.deployments ?? [];
        expect(deployment?.id).toBeTruthy();
        expect(deployment?.applicationName).toBeTruthy();
        expect(deployment?.environmentName).toBe(environmentId);
        expect(deployment?.version).toBeTruthy();
        expect(deployment?.status).toBe('ACTIVE');
        expect(deployment?.containerName).toBeTruthy();
        expect(deployment?.createdAt).toBeTruthy();
      },
    ));

  it.skipIf(!isRecorded(HOMES, SERVICE_HOMES.operationId, masters))(
    'show-project-deployments: where each deployed service runs, on Docker or at nodes-control',
    () =>
      given(SERVICE_HOMES, HOMES, 'show-project-deployments').executeTest(async (server) => {
        const { data, error } = await at(server.url, () => SERVICE_HOMES.fetch({}));
        expect(error).toBeUndefined();
        const services = data?.services ?? [];
        expect(services.length).toBeGreaterThan(0);
        expect(services.every((row) => !!row.service && !!row.applicationName && !!row.home)).toBe(
          true,
        );
      }),
  );

  it.skipIf(!isRecorded(PUBLIC_INGRESS, PUBLIC_EDGE.operationId, masters))(
    'show-public-edge: a path that is live, down, undeclared and not public',
    () =>
      given(PUBLIC_EDGE, PUBLIC_INGRESS, 'show-public-edge').executeTest(async (server) => {
        const { data, error } = await at(server.url, () => PUBLIC_EDGE.fetch({}));
        expect(error).toBeUndefined();
        expect(data?.state).toBe('ok');
        expect(data?.paths.map((path) => pathState(path, true))).toEqual([
          'not public',
          'down',
          'live',
          'undeclared',
        ]);
      }),
  );

  it.skipIf(!isRecorded(ON_DEMAND, PUBLIC_EDGE.operationId, masters))(
    'show-public-edge: a path that opens on demand is closed, not down',
    () =>
      given(PUBLIC_EDGE, ON_DEMAND, 'show-public-edge').executeTest(async (server) => {
        const { data, error } = await at(server.url, () => PUBLIC_EDGE.fetch({}));
        expect(error).toBeUndefined();
        expect(data?.paths.map((path) => pathState(path, true))).toEqual(['closed']);
      }),
  );

  it('show-service-move: one under way, one that failed and one that went well', () =>
    given(SERVICE_MOVES, MOVED, 'show-service-move').executeTest(async (server) => {
      const { data, error } = await at(server.url, () => SERVICE_MOVES.fetch({}));
      expect(error).toBeUndefined();
      const moves = data?.moves ?? [];
      const testing = moveOf('dev-contract-app', moves);
      expect(testing).toMatchObject({ step: 'testing', result: null, to: 'workstation' });
      expect(testing && isMoving(testing)).toBe(true);
      expect(moveOf('dev-contract-failed', moves)).toMatchObject({
        step: 'done',
        result: 'failed',
        reason: 'contract-failed did not answer on workstation: it answered 502',
      });
      expect(moveOf('dev-contract-moved', moves)).toMatchObject({ result: 'moved', reason: null });
    }));

  /** The recorded move of `state`, sent as recorded. */
  const moveIn = (
    state: string,
    interaction: InteractionSlug,
    check?: true,
    consumes?: readonly string[],
  ) => {
    const { params } = masters.operation(state, MOVE_SERVICE.operationId);
    return given(MOVE_SERVICE, state, interaction, consumes).executeTest((server) =>
      at(server.url, () =>
        MOVE_SERVICE.fetch({
          path: { applicationId: params['applicationName'] },
          query: { environment: params['environmentName'] },
          body: check ? { node: params['node'], check } : { node: params['node'] },
        }),
      ),
    );
  };

  it('check-service-move: the service can move to the node', async () => {
    const answered = await moveIn(CAN_MOVE_ASKED, 'check-service-move', true);
    expect(answered?.response?.status).toBe(200);
    expect(answered?.data?.id).toBeNull();
    expect(answered?.data && nodeAnswer(answered.data)).toEqual({ kind: 'fits' });
  });

  it('check-service-move: refused, with the reason', async () => {
    const answered = await moveIn(
      KEEPS_DATA,
      'check-service-move',
      true,
      MOVE_SERVICE.errorConsumes,
    );
    expect(answered?.response?.status).toBe(409);
    expect((answered?.error as { message?: string } | undefined)?.message).toBe(
      'contract-app keeps data on n1, in the volume contract-data, so it stays there.',
    );
  });

  it('move-service: the move begins', async () => {
    const answered = await moveIn(CAN_MOVE, 'move-service');
    expect(answered?.response?.status).toBe(202);
    expect(answered?.data).toMatchObject({ step: 'checking', result: null });
    expect(answered?.data?.id).toBeTruthy();
  });
});
