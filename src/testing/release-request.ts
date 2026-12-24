import type { ReleaseRequestEntry } from '$core/projects/projects.consumes';
import type {
  ApprovalRequirement,
  MovedReleaseRequestSource,
  ReleaseAutomation,
  ReleaseAutomationsAnswer,
  ReleaseRequest,
  ReleaseSource,
} from '$core/release-requests/release-request.consumes';
import type { RepositoryReleaseRequest } from '$core/release-requests/repository-release-requests.consumes';
import { releaseGoldenMasters } from './golden-masters';

/**
 * Release requests and their automations for the unit specs, from qits-release's own recordings and
 * in the generated types (qits-5158): a case changes the fields it needs, and one that names a field
 * the contract does not have does not compile.
 */

/** The request `getReleaseRequest` recorded in `state`. */
export const recordedRequest = (state: string): ReleaseRequest =>
  releaseGoldenMasters.body<{ request: ReleaseRequest }>(state, 'getReleaseRequest').request;

/**
 * A request with `overrides`: the recorded one with a green build (READY, folded, `main` and
 * `ticket/qits-12`, no approval required, nothing released).
 */
export const releaseRequest = (overrides: Partial<ReleaseRequest> = {}): ReleaseRequest => ({
  ...recordedRequest('a mirrored release request with a green build'),
  ...overrides,
});

/**
 * A row of a project's list with `overrides`: the recorded one, FOLDED, which carries `main`,
 * `ticket/qits-12` and `ticket/qits-13`.
 */
export const listedRequest = (
  overrides: Partial<ReleaseRequestEntry> = {},
): ReleaseRequestEntry => ({
  ...releaseGoldenMasters.body<{ requests: ReleaseRequestEntry[] }>(
    'a release request named by its readable ids',
    'listProjectReleaseRequests',
  ).requests[0],
  ...overrides,
});

/** The recorded answer of `listReleaseRequestAutomations`: one row, `CLI tapes`, FAILED. */
export const recordedAutomations = (): ReleaseAutomationsAnswer =>
  releaseGoldenMasters.body<ReleaseAutomationsAnswer>(
    'a release request carrying a dependency bump',
    'listReleaseRequestAutomations',
  );

/** An automation's row with `overrides`: the recorded one, without its detail. */
export const automation = (overrides: Partial<ReleaseAutomation> = {}): ReleaseAutomation => ({
  ...recordedAutomations().automations[0],
  detail: null,
  ...overrides,
});

/**
 * `value` as an answer with `gaps` in it: a field at `undefined` is absent, one at `null` is null,
 * whatever the contract says of it. For the cases that prove the app reads an older service's
 * answer; every other case names its fields in the builders above.
 */
export const answerWithGaps = <T extends object>(
  value: T,
  gaps: { readonly [K in keyof T]?: null | undefined },
): T => JSON.parse(JSON.stringify({ ...value, ...gaps }));

/** A source branch `name`: the recorded `ticket/qits-12`, which counts toward the freeze. */
export const branchSource = (
  name: string,
  overrides: Partial<ReleaseSource> = {},
): ReleaseSource => ({
  ...releaseRequest().sources[1],
  name,
  ref: `refs/heads/${name}`,
  ...overrides,
});

/** The recorded `main`, which never counts toward the freeze. */
export const mainSource = (): ReleaseSource => releaseRequest().sources[0];

/** The recorded move of `ticket/qits-13` out of csa-rr-1 into csa-rr-2, queued behind it. */
export const recordedMove = (): MovedReleaseRequestSource =>
  releaseGoldenMasters.body<MovedReleaseRequestSource>(
    'a folded release request with two branches',
    'moveReleaseRequestSource',
  );

/**
 * A frozen request with one queued behind it, which qits-release does not record: csa-rr-1 as the
 * recorded move left it (csa-rr-2 queued next), its freeze full with three counted branches.
 */
export const frozenRequest = (overrides: Partial<ReleaseRequest> = {}): ReleaseRequest => ({
  ...recordedMove().from,
  sources: [
    mainSource(),
    ...['ticket/qits-12', 'ticket/qits-14', 'epic/qits-15'].map((name) => branchSource(name)),
  ],
  featureFreeze: { features: 3, threshold: 3, frozen: true, source: 'PLATFORM' },
  sourceMoves: [],
  ...overrides,
});

/** The recorded request queued behind {@link frozenRequest}: csa-rr-2, `main` and one branch. */
export const queuedRequest = (overrides: Partial<ReleaseRequest> = {}): ReleaseRequest => ({
  ...recordedMove().to,
  sourceMoves: [],
  ...overrides,
});

/** The recorded requirement of a person's review, open. */
export const manualReview = (
  overrides: Partial<ApprovalRequirement> = {},
): ApprovalRequirement => ({
  ...releaseGoldenMasters.body<{ request: ReleaseRequest }>(
    'a release request waiting for approval by a person',
    'declineReleaseRequest',
  ).request.approvalRequirements[0],
  ...overrides,
});

/**
 * A request a person must approve: the recorded one with a green build, FOLDED on its open
 * approval gate (qits-release records the approval's answers, not the request before them).
 */
export const requestAwaitingApproval = (
  overrides: Partial<ReleaseRequest> = {},
): ReleaseRequest => {
  const green = releaseRequest();
  return {
    ...green,
    state: 'FOLDED',
    approvalRequired: true,
    approvalState: 'WAITING',
    approvalRequirements: [manualReview()],
    qualityGates: green.qualityGates.map((gate) =>
      gate.kind === 'approval' ? { ...gate, state: 'PENDING', detail: null } : gate,
    ),
    ...overrides,
  };
};

/**
 * A project's requests in six states, five of them pending, in the order answered: PENDING,
 * RELEASED, READY, REJECTED (a red build), CONFLICTED, FINALIZED. No recording lists so many: each
 * is its state's recording under an id of its own, the conflicted one the recorded PENDING request
 * with a conflict.
 */
export function requestsInEveryState(): ReleaseRequestEntry[] {
  const [pending, finalized] = releaseGoldenMasters.body<{ requests: ReleaseRequestEntry[] }>(
    'a project with a finalized release request',
    'listProjectReleaseRequests',
  ).requests;
  return [
    { ...pending, qualifiedId: 'csa-rr-6' },
    {
      ...recordedRequest('a released request whose deploy is held for a ticket'),
      qualifiedId: 'csa-rr-5',
    },
    { ...releaseRequest(), qualifiedId: 'csa-rr-4' },
    {
      ...recordedRequest('a mirrored release request whose build failed'),
      qualifiedId: 'csa-rr-3',
    },
    {
      ...pending,
      qualifiedId: 'csa-rr-2',
      state: 'CONFLICTED',
      detail: 'The sources cannot be folded: README.md',
      conflict: { conflicts: [{ path: 'README.md' }] },
    },
    finalized,
  ];
}

/** The release of {@link repositoryHistory} that has not reached `main`: its newest version. */
export const NEWEST_RELEASE = '2026.1210.93000';

/**
 * One repository's closed requests, newest first: csa-rr-3 withdrawn, csa-rr-2 released as
 * {@link NEWEST_RELEASE}, csa-rr-1 finalized as recorded. Each is its state's recording under an
 * id of its own.
 */
export function repositoryHistory(): RepositoryReleaseRequest[] {
  const { requests } = releaseGoldenMasters.body<{ requests: RepositoryReleaseRequest[] }>(
    'a project with a finalized release request',
    'listRepositoryReleaseRequests',
  );
  return [
    {
      ...releaseGoldenMasters.body<{ request: ReleaseRequest }>(
        'a folded release request with two branches',
        'withdrawReleaseRequest',
      ).request,
      qualifiedId: 'csa-rr-3',
    },
    {
      ...recordedRequest('a released request whose deploy is held for a ticket'),
      qualifiedId: 'csa-rr-2',
      version: NEWEST_RELEASE,
    },
    ...requests.filter((request) => request.state === 'FINALIZED'),
  ];
}
