import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../api/workspaces/client/client.gen';
import { workspacesGoldenMaster } from '../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../testing/live-release';
import { ActiveAgents } from './active-agents';
import { AgentPreviews } from './agent-previews';

const STARTING = 'an agent whose workspace is starting';
const STANDING = 'a running standing agent';
const NO_AGENT = 'no agent with that id';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('AgentPreviews', () => {
  let http: HttpTestingController;
  let live: FakeLiveStreams;

  function configure(options: { platform?: 'browser' | 'server'; withEvents?: boolean } = {}) {
    const { platform = 'browser', withEvents = true } = options;
    live = new FakeLiveStreams();
    live.exist = false;
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: platform },
        provideHttpClient(),
        provideHttpClientTesting(),
        live.provider,
        provideHeyApiClient(workspacesClient),
        ...(withEvents ? [{ provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } }] : []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(AgentPreviews);
  }

  afterEach(() => {
    try {
      http?.verify();
    } finally {
      TestBed.resetTestingModule();
    }
  });

  it('resolves an ACTIVE agent from ActiveAgents with zero extra AGENT_DETAIL calls', async () => {
    const previews = configure();
    const listed = workspacesGoldenMaster(STARTING, 'listAgents');
    const active = listed.agents[0];
    const preview = previews.of(active.agentId);

    // While ActiveAgents is still loading, stays loading and fires no fallback AGENT_DETAIL.
    expect(preview()).toEqual({ status: 'loading' });
    TestBed.tick();
    await settle();

    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush(listed);
    await settle();
    TestBed.tick();

    const state = preview();
    expect(state.status).toBe('ready');
    if (state.status === 'ready') {
      expect(state.info.agentId).toBe(active.agentId);
      expect(state.info.entityId).toBe(active.entityId);
      expect(state.info.waits).toHaveLength(1);
    }
    http.expectNone(`/workspaces/api/agents/${active.agentId}`);
  });

  it('updates live when ActiveAgents reloads', async () => {
    const previews = configure();
    const listed = workspacesGoldenMaster(STARTING, 'listAgents');
    const active = listed.agents[0];
    const preview = previews.of(active.agentId);

    TestBed.tick();
    await settle();
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush(listed);
    await settle();
    TestBed.tick();

    const activeAgents = TestBed.inject(ActiveAgents);
    activeAgents.resource.reload();
    TestBed.tick();
    await settle();
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
      agents: [{ ...active, activity: 'BUSY', waits: [] }],
    });
    await settle();
    TestBed.tick();

    const state = preview();
    expect(state.status).toBe('ready');
    if (state.status === 'ready') {
      expect(state.info.activity).toBe('BUSY');
      expect(state.info.waits).toEqual([]);
    }
  });

  it('lazily fetches AGENT_DETAIL once when absent from ActiveAgents, deduplicated and cached', async () => {
    const previews = configure();
    const standing = workspacesGoldenMaster(STANDING, 'getAgent');
    const previewA = previews.of(standing.agentId);
    const previewB = previews.of(standing.agentId);

    // Wait for ActiveAgents to settle without this agent.
    expect(previewA()).toEqual({ status: 'loading' });
    TestBed.tick();
    await settle();
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({ agents: [] });
    await settle();
    TestBed.tick();

    // Reading after ActiveAgents settled triggers exactly one AGENT_DETAIL read.
    expect(previewA()).toEqual({ status: 'loading' });
    expect(previewB()).toEqual({ status: 'loading' });
    await settle();

    http.expectOne(`/workspaces/api/agents/${standing.agentId}`).flush({
      ...standing,
      state: 'REMOVED',
    });
    await settle();
    TestBed.tick();

    const state = previewA();
    expect(state.status).toBe('ready');
    if (state.status === 'ready') {
      expect(state.info.name).toBe('developer');
      expect(state.info.state).toBe('REMOVED');
    }
    // Cached: subsequent reads trigger no further HTTP calls.
    expect(previews.of(standing.agentId)()).toEqual(state);
    await settle();
  });

  it('handles 404 as non-retryable and 500 as retryable with recovery via retry()', async () => {
    const previews = configure({ withEvents: false });
    const missingId = '00000000-0000-4000-8000-000000000404';
    const standing = workspacesGoldenMaster(STANDING, 'getAgent');

    const missing = previews.of(missingId);
    const flaky = previews.of(standing.agentId);
    expect(missing()).toEqual({ status: 'loading' });
    expect(flaky()).toEqual({ status: 'loading' });
    await settle();

    http
      .expectOne(`/workspaces/api/agents/${missingId}`)
      .flush(workspacesGoldenMaster(NO_AGENT, 'getAgent'), {
        status: 404,
        statusText: 'Not Found',
      });
    http
      .expectOne(`/workspaces/api/agents/${standing.agentId}`)
      .flush(null, { status: 503, statusText: 'Unavailable' });
    await settle();

    expect(missing()).toEqual({ status: 'error', retryable: false });
    expect(flaky()).toEqual({ status: 'error', retryable: true });

    // Retrying a non-retryable 404 does nothing.
    previews.retry(missingId);
    await settle();

    // Retrying a 503 re-fetches and recovers.
    previews.retry(standing.agentId);
    expect(flaky()).toEqual({ status: 'loading' });
    await settle();
    http.expectOne(`/workspaces/api/agents/${standing.agentId}`).flush(standing);
    await settle();

    const recovered = flaky();
    expect(recovered.status).toBe('ready');
    if (recovered.status === 'ready') {
      expect(recovered.info.name).toBe('developer');
    }
  });

  it('does not fetch on server platform', async () => {
    const previews = configure({ platform: 'server' });
    expect(previews.of('agent-1')()).toEqual({ status: 'error', retryable: false });
    await settle();
  });
});
