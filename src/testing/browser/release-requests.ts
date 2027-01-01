import { recorded } from '@qits/angular/testing/browser';
import type {
  ProjectReleaseRequest,
  ReleaseArtifactsDto,
  ReleaseAutomationsDto,
  ReleasePlacementDto,
  ReleaseQualityGateDto,
  ReleaseQueueDto,
  ReleaseRequestCommitsDto,
  ReleaseRequestDto,
  ReleaseRequestSourceDto,
  ListReleaseRequestThreadsResponses,
  StartReleaseRequestThreadResponses,
} from '../../app/api/release';
import { actingAgent } from './acting-agents';
import { goldenMaster } from './golden-master';

/**
 * Release requests for the browser specs, from qits-release's own recordings (qits-5158). A case
 * qits-release records is that recording as it is. One it does not record (a conflicted request, a
 * frozen one with the next queued, an obsolete one, …) is a recorded request with the fields that
 * make the case: {@link over} takes them as `Partial<ReleaseRequestDto>`, so a field the contract
 * does not have does not compile. Such an answer is registered as a recording of the operation it
 * answers, in a state the pact uses it in, which is where the route ledger and a freeze's calls name
 * it.
 *
 * Every base is a (state, operation) the committed pact uses (`vitest-browser.config.ts`), so the
 * provider verifies it. The recorded requests are `csa-rr-<n>` of `contract-suite-app`.
 */

const FOLDED = 'a folded release request with two branches';
const APPROVAL = 'a release request waiting for approval by a person';
const APPROVED = 'a release request approved by a person';
const FINALIZED = 'a project with a finalized release request';
const BUILD_FAILED = 'a mirrored release request whose build failed';
const BUMP = 'a release request carrying a dependency bump';

/** The version the recorded "a folded release request on a released version" is compared with. */
const RELEASED_BASE = '2026.1208.170000';

/** qits-release's repository name, as `golden-master.ts` names it. */
const PROVIDER = 'qits-release-service';

const read = <T>(state: string, operationId: string) =>
  goldenMaster<T>(state, operationId, 'qits-release');

/** The request `operationId` answered in `state`. */
const requestIn = async (state: string, operationId: string): Promise<ReleaseRequestDto> =>
  (await read<{ request: ReleaseRequestDto }>(state, operationId)).request;

const over = (
  request: ReleaseRequestDto,
  fields: Partial<ReleaseRequestDto>,
): ReleaseRequestDto => ({ ...request, ...fields });

/** `answer`, registered as a recording of `operationId` in `state`. */
const register = <T extends object>(state: string, operationId: string, answer: T): T =>
  recorded(answer, { provider: PROVIDER, state, operationId });

/** The recorded branch source with another `name`; it counts toward the freeze. */
const branch = (recordedBranch: ReleaseRequestSourceDto, name: string) => ({
  ...recordedBranch,
  name,
  ref: `refs/heads/${name}`,
});

/** `gates` with `fields` on the one of `kind`. */
const withGate = (
  gates: readonly ReleaseQualityGateDto[],
  kind: string,
  fields: Partial<ReleaseQualityGateDto>,
): ReleaseQualityGateDto[] =>
  gates.map((gate) => (gate.kind === kind ? { ...gate, ...fields } : gate));

/** What `request` waits for, wherever it says so, as qits-release words its `now`. */
const waiting = (
  { queue, placement }: ReleaseRequestDto,
  wait: ReleasePlacementDto['wait'],
  reason: string,
  group: ReleaseQueueDto['group'] = 'WAITING',
): Partial<ReleaseRequestDto> => ({
  queue: { ...queue, group, reason },
  placement: { ...placement, wait, detail: reason },
  now: `${wait}: ${reason}`,
});

/** Recorded: FOLDED at a fold of `ticket/qits-12` and `ticket/qits-13`. */
const folded = () => requestIn(FOLDED, 'getReleaseRequestByRef');

/** Recorded: READY, its build passed, approved by a person for this fold (`SHA`). */
const ready = () => requestIn(APPROVAL, 'approveReleaseRequest');

/** Recorded: READY, upgraded to whole-request approval (`REQUEST`). */
const requestApproved = () => requestIn(APPROVED, 'approveReleaseRequest');

/** Recorded: FOLDED, pre-approved by a person for this fold (`SHA`) without requirements. */
const preApproved = () => requestIn(FOLDED, 'approveReleaseRequest');

/** Recorded: FOLDED, approval revoked (`WAITING`, `approvedKind: null`). */
const approvalRevoked = () => requestIn(APPROVED, 'revokeReleaseRequestApproval');

/** Recorded: REJECTED, its build red at step 104. */
const rejected = () => requestIn(BUILD_FAILED, 'rerunReleasePipelinePhase');

/** Recorded: WITHDRAWN. */
const withdrawn = () => requestIn(FOLDED, 'withdrawReleaseRequest');

/** Recorded: a project's two requests, one PENDING, one FINALIZED. */
async function listed(position: 0 | 1): Promise<ReleaseRequestDto> {
  const operationId = 'listReleaseRequests';
  const { requests } = await read<{ requests: ReleaseRequestDto[] }>(FINALIZED, operationId);
  return requests[position];
}
const pending = () => listed(0);
const finalized = () => listed(1);

/** The recorded request with a fold of two branches, its build passed, a person's approval open. */
async function awaitingApproval(): Promise<ReleaseRequestDto> {
  const [request, fold] = await Promise.all([ready(), folded()]);
  const waits = 'Waits for a person to approve.';
  return over(request, {
    state: 'FOLDED',
    detail: waits,
    sources: fold.sources,
    mergedSha: fold.mergedSha,
    featureFreeze: fold.featureFreeze,
    approvalState: 'WAITING',
    approvedKind: null,
    approvedBy: null,
    approvedAt: null,
    approvalNote: null,
    approvalRequirements: request.approvalRequirements.map((requirement) => ({
      ...requirement,
      satisfied: false,
      satisfiedBy: null,
    })),
    qualityGates: withGate(request.qualityGates, 'approval', { state: 'PENDING', detail: waits }),
    pipeline: request.pipeline && {
      ...request.pipeline,
      gates: request.pipeline.gates.map((gate) =>
        gate.kind === 'APPROVAL' ? { ...gate, state: 'PENDING', detail: waits } : gate,
      ),
    },
    ...waiting(request, 'APPROVAL', `Waits for Approval: ${waits}`),
  });
}

/** {@link awaitingApproval}, its deploy held: who and why as recorded. */
async function deployHeld(): Promise<ReleaseRequestDto> {
  const [request, held] = await Promise.all([
    awaitingApproval(),
    requestIn(FOLDED, 'setReleaseRequestDeployHold'),
  ]);
  const { deployHold, deployHoldBy, deployHoldAt, deployHoldReason } = held;
  return over(request, { deployHold, deployHoldBy, deployHoldAt, deployHoldReason });
}

/** The names qits-release stored for the agents of `acting-agents.ts`, as it words them. */
const STORED = {
  standing: 'tok-project-agent-contract-developer',
  onItem: 'tok-workspace-agent-00000000-0000-4000-sHaoh_5sgQq4iNj6TLG3lg',
};

/**
 * READY, all of it by agents (qits-5274): the standing one asked beside a person and an item's agent,
 * approved, and holds the deploy; the item's agent moved a source here.
 */
async function byAgents(): Promise<ReleaseRequestDto> {
  const [request, fold, held, { from }, standing, onItem] = await Promise.all([
    ready(),
    folded(),
    requestIn(FOLDED, 'setReleaseRequestDeployHold'),
    move(),
    actingAgent('standing'),
    actingAgent('onItem'),
  ]);
  const participantDetails = [
    ...request.participantDetails,
    { name: STORED.standing, agentId: standing.agentId },
    { name: STORED.onItem, agentId: onItem.agentId },
  ];
  const sources = fold.sources.map((source) => {
    if (source.name === 'ticket/qits-12') {
      return { ...source, addedBy: STORED.standing, addedByAgentId: standing.agentId };
    }
    if (source.name === 'ticket/qits-13') {
      return { ...source, addedBy: STORED.onItem, addedByAgentId: onItem.agentId };
    }
    return source;
  });
  return over(request, {
    sources,
    mergedSha: fold.mergedSha,
    participants: participantDetails.map(({ name }) => name),
    participantDetails,
    sourceMoves: from.sourceMoves.map((moved) => ({
      ...moved,
      movedBy: STORED.onItem,
      movedByAgentId: onItem.agentId,
    })),
    approvedBy: STORED.standing,
    approvedByAgentId: standing.agentId,
    approvalRequirements: request.approvalRequirements.map((requirement) => ({
      ...requirement,
      satisfiedBy: requirement.satisfiedBy && {
        ...requirement.satisfiedBy,
        approver: STORED.standing,
        approverAgentId: standing.agentId,
        roles: ['agent'],
      },
    })),
    deployHold: true,
    deployHoldBy: STORED.standing,
    deployHoldByAgentId: standing.agentId,
    deployHoldAt: held.deployHoldAt,
    deployHoldReason: held.deployHoldReason,
  });
}

/**
 * READY, asked for by a person stored by their qits-idp user UUID (resolved via `listUserSubjects`
 * to their username and linked to `/people/:userId`).
 */
async function byPerson(): Promise<ReleaseRequestDto> {
  const [request, people] = await Promise.all([
    ready(),
    goldenMaster<{ subject: string; username: string }[]>(
      'an admin signed in to the CLI',
      'listUserSubjects',
      'qits-idp',
    ),
  ]);
  const subject = people[0].subject;
  return over(request, {
    participants: [subject],
    participantDetails: [{ name: subject, agentId: null }],
  });
}

/** {@link deployHeld} let go by the same person. */
const deployLetGo = async () =>
  over(await deployHeld(), { deployHold: false, deployHoldReason: null });

/** The recorded finalized request while its deploy still runs, released as `version`. */
async function released(version?: string): Promise<ReleaseRequestDto> {
  const request = await finalized();
  return over(request, {
    state: 'RELEASED',
    mergedToMainAt: null,
    version: version ?? request.version,
    release: request.release && {
      ...request.release,
      stage: 'DEPLOYING',
      version: version ?? request.release.version,
      tag: version ?? request.release.tag,
      deployState: 'PENDING',
      mergedSha: null,
      mergedAt: null,
    },
    qualityGates: withGate(request.qualityGates, 'deployment', { state: 'PENDING' }),
    pipeline: request.pipeline && {
      phases: request.pipeline.phases.map((phase) =>
        phase.phase === 'DEPLOY'
          ? {
              ...phase,
              state: 'RUNNING',
              runId: '00000000-0000-4000-8000-000000000041',
              finishedAt: null,
            }
          : phase,
      ),
      gates: request.pipeline.gates.map((gate) =>
        gate.kind === 'DEPLOYMENT' ? { ...gate, state: 'PENDING' } : gate,
      ),
    },
    ...waiting(request, 'DEPLOY', 'Released: waits for its deploy and for main to take its tag.'),
  });
}

/** The recorded finalized request, superseded by csa-rr-2 while it published (qits-2039). */
async function obsolete(): Promise<ReleaseRequestDto> {
  const [request, ended] = await Promise.all([released(), finalized()]);
  return over(request, {
    state: 'OBSOLETE',
    detail:
      `Superseded by release request csa-rr-2, which folds ${request.version} in and releases ` +
      'past it',
    supersededByQualifiedId: 'csa-rr-2',
    release: null,
    qualityGates: withGate(request.qualityGates, 'publish', { state: 'PENDING' }),
    pipeline: request.pipeline && {
      phases: request.pipeline.phases.map((phase) =>
        phase.phase === 'PUBLISH'
          ? { ...phase, state: 'RUNNING', finishedAt: null }
          : phase.phase === 'DEPLOY'
            ? { ...phase, state: 'PENDING', runId: null, startedAt: null }
            : phase,
      ),
      gates: request.pipeline.gates.map((gate) =>
        gate.kind === 'PUBLISH' ? { ...gate, state: 'PENDING' } : gate,
      ),
    },
    queue: ended.queue,
    placement: ended.placement,
    now: ended.now,
  });
}

/** The recorded move's answer: `ticket/qits-13` out of csa-rr-1, into csa-rr-2 behind it. */
const move = () =>
  read<{ from: ReleaseRequestDto; to: ReleaseRequestDto }>(FOLDED, 'moveReleaseRequestSource');

/** csa-rr-1 with three counted branches, so frozen, and csa-rr-2 queued next (epic qits-1580). */
async function frozen(): Promise<ReleaseRequestDto> {
  const { from } = await move();
  const [main, ticket] = from.sources;
  return {
    ...from,
    sources: [
      main,
      ...['ticket/qits-13', 'ticket/qits-12', 'epic/qits-14'].map((name) => branch(ticket, name)),
    ],
    featureFreeze: { ...from.featureFreeze, features: 3, frozen: true },
    sourceMoves: [],
  };
}

/** csa-rr-2, queued behind {@link frozen}. */
async function queued(): Promise<ReleaseRequestDto> {
  const { to } = await move();
  return {
    ...to,
    sources: [to.sources[0], branch(to.sources[1], 'ticket/qits-15')],
    sourceMoves: [],
  };
}

/** The recorded folded request, its two branches changing one file each their own way. */
async function conflicted(): Promise<ReleaseRequestDto> {
  const request = await folded();
  const detail = 'The sources cannot be folded.';
  const [, ours, theirs] = request.sources;
  return over(request, {
    state: 'CONFLICTED',
    mergedSha: null,
    detail,
    conflict: {
      target: request.backingBranch,
      conflicts: [
        {
          path: 'src/invoice.txt',
          head: theirs.ref,
          headSha: '9e9b62ddc848fa4ee6386e7f4473f7ea96fad6f5',
          reason: 'content',
          kind: 'file',
          base: 'edf350dfabb86b68f03f6d9448036d47924efc0a',
          ours: '019f0d272475dfef0ace655cc6d8672c8cd9c80c',
          theirs: '9e9b62ddc848fa4ee6386e7f4473f7ea96fad6f5',
        },
        {
          path: 'README.md',
          head: ours.ref,
          headSha: '2c5ca7094579eabffd87e5357f012136e6c692ad',
          reason: 'content',
          kind: 'file',
          base: 'edf350dfabb86b68f03f6d9448036d47924efc0a',
          ours: null,
          theirs: '2c5ca7094579eabffd87e5357f012136e6c692ad',
        },
      ],
    },
    ...waiting(request, 'SOURCES', detail, 'STOPPED'),
  });
}

/** Recorded: FOLDED, carrying a dependency bump, its automations waived. */
const bumped = () => requestIn(BUMP, 'waiveReleaseRequestAutomations');

/** {@link bumped}, held by its failed `CLI tapes`. */
async function automationFailed(): Promise<ReleaseRequestDto> {
  const request = await bumped();
  const detail = 'CLI tapes failed.';
  return over(request, {
    detail,
    qualityGates: withGate(
      withGate(request.qualityGates, 'automations', { state: 'FAILED', detail }),
      'ci',
      { detail: 'Waits for the gates before it.' },
    ),
    pipeline: request.pipeline && {
      ...request.pipeline,
      gates: request.pipeline.gates.map((gate) =>
        gate.kind === 'AUTOMATIONS' ? { ...gate, state: 'FAILED', detail } : gate,
      ),
    },
    ...waiting(request, 'GATE', `Waits for Automations: ${detail}`),
  });
}

/** {@link awaitingApproval}, with an unresolved review thread holding approval back. */
async function unresolvedThread(): Promise<ReleaseRequestDto> {
  const request = await awaitingApproval();
  const threadReq = {
    id: 'threads-resolved',
    reason: '1 unresolved review thread',
    admits: ['person', 'desk'],
    excludesAuthors: false,
    detail: ['thread 00000000-0000-4000-8000-000000000031 at src/app.go:3-4: Why?'],
    satisfied: false,
    satisfiedBy: null,
  };
  return over(request, {
    approvalRequirements: [...request.approvalRequirements, threadReq],
  });
}

const REQUESTS = {
  /** FOLDED at a fold of two branches, as recorded. */
  folded,
  /** REJECTED by its build, as recorded. */
  rejected,
  /** A person must approve it: one open requirement, `manual-review`. */
  awaitingApproval,
  /** Fold-approved (`SHA`) by a person, READY. */
  foldApproved: ready,
  /** Whole-request-approved (`REQUEST`) by a person, READY. */
  requestApproved,
  /** Pre-approved (`SHA`) on a folded request without open requirements. */
  preApproved,
  /** Revoked back to FOLDED / WAITING. */
  approvalRevoked,
  /** Open approval with an unresolved review thread. */
  unresolvedThread,
  /** {@link awaitingApproval}, its deploy held. */
  deployHeld,
  /** {@link awaitingApproval}, its deploy no longer held. */
  deployLetGo,
  /** READY: agents asked, moved a source, approved and hold its deploy. */
  byAgents,
  /** RELEASED, its deploy running; it published packages. */
  released: () => released(),
  /** {@link released}, an image published beside its packages (qits-2146). */
  releasedImage: () => released(),
  /** OBSOLETE, superseded by csa-rr-2. */
  obsolete,
  /** csa-rr-1, frozen, with csa-rr-2 queued next. */
  frozen,
  /** csa-rr-2, queued behind csa-rr-1. */
  queued,
  /** CONFLICTED on two paths. */
  conflicted,
  /** Held by a failed automation. */
  automationFailed,
} satisfies Record<string, () => Promise<ReleaseRequestDto>>;

/** A release request a browser spec shows. */
export type ReleaseRequestCase = keyof typeof REQUESTS;

/** The slug of the project the recorded project list has. */
const recordedProjectSlug = async (): Promise<string> =>
  (
    await goldenMaster<{ entries: { project: { slug: string } }[] }>(
      'a project exists',
      'listProjects',
    )
  ).entries[0].project.slug;

/**
 * The request `name` as the page's read answers it, or as the answer of the deploy hold's write. It
 * is registered under that operation, not the one its fields were recorded with, so the ledger says
 * which call the page made. Its project is the one the recorded project list has: the page goes by the
 * request's own project (qits-5892), and qits-release's recordings name another.
 */
export async function releaseRequestAnswer(
  name: ReleaseRequestCase,
  operationId:
    | 'getReleaseRequestByRef'
    | 'setReleaseRequestDeployHold'
    | 'approveReleaseRequest'
    | 'revokeReleaseRequestApproval' = 'getReleaseRequestByRef',
): Promise<ProjectReleaseRequest> {
  const [request, { checkout }, projectSlug] = await Promise.all([
    REQUESTS[name](),
    read<ProjectReleaseRequest>(FOLDED, 'getReleaseRequestByRef'),
    recordedProjectSlug(),
  ]);
  const state = operationId === 'revokeReleaseRequestApproval' ? APPROVED : FOLDED;
  return register(state, operationId, { request: over(request, { projectSlug }), checkout });
}

/** `request` under a number of its own, for a list. */
const numbered = (request: ReleaseRequestDto, n: number): ReleaseRequestDto => ({
  ...request,
  qualifiedId: `csa-rr-${n}`,
});

const LISTS = {
  /** None. qits-release records no project without a request. */
  none: async () => [],
  /** PENDING, RELEASED, READY, REJECTED, CONFLICTED, FINALIZED; all but the last are open. */
  'one in each state': async () =>
    (
      await Promise.all([pending(), released(), ready(), rejected(), conflicted(), finalized()])
    ).map((request, i) => numbered(request, 6 - i)),
  /** csa-rr-1, frozen, and csa-rr-2, queued behind it. */
  frozen: async () => Promise.all([frozen(), queued()]),
  /** csa-rr-2, which a person must approve, and csa-rr-1, READY. */
  'awaiting approval': async () =>
    (await Promise.all([awaitingApproval(), ready()])).map((request, i) =>
      numbered(request, 2 - i),
    ),
  /** One whose only branch names no work item, as recorded. */
  'dependency bump': async () => [await bumped()],
  /** csa-rr-1, FINALIZED: it released the version a fold is compared with ({@link RELEASED_BASE}). */
  'released base': async () => [over(await finalized(), { version: RELEASED_BASE })],
  /** {@link byAgents}. */
  'by agents': async () => [await byAgents()],
  /** {@link byPerson}. */
  'by person': async () => [await byPerson()],
  /** csa-rr-3 WITHDRAWN, csa-rr-2 RELEASED, csa-rr-1 FINALIZED. */
  ended: async () =>
    (await Promise.all([withdrawn(), released('2026.1210.90000'), finalized()])).map((request, i) =>
      numbered(request, 3 - i),
    ),
} satisfies Record<string, () => Promise<ReleaseRequestDto[]>>;

/** A list of release requests a browser spec shows. */
export type ReleaseRequestList = keyof typeof LISTS;

export const isReleaseRequestList = (name: string): name is ReleaseRequestList =>
  Object.hasOwn(LISTS, name);

/**
 * `name` as the answer of `operationId`, a list. The empty one starts from no recording, so it
 * names no state: the ledger and a freeze's calls leave it out, as they do any unrecorded answer.
 */
async function listAnswer(operationId: string, state: string, name: ReleaseRequestList) {
  const answer = { requests: await LISTS[name]() };
  return answer.requests.length
    ? register(state, operationId, answer)
    : recorded(answer, { provider: PROVIDER, operationId });
}

/** The answer of a project's list (listReleaseRequests). */
export const projectReleaseRequests = (name: ReleaseRequestList) =>
  listAnswer('listReleaseRequests', FINALIZED, name);

/** The answer of a repository's list (listRepositoryReleaseRequests). */
export const repositoryReleaseRequests = (name: ReleaseRequestList) =>
  listAnswer('listRepositoryReleaseRequests', FOLDED, name);

/**
 * The answer that moves `ticket/qits-13` from {@link frozen} to the request queued behind it: the
 * recorded one, with the branches the frozen request keeps.
 */
export async function movedSourceAnswer() {
  const [{ from, to }, request, projectSlug] = await Promise.all([
    move(),
    frozen(),
    recordedProjectSlug(),
  ]);
  return register(FOLDED, 'moveReleaseRequestSource', {
    from: {
      ...from,
      projectSlug,
      sources: request.sources.filter(({ name }) => name !== 'ticket/qits-13'),
      featureFreeze: { ...from.featureFreeze, features: 2 },
    },
    to: { ...to, projectSlug },
  });
}

/** The recorded thread as started on an earlier fold than the request's: the lines may have moved. */
export async function threadOnEarlierFoldAnswer(): Promise<
  StartReleaseRequestThreadResponses[201]
> {
  const operationId = 'startReleaseRequestThread';
  const thread = await read<StartReleaseRequestThreadResponses[201]>(FOLDED, operationId);
  return register(FOLDED, operationId, {
    ...thread,
    anchor: thread.anchor && {
      ...thread.anchor,
      sha: '0000000000000000000000000000000000000009',
    },
  });
}

/** The recorded thread, written by the item's agent and resolved by the standing one (qits-5274). */
export async function threadsByAgentsAnswer(): Promise<ListReleaseRequestThreadsResponses[200]> {
  const state = 'a release request with a review thread';
  const operationId = 'listReleaseRequestThreads';
  const [answer, standing, onItem] = await Promise.all([
    read<ListReleaseRequestThreadsResponses[200]>(state, operationId),
    actingAgent('standing'),
    actingAgent('onItem'),
  ]);
  return register(state, operationId, {
    ...answer,
    threads: answer.threads.map((thread) => ({
      ...thread,
      resolved: true,
      resolvedBy: STORED.standing,
      resolvedByAgentId: standing.agentId,
      resolvedAt: thread.startedAt,
      comments: thread.comments.map((comment) => ({
        ...comment,
        author: STORED.onItem,
        authorAgentId: onItem.agentId,
      })),
    })),
  });
}

/** One artifact of each type a release publishes here. */
const ARTIFACTS = {
  docker: 'qits/contract-suite-app',
  maven: 'eu.wohlben.qits:contract-suite-app',
  npm: '@contract/suite-app-golden-masters',
};

/** What the released request published (qits-release records no release with an artifact). */
export async function releaseArtifactsAnswer(
  types: readonly (keyof typeof ARTIFACTS)[],
): Promise<ReleaseArtifactsDto> {
  const operationId = 'getReleaseRequestArtifacts';
  const answer = await read<ReleaseArtifactsDto>(FINALIZED, operationId);
  const version = answer.version ?? '';
  return register(FINALIZED, operationId, {
    ...answer,
    artifacts: types.map((type) => ({ type, name: ARTIFACTS[type], version })),
  });
}

/** The commits of a request nothing was folded for ({@link conflicted}). */
export async function noFoldCommitsAnswer(): Promise<ReleaseRequestCommitsDto> {
  const operationId = 'listReleaseRequestCommits';
  const answer = await read<ReleaseRequestCommitsDto>(FOLDED, operationId);
  return register(FOLDED, operationId, {
    ...answer,
    mergedSha: null,
    commits: [],
    foldParents: [],
    detail: 'Nothing has been folded yet',
  });
}

/** The recorded failed automation, with the step it stopped at and what that step wrote. */
export async function failedAutomationAnswer(): Promise<ReleaseAutomationsDto> {
  const operationId = 'listReleaseRequestAutomations';
  const answer = await read<ReleaseAutomationsDto>(BUMP, operationId);
  return register(BUMP, operationId, {
    ...answer,
    automations: answer.automations.map((row) => ({
      ...row,
      failure: {
        step: 'record the tapes',
        image: 'registry.example.test/qits/node-base:2026.1201.90000',
        exitCode: 1,
        excerpt:
          '\u001b[36mrecord\u001b[39m \u001b[90mhelp.tape\u001b[39m\n' +
          '\u001b[1;31mFAIL\u001b[0m help.tape: the recorded screen differs at line 12',
      },
    })),
  });
}
