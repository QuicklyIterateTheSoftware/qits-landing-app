import type { GoldenMasters, GoldenOperation } from '@qits/angular/testing';

/**
 * qits-release-service's answers, as this app relies on them (epic qits-3367, feature qits-3380).
 *
 * THE SERVICE PUBLISHES NO GOLDEN MASTERS YET (its `.config/qits/release.yml` says so: its document
 * is `docs/planned/openapi.yml` until its routes have them). Until it does, this file stands in for
 * `@qits/release-golden-masters`: the same shape `goldenMasters()` reads (state, params, operation,
 * path, query, status, body, and the frozen ids and instants the matchers come from), written by
 * hand from the service's Go views (`internal/requests/view.go`, `internal/checkout/views.go`,
 * `internal/shadow/compare.go`). The pact built from it (`pacts/qits-landing-app_qits-release-service.json`)
 * names provider states the service does not have yet, so its provider side cannot verify it until
 * it records these states. When it publishes its golden masters, replace this file with
 * `goldenMasters('@qits/release-golden-masters', 'qits-release')` and let the recordings win.
 *
 * The ids are the other providers' frozen ids where the views meet: the Java request and its
 * repository are qits-projects' "a project with release requests in every state" (request
 * `…0003`, repository `…0002`), the target is qits-system's "a connected target with leases"
 * (`…0001`, named `lab`), so a page shows them together.
 */

const PROVIDER = 'qits-release';

/** The Java request every pair mirrors, and its repository (qits-projects' frozen ids). */
export const JAVA_REQUEST_ID = '00000000-0000-4000-8000-000000000003';
export const REPO_ID = '00000000-0000-4000-8000-000000000002';
/** The mirror request (this service's id). */
export const MIRROR_ID = '00000000-0000-4000-8000-000000000011';
/** qits-system's recorded target (`lab`). */
export const TARGET_ID = '00000000-0000-4000-8000-000000000001';

const PAIR_IDS = ['$.pairs[*].repoId', '$.pairs[*].java.id', '$.pairs[*].release.id'];
const PAIR_INSTANTS = [
  '$.pairs[*].openedAt',
  '$.pairs[*].java.verdictAt',
  '$.pairs[*].release.verdictAt',
];
const REQUEST_IDS = ['$.request.id', '$.request.repoId', '$.request.projectId'];
const REQUEST_INSTANTS = [
  '$.request.createdAt',
  '$.request.updatedAt',
  '$.checkout.volume.updatedAt',
  '$.checkout.worktrees[*].updatedAt',
  '$.checkout.steps[*].createdAt',
  '$.checkout.steps[*].startedAt',
  '$.checkout.steps[*].finishedAt',
];

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

interface Recorded {
  readonly operationId: string;
  readonly path: string;
  readonly query?: Readonly<Record<string, string>>;
  readonly status: number;
  readonly body: Json;
  readonly ids: readonly string[];
  readonly instants: readonly string[];
}

interface State {
  readonly name: string;
  readonly params: Readonly<Record<string, string>>;
  readonly operations: readonly Recorded[];
}

const FOLD = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const SOURCE_SHA = 'f00dfeedc0ffee00112233445566778899aabbcc';
const AT = '2026-12-08T16:50:00Z';

/** One side of a pair. */
function side(
  id: string | null,
  qualifiedId: string | null,
  state: string | null,
  verdict: 'GREEN' | 'RED' | null,
  seconds: number | null,
): { [key: string]: Json } {
  return {
    id,
    qualifiedId,
    state,
    foldSha: id ? FOLD : null,
    verdict,
    verdictAt: verdict ? '2026-12-08T16:58:20Z' : null,
    secondsToVerdict: seconds,
  };
}

/** A pair of the Java request with its mirror, the new service's side in `buildState`. */
function pair(
  java: { verdict: 'GREEN' | 'RED' | null; seconds: number | null },
  release: {
    state: string;
    buildState: string;
    verdict: 'GREEN' | 'RED' | null;
    seconds: number | null;
  },
  same: boolean | null,
): { [key: string]: Json } {
  return {
    repoId: REPO_ID,
    repoName: 'contract-suite-app',
    projectId: '00000000-0000-4000-8000-000000000001',
    openedAt: AT,
    java: side(JAVA_REQUEST_ID, 'contract-suite-app-rr-1', 'PENDING', java.verdict, java.seconds),
    release: {
      ...side(MIRROR_ID, 'csa-rr-1', release.state, release.verdict, release.seconds),
      buildState: release.buildState,
    },
    same,
    detail: null,
  };
}

/** One step run of the fold's worktree (`11`, at move 2). */
function step(
  id: number,
  position: number,
  phase: string,
  name: string,
  state: string,
  more: { [key: string]: Json } = {},
): { [key: string]: Json } {
  const started = state !== 'QUEUED' && state !== 'OWED';
  const finished = ['SUCCEEDED', 'FAILED', 'SKIPPED'].includes(state);
  return {
    id,
    worktreeId: 11,
    generation: 2,
    position,
    phase,
    step: name,
    owner: 'rel-csa-rr-1',
    sha: FOLD,
    state,
    attempt: 1,
    leaseId: started ? `00000000-0000-4000-8000-0000000001${String(id).padStart(2, '0')}` : null,
    memoryMb: started ? 0 : null,
    targetId: started ? TARGET_ID : null,
    exitCode: finished ? (state === 'FAILED' ? 1 : 0) : null,
    oomKilled: finished ? false : null,
    detail: null,
    createdAt: '2026-12-08T16:51:00Z',
    startedAt: started ? '2026-12-08T16:51:05Z' : null,
    finishedAt: finished ? '2026-12-08T16:52:15Z' : null,
    ...more,
  };
}

/** The steps every fold runs first: checkout and dependencies, both done. */
const PREPARED = [
  step(103, 1, 'dependencies', 'npm ci', 'SUCCEEDED'),
  step(102, 0, 'checkout', 'checkout', 'SUCCEEDED'),
  // An earlier move's run of the same step: the panel shows only the current move's.
  { ...step(90, 0, 'checkout', 'checkout', 'SUCCEEDED'), generation: 1 },
];

/** The request with its checkout, in `state`, its fold's gates and steps as given. */
function mirror(
  state: string,
  gates: readonly { [key: string]: Json }[],
  checkout: { [key: string]: Json },
): Json {
  return {
    request: {
      id: MIRROR_ID,
      qualifiedId: 'csa-rr-1',
      projectId: '00000000-0000-4000-8000-000000000001',
      repoId: REPO_ID,
      state,
      detail: null,
      mergedSha: state === 'PENDING' ? null : FOLD,
      qualityGates: [...gates],
      createdAt: AT,
      updatedAt: AT,
    },
    checkout,
  };
}

/** The volume held on the recorded target. */
const HELD = {
  workKey: 'rel-csa-rr-1',
  state: 'HELD',
  targetId: TARGET_ID,
  syncedSha: FOLD,
  attempts: 1,
  detail: null,
  updatedAt: AT,
};

/** The fold's worktree and a source's, at move 2. */
function worktrees(foldState: string): { [key: string]: Json }[] {
  return [
    {
      id: 11,
      kind: 'FOLD',
      name: 'fold',
      path: '/workspace/fold',
      branch: 'rel/csa-rr-1/fold',
      generation: 2,
      wantedSha: FOLD,
      sha: FOLD,
      state: foldState,
      detail: null,
      updatedAt: AT,
    },
    {
      id: 12,
      kind: 'SOURCE',
      name: 'ticket-qits-12-1f2e3d',
      path: '/workspace/src/ticket-qits-12-1f2e3d',
      branch: 'ticket/qits-12',
      generation: 1,
      wantedSha: SOURCE_SHA,
      sha: SOURCE_SHA,
      state: 'READY',
      detail: null,
      updatedAt: AT,
    },
  ];
}

const gate = (kind: string, label: string, state: string, detail: string | null = null) => ({
  kind,
  label,
  state,
  detail,
});

const PASSED_AUTOMATIONS = gate('AUTOMATIONS', 'Automations', 'PASSED');

/** `listShadowPairs` of the repository, answering `pairs`. */
const pairsOf = (pairs: Json[]): Recorded => ({
  operationId: 'listShadowPairs',
  path: '/release/api/shadow/requests',
  query: { repoId: REPO_ID },
  status: 200,
  body: { pairs },
  ids: PAIR_IDS,
  instants: PAIR_INSTANTS,
});

/** `getReleaseRequest` of the mirror, answering `body`. */
const requestOf = (body: Json): Recorded => ({
  operationId: 'getReleaseRequest',
  path: '/release/api/repositories/{repoId}/release-requests/{requestId}',
  status: 200,
  body,
  ids: REQUEST_IDS,
  instants: REQUEST_INSTANTS,
});

const PARAMS = { repoId: REPO_ID, requestId: MIRROR_ID, javaRequestId: JAVA_REQUEST_ID };

const GREEN_PAIR = pair(
  { verdict: 'GREEN', seconds: 500 },
  { state: 'READY', buildState: 'GREEN', verdict: 'GREEN', seconds: 310 },
  true,
);

/** qits-projects' frozen project id: the project of the Java request's repository. */
export const PROJECT_ID = '00000000-0000-4000-8000-000000000001';

/**
 * `listProjectReleaseRequests?state=all` of the project (qits-3653): a FINALIZED request of the
 * repository, opened at 10:00, its build verdict at 10:10, approved at 10:40 and on main at 11:00
 * (an hour, half of it waiting on the approval), and an open one with no version yet.
 */
const projectRequests: Recorded = {
  operationId: 'listProjectReleaseRequests',
  path: '/release/api/projects/{projectId}/release-requests',
  query: { state: 'all' },
  status: 200,
  body: {
    requests: [
      {
        id: '00000000-0000-4000-8000-000000000012',
        qualifiedId: 'contract-rr-2',
        repoId: REPO_ID,
        state: 'READY',
        version: null,
        createdAt: '2026-12-09T12:00:00Z',
        buildVerdict: null,
        approvalRequired: true,
        approvedAt: null,
        mergedToMainAt: null,
      },
      {
        id: MIRROR_ID,
        qualifiedId: 'contract-rr-1',
        repoId: REPO_ID,
        state: 'FINALIZED',
        version: '2026.1209.104500',
        createdAt: '2026-12-09T10:00:00Z',
        buildVerdict: {
          sha: FOLD,
          state: 'GREEN',
          reason: null,
          stepRunId: 105,
          detail: null,
          updatedAt: '2026-12-09T10:10:00Z',
        },
        approvalRequired: true,
        approvedAt: '2026-12-09T10:40:00Z',
        mergedToMainAt: '2026-12-09T11:00:00Z',
      },
    ],
  },
  ids: ['$.requests[*].id', '$.requests[*].repoId'],
  instants: [
    '$.requests[*].createdAt',
    '$.requests[*].buildVerdict.updatedAt',
    '$.requests[*].approvedAt',
    '$.requests[*].mergedToMainAt',
  ],
};

const STATES: readonly State[] = [
  {
    name: 'a project with a finalized release request',
    params: { projectId: PROJECT_ID, repoId: REPO_ID },
    operations: [projectRequests],
  },
  {
    name: 'no mirrored release request',
    params: { repoId: REPO_ID },
    // The repository's pairs, and the whole run's (no `repoId`).
    operations: [pairsOf([]), { ...pairsOf([]), query: {} }],
  },
  {
    name: 'a release request the shadow run could not mirror',
    params: { repoId: REPO_ID, javaRequestId: JAVA_REQUEST_ID },
    operations: [
      pairsOf([
        {
          ...pair(
            { verdict: null, seconds: null },
            { state: '', buildState: '', verdict: null, seconds: null },
            null,
          ),
          release: { ...side(null, null, null, null, null), buildState: null },
          detail: 'The repository has no short slug yet (NO_SHORT_SLUG).',
        },
      ]),
    ],
  },
  {
    name: 'a mirrored release request waiting for its volume',
    params: PARAMS,
    operations: [
      pairsOf([
        pair(
          { verdict: null, seconds: null },
          { state: 'PENDING', buildState: 'WAITING', verdict: null, seconds: null },
          null,
        ),
      ]),
      requestOf(
        mirror('PENDING', [], {
          volume: {
            workKey: 'rel-csa-rr-1',
            state: 'COMMISSIONING',
            targetId: null,
            syncedSha: null,
            attempts: 2,
            detail: 'No target has room for the volume yet.',
            updatedAt: AT,
          },
          worktrees: [],
          steps: [],
        }),
      ),
    ],
  },
  {
    name: 'a mirrored release request building on release memory',
    params: PARAMS,
    operations: [
      pairsOf([
        pair(
          { verdict: null, seconds: null },
          { state: 'FOLDED', buildState: 'RUNNING', verdict: null, seconds: null },
          null,
        ),
      ]),
      requestOf(
        mirror('FOLDED', [PASSED_AUTOMATIONS, gate('BUILD', 'Build', 'PENDING')], {
          volume: HELD,
          worktrees: worktrees('READY'),
          steps: [
            step(105, 3, 'build', 'submit reports', 'QUEUED'),
            step(104, 2, 'build', 'npm test', 'RUNNING', { memoryMb: 2048 }),
            ...PREPARED,
          ],
        }),
      ),
    ],
  },
  {
    name: 'a mirrored release request waiting for release memory',
    params: PARAMS,
    operations: [
      pairsOf([
        pair(
          { verdict: null, seconds: null },
          { state: 'FOLDED', buildState: 'RUNNING', verdict: null, seconds: null },
          null,
        ),
      ]),
      requestOf(
        mirror('FOLDED', [PASSED_AUTOMATIONS, gate('BUILD', 'Build', 'PENDING')], {
          volume: HELD,
          worktrees: worktrees('READY'),
          steps: [
            step(104, 2, 'build', 'npm test', 'STARTING', {
              memoryMb: 4096,
              targetId: null,
              leaseId: null,
            }),
            ...PREPARED,
          ],
        }),
      ),
    ],
  },
  {
    name: 'a mirrored release request whose build failed',
    params: { ...PARAMS, stepRunId: '104' },
    operations: [
      pairsOf([
        pair(
          { verdict: 'GREEN', seconds: 500 },
          { state: 'REJECTED', buildState: 'RED', verdict: 'RED', seconds: 240 },
          false,
        ),
      ]),
      requestOf(
        mirror(
          'REJECTED',
          [PASSED_AUTOMATIONS, gate('BUILD', 'Build', 'FAILED', 'npm test failed: MEMORY')],
          {
            volume: HELD,
            worktrees: worktrees('READY'),
            steps: [
              step(104, 2, 'build', 'npm test', 'FAILED', {
                memoryMb: 2048,
                exitCode: 137,
                oomKilled: true,
                detail: 'The kernel stopped the step: it used more than 2048 MB.',
              }),
              ...PREPARED,
            ],
          },
        ),
      ),
      {
        operationId: 'getReleaseRequestStepLog',
        path: '/release/api/repositories/{repoId}/release-requests/{requestId}/steps/{stepRunId}/log',
        status: 200,
        body: {
          stepRunId: 104,
          text:
            '2026-12-08T16:53:01.000000000Z > npm test\n' +
            '2026-12-08T16:55:40.000000000Z Killed\n',
          truncated: false,
          next: '2026-12-08T16:55:40.000000000Z',
          source: 'STORED',
        },
        ids: [],
        instants: [],
      },
    ],
  },
  {
    name: 'a mirrored release request blocked by a step it cannot run',
    params: PARAMS,
    operations: [
      pairsOf([
        pair(
          { verdict: 'GREEN', seconds: 500 },
          { state: 'FOLDED', buildState: 'BLOCKED', verdict: null, seconds: null },
          null,
        ),
      ]),
      requestOf(
        mirror('FOLDED', [PASSED_AUTOMATIONS, gate('BUILD', 'Build', 'PENDING')], {
          volume: HELD,
          worktrees: worktrees('READY'),
          steps: [
            step(104, 2, 'build', 'build image', 'OWED', {
              detail:
                'Building images needs BuildKit and a credential, which a build step does not get yet.',
            }),
            ...PREPARED,
          ],
        }),
      ),
    ],
  },
  {
    name: 'a mirrored release request with a green build',
    params: PARAMS,
    operations: [
      pairsOf([GREEN_PAIR]),
      // The whole run's pairs, for the project's list and the Shadow run page.
      { ...pairsOf([GREEN_PAIR]), query: {} },
      requestOf(
        mirror(
          'READY',
          [
            PASSED_AUTOMATIONS,
            gate('BUILD', 'Build', 'PASSED'),
            gate('APPROVAL', 'Approval', 'PASSED'),
          ],
          {
            volume: HELD,
            worktrees: worktrees('READY'),
            steps: [
              step(105, 3, 'build', 'submit reports', 'SUCCEEDED'),
              step(104, 2, 'build', 'npm test', 'SUCCEEDED', { memoryMb: 2048 }),
              ...PREPARED,
            ],
          },
        ),
      ),
      {
        operationId: 'getShadowSummary',
        path: '/release/api/shadow/summary',
        status: 200,
        body: {
          pairs: 1,
          bothVerdicts: 1,
          sameVerdict: 1,
          differentVerdict: 0,
          java: { medianSecondsToVerdict: 500, meanSecondsToVerdict: 500 },
          release: { medianSecondsToVerdict: 310, meanSecondsToVerdict: 310 },
          releaseFirst: 1,
        },
        ids: [],
        instants: [],
      },
    ],
  },
];

/** The recorded operation, or a throw naming the state and operation, as `goldenMasters()` does. */
function recorded(
  state: string,
  operationId: string,
  query?: string,
): {
  readonly node: State;
  readonly op: Recorded;
} {
  const node = STATES.find((s) => s.name === state);
  const ops = node?.operations.filter((o) => o.operationId === operationId) ?? [];
  const op =
    query === undefined ? ops[0] : ops.find((o) => Object.keys(o.query ?? {}).length === 0);
  if (!node || !op) {
    throw new Error(`${PROVIDER}'s golden masters record no '${operationId}' in state '${state}'`);
  }
  return { node, op };
}

/** `golden` with `operationId` read as its whole-run form (no `repoId`). */
export const ALL_PAIRS = 'listShadowPairs';

function operationOf(node: State, op: Recorded): GoldenOperation {
  return {
    state: node.name,
    params: { ...node.params },
    operationId: op.operationId,
    method: 'GET',
    path: op.path,
    query: { ...(op.query ?? {}) },
    body: undefined,
    headers: {},
    status: op.status,
    file: `${node.name}/${op.operationId}.json`,
    responseHeaders: {},
    ids: new Set(op.ids),
    instants: new Set(op.instants),
    listFilteredTo: null,
  };
}

/**
 * The stand-in for qits-release's golden masters. `operation`/`body` answer the first recording of
 * an operation in a state; for the state that records `listShadowPairs` twice, the repository's
 * read comes first and {@link allPairs} gives the whole run's.
 */
export const releaseGoldenMasters: GoldenMasters = {
  operation(state, operationId) {
    const { node, op } = recorded(state, operationId);
    return operationOf(node, op);
  },
  body(state, operationId) {
    return structuredClone(recorded(state, operationId).op.body) as never;
  },
  text(state, operationId) {
    return JSON.stringify(recorded(state, operationId).op.body);
  },
};

/** The same masters, answering `listShadowPairs` with its whole-run recording (no `repoId`). */
export const releaseGoldenMastersOfRun: GoldenMasters = {
  operation(state, operationId) {
    const { node, op } = recorded(state, operationId, operationId === ALL_PAIRS ? '' : undefined);
    return operationOf(node, op);
  },
  body(state, operationId) {
    return structuredClone(
      recorded(state, operationId, operationId === ALL_PAIRS ? '' : undefined).op.body,
    ) as never;
  },
  text(state, operationId) {
    return JSON.stringify(recorded(state, operationId).op.body);
  },
};
