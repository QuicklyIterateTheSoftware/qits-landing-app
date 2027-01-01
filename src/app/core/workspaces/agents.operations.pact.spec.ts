import { PLATFORM_ID } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { PactV4 } from '@pact-foundation/pact';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { QitsOperationIdentity } from '@qits/angular';
import { addGoldenInteraction } from '@qits/angular/testing';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../api/workspaces/client/client.gen';
import type { InteractionSlug } from '../../interactions';
import { heldBy, workspacesGoldenMasters as masters } from '../../../testing/golden-masters';
import { assertPactPart, type OwnedOperation } from '../../../testing/pact-part';
import {
  ACTIVE_AGENTS,
  ACTIVE_SLOTS,
  AGENT_DETAIL,
  AGENT_START,
  ARCHIVED_AGENTS,
  ITEM_AGENTS,
  NAMED_AGENT,
  REFERABLE_AGENTS,
  SLOT_AGENTS,
  SLOT_DETAIL,
  SLOT_START,
  WORKSPACE_CAPACITY,
} from './agents.operations';
import { AGENT_SESSIONS, ARCHIVED_AGENT_TRANSCRIPT } from './agent-chat.operations';
import { LEFT_OUT_FIELDS } from './agents.consumes';

/**
 * qits-landing-app's pact with qits-workspaces-service, the part the workspace pages' reads make
 * (`agents.operations.ts`: the Agents page since qits-2143; an agent's page, a slot's page and a
 * work item's old agent address since qits-2146), in
 * `pacts/qits-landing-app_qits-workspaces-service.json` beside `workspaces.store.pact.spec.ts`'s
 * and the writes' parts:
 *
 * - "workspaces of two projects" (`show-project-workspaces`, qits-5418): the slots of all projects,
 *   each with its project;
 * - "an agent working on a ticket asked for by its qualified id" (`show-work-item-agent`,
 *   qits-4912): the item's ACTIVE agent, which its old agent address leads to;
 * - "agents of two projects waiting" (`show-project-agents`, `agents-menu`, qits-5418): the ACTIVE
 *   agents of all projects, asked for by the state alone, each waiting on a release request of the
 *   other project, whose slug the wait names;
 * - "a project with agents bound to work items" (`find-text-references`, qits-5272): every ACTIVE
 *   agent, to know the workspace or the ad-hoc agent a text names;
 * - `agents-menu` in the older states, whose request also names a project, which the app no longer
 *   does: "a project with agents needing attention", the agents with their open waits and attention;
 *   "a project with an agent overdue on a release request" (qits-2040), one agent whose release
 *   request has not moved for hours (`WAIT_OVERDUE` on a `RELEASE_REQUEST` wait) and which also waits
 *   on its item's comments, which the agent status links (epic qits-2000); "a project with agents
 *   starting up" (qits-2007), the agents as they come up, one per start-up `phase` (QUEUED with no
 *   slot, PROVISIONING, STARTING) and two READY (IDLE, BUSY), each with its `phaseSince`, which the
 *   menu's chip reads.
 *
 * Moved here from `agents.store.pact.spec.ts` with `AgentsStore` (qits-2146), unchanged:
 *
 * - "a workspace slot hosting agents" (`show-workspace-slot`, `show-agent`): one slot RUNNING, the
 *   bug ticket's agent holding it and waiting on a release request, the epic's agent stopped in it,
 *   read by the slot (no start is running), with the agents it hosts (`listWorkspaceAgents`, epic
 *   qits-1667); and the agent page's start, asked of the agent (`getAgentActiveProcess`): none is
 *   running;
 * - "an agent whose workspace is starting" (`show-work-item-agent`, `show-workspace-slot`): the bug
 *   ticket's ACTIVE agent, as the agent pages' specs show it, and its slot's page while the slot
 *   is PROVISIONING and a start is live (the agent page asks nothing of the slot since epic
 *   qits-1667);
 * - "a work item with no workspaces" (qits-2040, `show-work-item-agent`): the improvement ticket's
 *   agents, none at all, so its old agent address leads to the item's page;
 * - "an agent with a saved prompt draft" and "no agent with that id" (`show-agent`): the agent
 *   page's agent, read by its id, and one the service does not know;
 * - "a running standing agent" (`show-agent`, qits-4758): one with no item, by its `name`.
 *
 * `show-acting-agent` (qits-5274): the same three `getAgent` states, for what names an agent that
 * acted on a release request. No state records a removed agent.
 *
 * The slot's row id is a param (`workspaceId`, frozen to its place in the state's write order); the
 * provider names its real value, so the path and the query take it as a provider-state expression.
 *
 * Each interaction comes from the operation itself (`OP.operationId`, `OP.consumes`; `OP.provider`
 * checked against the spec's literal provider), so the pact and what the page reads cannot drift
 * apart, and each test runs the operation's own `fetch` against the mock server.
 */
const CONSUMER = 'qits-landing-app';
const PROVIDER = 'qits-workspaces-goservice';
const COMMITTED = resolve(process.cwd(), `pacts/${CONSUMER}_${PROVIDER}.json`);

/** Agents of two projects, asked for by the state alone (qits-5418). */
const TWO_PROJECTS = 'agents of two projects waiting';
const SLOTS_OF_TWO = 'workspaces of two projects';
const NEEDING_ATTENTION = 'a project with agents needing attention';
const STARTING_UP = 'a project with agents starting up';
const OVERDUE = 'a project with an agent overdue on a release request';
const SLOT = 'a workspace slot hosting agents';
const STARTING = 'an agent whose workspace is starting';
const NO_WORKSPACES = 'a work item with no workspaces';
/** A ticket's ACTIVE agent, asked for by the ticket's qualified id. */
const ON_TICKET = 'an agent working on a ticket asked for by its qualified id';
const AGENT = 'an agent with a saved prompt draft';
/** Every project's ACTIVE agents, asked for by the state alone. */
const BOUND = 'a project with agents bound to work items';
const NO_AGENT = 'no agent with that id';
const STANDING = 'a running standing agent';
/** Ad-hoc agents whose removal their leader asked for (qits-5852). */
const RESOLVING = 'an adhoc agent that resolves its work before its removal';
const STAYED = 'an adhoc agent that stayed with its leftover work';
/** Workspace capacity on a placement node and lease targets (qits-5341, qits-5414). */
const CAPACITY = 'workspace capacity on a placement node and lease targets';
/** Archived (REMOVED and OBSOLETE) agents with pushed branches (qits-6022). */
const ARCHIVED = 'a project with archived agents';
/** Ended agent with an archived harness session and transcript (qits-6025). */
const ARCHIVED_SESSION = 'a resolved workspace slot with an archived agent session';

/**
 * `paths` without the fields qits-workspaces leaves out of an answer they do not apply to
 * (`LEFT_OUT_FIELDS`: a named agent's `name`, who leads an ad-hoc agent or workspace, qits-4758, why
 * a workspace runs without the agent configuration, qits-5154).
 * `name` is bound in "a running standing agent", `adhoc` and `removal` in the two states of an
 * ad-hoc agent whose removal was asked for (qits-5852). `leader` and `host` are bound nowhere yet; nor is `agentConfigurationError`, which no state records. Nor are a
 * workspace's `home` and `node` (qits-5341): the pinned `@qits/workspaces-golden-masters` has
 * neither, and no recording of qits-workspaces' branch holds a workspace placed on a node.
 */
const always = (paths: readonly string[]) =>
  paths.filter(
    (path) =>
      !path.startsWith('branches[].') &&
      !LEFT_OUT_FIELDS.has(path.slice(path.lastIndexOf('.') + 1)),
  );

/**
 * `LIST_ALL_ACTIVE_AGENTS` as "a project with agents starting up" can bind it: no agent there waits on
 * anything or needs a person, so its body holds no wait's or attention's fields
 * (`NEEDING_ATTENTION` binds those).
 */
const STARTING_UP_AGENTS = always(ACTIVE_AGENTS.consumes).filter(
  (path) => !path.startsWith('agents[].waits[].') && !path.startsWith('agents[].attention.'),
);

const OPERATIONS: readonly OwnedOperation[] = [
  'listWorkspaces',
  'getWorkspace',
  'getWorkspaceActiveProcess',
  'getWorkspaceCapacity',
  'getAgent',
  'getAgentActiveProcess',
  'listWorkspaceAgents',
  {
    operationId: 'listAgentSessions',
    interactions: ['show-agent-archived-chat'],
  },
  'getAgentTranscript',
  {
    operationId: 'listAgents',
    interactions: [
      'show-project-workspaces',
      'show-project-agents',
      'agents-menu',
      'show-work-item-agent',
      'find-text-references',
      'show-archived-agents',
    ],
  },
];

/** `state`'s param `name`, as the golden masters froze it. */
const param = (state: string, operationId: string, name: string) =>
  masters.operation(state, operationId).params[name];

/** Runs `call` against the mock server at `url`, in an injection context. */
function at<T>(url: string, call: () => Promise<T>): Promise<T> {
  TestBed.configureTestingModule({
    providers: [
      { provide: PLATFORM_ID, useValue: 'server' },
      provideHttpClient(withFetch()),
      provideHeyApiClient(workspacesClient),
    ],
  });
  workspacesClient.setConfig({ baseUrl: url });
  return TestBed.runInInjectionContext(call);
}

/**
 * The interaction for the operation `op` in `state`, triggered by `interaction`, binding
 * `op.consumes` as far as every answer holds them (`always`), or `consumes`. The provider is named as the
 * literal `qits/pact-names` can check (it cannot read `op.provider`), and `op` must name the same
 * one.
 */
const given = (
  op: QitsOperationIdentity & { readonly consumes: readonly string[] },
  state: string,
  interaction: InteractionSlug,
  consumes: readonly string[] = always(op.consumes),
) => {
  if (op.provider !== PROVIDER) throw new Error(`${op.operationId} is ${op.provider}'s`);
  return addGoldenInteraction(pact, masters, {
    provider: PROVIDER,
    state,
    operationId: op.operationId,
    trigger: { kind: 'ui', app: CONSUMER, interaction },
    consumes,
  });
};

const dir = mkdtempSync(join(tmpdir(), 'qits-landing-agents-operations-pact-'));
const pact = new PactV4({ consumer: CONSUMER, provider: PROVIDER, dir, logLevel: 'warn' });

describe('qits-landing-app → qits-workspaces-service pact: the Agents page’s operations', () => {
  afterAll(() => {
    workspacesClient.setConfig({ baseUrl: '' });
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

  it('show-project-workspaces: the slots of all projects', () =>
    // Every slot has a project, so it is bound here, unlike an agent's own (`LEFT_OUT_FIELDS`).
    given(ACTIVE_SLOTS, SLOTS_OF_TWO, 'show-project-workspaces', [
      ...always(ACTIVE_SLOTS.consumes),
      'entries[].workspace.projectSlug',
    ]).executeTest(async (server) => {
      const { data } = await at(server.url, () => ACTIVE_SLOTS.fetch({}));
      const slots = data?.entries?.map((entry) => entry.workspace) ?? [];
      expect(slots.length).toBeGreaterThan(0);
      expect(slots.every((slot) => slot?.placement === 'TARGET')).toBe(true);
      expect(slots.every((slot) => !!slot?.projectSlug)).toBe(true);
    }));

  it.each(['show-project-agents', 'agents-menu'] as const)(
    '%s: the ACTIVE agents of all projects, each wait with the project of its subject',
    (interaction) =>
      given(ACTIVE_AGENTS, TWO_PROJECTS, interaction).executeTest(async (server) => {
        const { data } = await at(server.url, () =>
          ACTIVE_AGENTS.fetch({ query: { state: 'ACTIVE' } }),
        );
        const agents = data?.agents ?? [];
        expect(agents.length).toBeGreaterThan(0);
        for (const agent of agents) {
          expect(agent.repositoryProjectSlug).toBeTruthy();
          expect(agent.waits?.[0]?.subjectProjectSlug).toBeTruthy();
          expect(agent.waits?.[0]?.subjectProjectSlug).not.toBe(agent.repositoryProjectSlug);
        }
      }),
  );

  it('find-text-references: every ACTIVE agent, by what a text names of it', () =>
    given(REFERABLE_AGENTS, BOUND, 'find-text-references').executeTest(async (server) => {
      const { data } = await at(server.url, () =>
        REFERABLE_AGENTS.fetch({ query: { state: 'ACTIVE' } }),
      );
      expect(data?.agents?.map((agent) => agent.workspaceRowId)).toEqual([1]);
      expect(data?.agents?.[0].entityId).toMatch(/-\d+$/);
    }));

  it('agents-menu: ACTIVE agents, with their waits and attention', () =>
    given(ACTIVE_AGENTS, NEEDING_ATTENTION, 'agents-menu').executeTest(async (server) => {
      const projectId = param(NEEDING_ATTENTION, 'listAgents', 'projectId');
      const { data } = await at(server.url, () =>
        ACTIVE_AGENTS.fetch({ query: { projectId, state: 'ACTIVE' } }),
      );
      const agents = data?.agents ?? [];
      expect(agents).toHaveLength(5);
      const blocked = agents.find((a) => a.attention?.code === 'BLOCKED_NO_DESK');
      expect(blocked?.blockedAt).toBeTruthy();
      const overdue = agents.find((a) => a.attention?.code === 'WAIT_OVERDUE');
      expect(overdue?.waits?.[0]?.subjectKind).toBe('CI_RUN');
      expect(overdue?.waits?.[0]?.targetStates).toContain('SUCCEEDED');
      const noAttention = agents.find((a) => !a.attention);
      expect(noAttention?.waits?.length).toBeGreaterThan(0);
    }));

  it('agents-menu: an agent overdue on a release request, which also waits on comments', () =>
    given(ACTIVE_AGENTS, OVERDUE, 'agents-menu').executeTest(async (server) => {
      const projectId = param(OVERDUE, 'listAgents', 'projectId');
      const { data } = await at(server.url, () =>
        ACTIVE_AGENTS.fetch({ query: { projectId, state: 'ACTIVE' } }),
      );
      const [agent] = data?.agents ?? [];
      expect(agent?.attention?.code).toBe('WAIT_OVERDUE');
      const overdue = agent?.waits?.find((w) => w.id === agent.attention?.waitId);
      expect(overdue?.subjectKind).toBe('RELEASE_REQUEST');
      expect(overdue?.subjectQualifiedId).toBeTruthy();
      const comments = agent?.waits?.find((w) => w.subjectKind === 'COMMENTS');
      expect(comments?.subjectQualifiedId).toBeTruthy();
    }));

  it('agents-menu: ACTIVE agents starting up, each with its phase', () =>
    given(ACTIVE_AGENTS, STARTING_UP, 'agents-menu', STARTING_UP_AGENTS).executeTest(
      async (server) => {
        const projectId = param(STARTING_UP, 'listAgents', 'projectId');
        const { data } = await at(server.url, () =>
          ACTIVE_AGENTS.fetch({ query: { projectId, state: 'ACTIVE' } }),
        );
        const agents = data?.agents ?? [];
        // The agents differ in which fields are null, so the pact holds one of each shape (the
        // queued one with no slot, the coming-up ones with no activity, the READY ones with one).
        expect(agents.length).toBeGreaterThan(0);
        expect(agents.every((a) => !!a.phase && !!a.phaseSince)).toBe(true);
        expect(agents.some((a) => a.phase === 'QUEUED' && a.workspaceRowId == null)).toBe(true);
        expect(agents.some((a) => a.phase === 'READY' && !!a.activity)).toBe(true);
      },
    ));

  it('show-workspace-slot: the slot', () =>
    given(SLOT_DETAIL, SLOT, 'show-workspace-slot', [
      ...always(SLOT_DETAIL.consumes),
      'workspace.projectSlug',
    ]).executeTest(async (server) => {
      const id = Number(param(SLOT, 'getWorkspace', 'workspaceId'));
      const { data } = await at(server.url, () => SLOT_DETAIL.fetch({ path: { id } }));
      expect(data?.workspace?.runtimeStatus).toBe('RUNNING');
      expect(data?.workspace?.projectSlug).toBeTruthy();
      expect(data?.workspace?.repository).toBeTruthy();
    }));

  it('show-workspace-slot: the agents it hosts', () =>
    given(SLOT_AGENTS, SLOT, 'show-workspace-slot').executeTest(async (server) => {
      const id = Number(param(SLOT, 'listWorkspaceAgents', 'workspaceId'));
      const { data } = await at(server.url, () => SLOT_AGENTS.fetch({ path: { id } }));
      // The epic's agent is STOPPED in it since qits-4237; recordings older than that say YIELDED.
      expect(data?.agents?.map((agent) => agent.runState).sort()).toEqual([
        'RUNNING',
        expect.stringMatching(/^(STOPPED|YIELDED)$/),
      ]);
    }));

  it('show-agent: the start running against its slot, asked of the agent: none', () =>
    given(AGENT_START, SLOT, 'show-agent').executeTest(async (server) => {
      const id = param(SLOT, 'getAgentActiveProcess', 'agentId');
      const { data } = await at(server.url, () => AGENT_START.fetch({ path: { id } }));
      expect(data?.technicalProcessId).toBeNull();
    }));

  it('show-workspace-slot: no start is running against it', () =>
    given(SLOT_START, SLOT, 'show-workspace-slot').executeTest(async (server) => {
      const id = Number(param(SLOT, 'getWorkspaceActiveProcess', 'workspaceId'));
      const { data } = await at(server.url, () => SLOT_START.fetch({ path: { id } }));
      expect(data?.technicalProcessId).toBeNull();
    }));

  it('show-work-item-agent: the item’s ACTIVE agent, by the item’s qualified id', () =>
    given(ITEM_AGENTS, ON_TICKET, 'show-work-item-agent').executeTest(async (server) => {
      const workId = param(ON_TICKET, 'listAgents', 'ticketQualifiedId');
      const { data } = await at(server.url, () =>
        ITEM_AGENTS.fetch({ query: { workId, state: 'ACTIVE' } }),
      );
      expect(data?.agents?.[0]?.state).toBe('ACTIVE');
    }));

  // The two states below are recorded by the item's own id only. The app asks by the qualified id
  // (above); their answers are what the agent pages and an item without an agent show.
  it('show-work-item-agent: the item’s agents, one of them ACTIVE', () =>
    given(ITEM_AGENTS, STARTING, 'show-work-item-agent').executeTest(async (server) => {
      const workId = param(STARTING, 'listAgents', 'bugTicketId');
      const { data } = await at(server.url, () => ITEM_AGENTS.fetch({ query: { workId } }));
      expect(data?.agents?.[0]?.state).toBe('ACTIVE');
    }));

  it('show-work-item-agent: an item without agents', () =>
    given(ITEM_AGENTS, NO_WORKSPACES, 'show-work-item-agent').executeTest(async (server) => {
      const workId = param(NO_WORKSPACES, 'listAgents', 'improvementTicketId');
      const { data } = await at(server.url, () => ITEM_AGENTS.fetch({ query: { workId } }));
      expect(data?.agents).toEqual([]);
    }));

  it('show-agent: the agent, by its id', () =>
    given(AGENT_DETAIL, AGENT, 'show-agent').executeTest(async (server) => {
      const id = param(AGENT, 'getAgent', 'agentId');
      const { data } = await at(server.url, () => AGENT_DETAIL.fetch({ path: { id } }));
      expect(data?.agentId).toBeTruthy();
      expect(data?.workspaceRowId).toBeTruthy();
    }));

  it('show-agent: a standing agent, which goes by its name', () =>
    given(AGENT_DETAIL, STANDING, 'show-agent', [
      ...always(AGENT_DETAIL.consumes),
      'name',
      'kind',
      'projectSlug',
    ]).executeTest(async (server) => {
      const id = param(STANDING, 'getAgent', 'agentId');
      const { data } = await at(server.url, () => AGENT_DETAIL.fetch({ path: { id } }));
      expect(data?.name).toBeTruthy();
      expect(data?.kind).toBe('STANDING');
      expect(data?.entityId).toBeNull();
    }));

  for (const [state, says] of [
    [RESOLVING, ['removal.askedAt']],
    [STAYED, ['removal.askedAt', 'removal.keptBecause']],
  ] as const) {
    it(`show-agent: how the removal stands of "${state}"`, () =>
      given(AGENT_DETAIL, state, 'show-agent', ['agentId', 'name', 'adhoc', ...says]).executeTest(
        async (server) => {
          const id = param(state, 'getAgent', 'agentId');
          const { data } = await at(server.url, () => AGENT_DETAIL.fetch({ path: { id } }));
          expect(data?.removal?.askedAt).toBeTruthy();
          expect(!!data?.removal?.keptBecause).toBe(state === STAYED);
        },
      ));
  }

  it('show-agent: an agent the service does not know', () =>
    given(AGENT_DETAIL, NO_AGENT, 'show-agent', []).executeTest(async (server) => {
      const id = param(NO_AGENT, 'getAgent', 'agentId');
      const { response } = await at(server.url, () => AGENT_DETAIL.fetch({ path: { id } }));
      expect(response?.status).toBe(404);
    }));

  for (const [state, consumes] of [
    [STANDING, ['name']],
    [AGENT, ['entityId']],
    [NO_AGENT, []],
  ] as const) {
    it(`show-acting-agent: what names the agent of "${state}"`, () =>
      given(NAMED_AGENT, state, 'show-acting-agent', consumes).executeTest(async (server) => {
        const id = param(state, 'getAgent', 'agentId');
        const { data, response } = await at(server.url, () => NAMED_AGENT.fetch({ path: { id } }));
        expect(response?.status).toBe(state === NO_AGENT ? 404 : 200);
        for (const field of consumes) expect(data?.[field]).toBeTruthy();
      }));
  }

  it('show-workspace-slot: a slot whose container is coming up', () =>
    given(SLOT_DETAIL, STARTING, 'show-workspace-slot', [
      ...always(SLOT_DETAIL.consumes),
      'workspace.projectSlug',
    ]).executeTest(async (server) => {
      const id = Number(param(STARTING, 'getWorkspace', 'workspaceId'));
      const { data } = await at(server.url, () => SLOT_DETAIL.fetch({ path: { id } }));
      expect(data?.workspace?.runtimeStatus).toBe('PROVISIONING');
      expect(data?.workspace?.projectSlug).toBeTruthy();
      expect(data?.workspace?.repository).toBeTruthy();
    }));

  it('show-workspace-slot: the start running against it', () =>
    given(SLOT_START, STARTING, 'show-workspace-slot').executeTest(async (server) => {
      const id = Number(param(STARTING, 'getWorkspaceActiveProcess', 'workspaceId'));
      const { data } = await at(server.url, () => SLOT_START.fetch({ path: { id } }));
      expect(data?.technicalProcessId).toBeTruthy();
    }));

  it('read-workspace-capacity: the Assignee picker reads how many workspaces can start', () =>
    given(WORKSPACE_CAPACITY, CAPACITY, 'read-workspace-capacity').executeTest(async (server) => {
      const { data } = await at(server.url, () => WORKSPACE_CAPACITY.fetch({}));
      expect(typeof data?.grantable).toBe('number');
    }));

  it('show-archived-agents: archived (REMOVED and OBSOLETE) agents with pushed branches and hasMore', () =>
    given(
      ARCHIVED_AGENTS,
      ARCHIVED,
      'show-archived-agents',
      heldBy(masters, ARCHIVED, 'listAgents', ARCHIVED_AGENTS.consumes),
    ).executeTest(async (server) => {
      const projectId = param(ARCHIVED, 'listAgents', 'projectId');
      const { data } = await at(server.url, () =>
        ARCHIVED_AGENTS.fetch({ query: { projectId, state: 'ARCHIVED', limit: 20, offset: 0 } }),
      );
      const agents = data?.agents ?? [];
      expect(agents.length).toBeGreaterThan(0);
      expect(agents.some((a) => a.state === 'REMOVED')).toBe(true);
      expect(agents.some((a) => (a.branches?.length ?? 0) > 0)).toBe(true);
      expect(data?.hasMore).toBe(false);
    }));

  it('show-agent-archived-chat: archived sessions of an ended agent', () =>
    given(
      AGENT_SESSIONS,
      ARCHIVED_SESSION,
      'show-agent-archived-chat',
      heldBy(masters, ARCHIVED_SESSION, 'listAgentSessions', AGENT_SESSIONS.consumes),
    ).executeTest(async (server) => {
      const id = param(ARCHIVED_SESSION, 'listAgentSessions', 'agentId');
      const { data } = await at(server.url, () => AGENT_SESSIONS.fetch({ path: { id } }));
      expect(data?.sessions?.length).toBeGreaterThan(0);
      expect(data?.sessions?.[0]?.sessionId).toBeTruthy();
    }));

  it('show-agent-archived-chat: archived transcript chunk of an ended agent', () =>
    given(
      ARCHIVED_AGENT_TRANSCRIPT,
      ARCHIVED_SESSION,
      'show-agent-archived-chat',
      heldBy(masters, ARCHIVED_SESSION, 'getAgentTranscript', ARCHIVED_AGENT_TRANSCRIPT.consumes),
    ).executeTest(async (server) => {
      const op = masters.operation(ARCHIVED_SESSION, 'getAgentTranscript');
      const id = op.params['agentId'];
      const sessionId = op.params['sessionId'];
      const { data } = await at(server.url, () =>
        ARCHIVED_AGENT_TRANSCRIPT.fetch({ path: { id, sessionId } }),
      );
      expect(data?.lines?.length).toBeGreaterThan(0);
      expect(typeof data?.size).toBe('number');
    }));
});
