import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../api/workspaces/client/client.gen';
import { workspacesGoldenMaster, workspacesGoldenMasters } from '../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../testing/live-release';
import { ActiveAgents } from './active-agents';
import { AGENT_NAME_READS, AgentNames } from './agent-names';

const STANDING = 'a running standing agent';
const ON_ITEM = 'an agent with a saved prompt draft';
const NO_AGENT = 'no agent with that id';

const idIn = (state: string) =>
  workspacesGoldenMasters.operation(state, 'getAgent').params['agentId'];
const url = (agentId: string) => `/workspaces/api/agents/${agentId}`;

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('AgentNames', () => {
  let http: HttpTestingController;

  function setUp(platform = 'browser') {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: platform },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(AgentNames);
  }

  afterEach(() => http.verify());

  /** What `of` says of the agent of `state` once `answer` was given to its read. */
  async function known(state: string, answer: (read: TestRequest) => void) {
    const agent = setUp().of(idIn(state));
    expect(agent()).toBeUndefined();
    await settle();
    answer(http.expectOne(url(idIn(state))));
    await settle();
    return agent();
  }

  it('knows a named agent by its name', async () => {
    const recorded = workspacesGoldenMaster(STANDING, 'getAgent');
    expect(await known(STANDING, (read) => read.flush(recorded))).toEqual({
      name: 'developer',
    });
  });

  it('knows the agent of a work item by the item', async () => {
    const recorded = workspacesGoldenMaster(ON_ITEM, 'getAgent');
    expect(await known(ON_ITEM, (read) => read.flush(recorded))).toEqual({
      name: `${recorded.entityId}'s agent`,
    });
  });

  it('does not know an agent qits-workspaces does not, nor one whose read failed', async () => {
    expect(
      await known(NO_AGENT, (read) =>
        read.flush(workspacesGoldenMaster(NO_AGENT, 'getAgent'), {
          status: 404,
          statusText: 'Not Found',
        }),
      ),
    ).toBeUndefined();
    TestBed.resetTestingModule();
    expect(await known(STANDING, (read) => read.error(new ProgressEvent('error')))).toBeUndefined();
  });

  it('asks for an agent once, also after a failed read', async () => {
    const names = setUp();
    const id = idIn(STANDING);
    names.of(id);
    names.of(id);
    await settle();
    http.expectOne(url(id)).flush(null, { status: 503, statusText: 'Unavailable' });
    await settle();
    expect(names.of(id)()).toBeUndefined();
    await settle();
  });

  it('reads a few agents at a time, and in the end all of them', async () => {
    const names = setUp();
    const recorded = workspacesGoldenMaster(STANDING, 'getAgent');
    const agents = Array.from({ length: AGENT_NAME_READS + 2 }, (_, i) => names.of(`agent-${i}`));
    await settle();
    const first = http.match(() => true);
    expect(first).toHaveLength(AGENT_NAME_READS);
    for (const read of first) read.flush(recorded);
    await settle();
    const rest = http.match(() => true);
    expect(rest).toHaveLength(2);
    for (const read of rest) read.flush(recorded);
    await settle();
    expect(agents.every((agent) => agent()?.name === 'developer')).toBe(true);
  });

  it('asks nothing on the server', async () => {
    const agent = setUp('server').of(idIn(STANDING));
    await settle();
    expect(agent()).toBeUndefined();
  });

  it('resolves ACTIVE agents synchronously from ActiveAgents by id, name, displayName, or entity with zero HTTP calls (qits-6103)', async () => {
    const live = new FakeLiveStreams();
    live.exist = false;
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
        live.provider,
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const activeAgents = TestBed.inject(ActiveAgents);
    const names = TestBed.inject(AgentNames);
    TestBed.tick();
    await settle();
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
      agents: [
        {
          agentId: 'a-live-1',
          name: 'adhoc-red-fox',
          displayName: 'Ad hoc 4',
          entityId: null,
        },
        {
          agentId: 'a-live-2',
          name: 'worker-40',
          displayName: null,
          entityId: 'qits-6103',
        },
      ],
    });
    await settle();
    TestBed.tick();
    expect(activeAgents.agents()).toHaveLength(2);

    // of() resolves synchronously from ActiveAgents without scheduling NAMED_AGENT.
    expect(names.of('a-live-1')()).toEqual({ name: 'Ad hoc 4', identifier: 'adhoc-red-fox' });
    expect(names.activeById('a-live-2')).toEqual({ name: 'worker-40', identifier: undefined });
    // Case-insensitive lookup by agentId (qits-6147: AssigneeFilter lowercases assigneeId).
    expect(names.activeById('A-LIVE-1')).toEqual({ name: 'Ad hoc 4', identifier: 'adhoc-red-fox' });
    expect(names.activeById('A-Live-2')).toEqual({ name: 'worker-40', identifier: undefined });
    expect(names.findActiveByName('adhoc-red-fox')).toEqual({
      agentId: 'a-live-1',
      known: { name: 'Ad hoc 4', identifier: 'adhoc-red-fox' },
    });
    expect(names.findActiveByName('Ad hoc 4')?.agentId).toBe('a-live-1');
    expect(names.findActiveByName('worker-40')?.agentId).toBe('a-live-2');
    expect(names.findActiveByName('dana.weber')).toBeUndefined();
    expect(names.findActiveByEntity('qits-6103')?.agentId).toBe('a-live-2');
    expect(names.findActiveByEntity('qits-9999')).toBeUndefined();

    await settle();
    http.expectNone('/workspaces/api/agents/a-live-1');
    http.expectNone('/workspaces/api/agents/a-live-2');
  });
});
