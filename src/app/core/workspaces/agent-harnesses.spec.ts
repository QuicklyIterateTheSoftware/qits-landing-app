import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../api/workspaces/client/client.gen';
import { workspacesGoldenMaster } from '../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../testing/live-release';
import { AgentHarnesses, useAgentHarness } from './agent-harnesses';

const STARTING = 'an agent whose workspace is starting';
const DRAFTED = 'an agent with a saved prompt draft';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('AgentHarnesses / useAgentHarness', () => {
  let http: HttpTestingController;
  let live: FakeLiveStreams;

  function configure(platform: 'browser' | 'server' = 'browser') {
    live = new FakeLiveStreams();
    live.exist = false;
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: platform },
        provideHttpClient(),
        provideHttpClientTesting(),
        live.provider,
        provideHeyApiClient(workspacesClient),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => {
    try {
      http?.verify();
    } finally {
      TestBed.resetTestingModule();
    }
  });

  it('resolves harness from ActiveAgents with zero extra AGENT_DETAIL calls', async () => {
    configure('browser');
    const listed = workspacesGoldenMaster(STARTING, 'listAgents');
    const agyId = listed.agents[0].agentId;
    const activeId = signal<string | null>(agyId);

    const harness = TestBed.runInInjectionContext(() =>
      useAgentHarness({ activeAgentId: () => activeId() }),
    );
    expect(harness()).toBeNull();
    TestBed.tick();
    await settle();

    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
      agents: [{ ...listed.agents[0], harness: 'AGY' }],
    });
    await settle();
    TestBed.tick();

    expect(harness()).toBe('AGY');
    http.expectNone(`/workspaces/api/agents/${agyId}`);
  });

  it('falls back to AGENT_DETAIL once when the agent is not yet in ActiveAgents', async () => {
    configure('browser');
    const detail = workspacesGoldenMaster(DRAFTED, 'getAgent');
    const newId = 'newly-started-agy';
    const activeId = signal<string | null>(newId);

    const harness = TestBed.runInInjectionContext(() =>
      useAgentHarness({ activeAgentId: () => activeId() }),
    );
    expect(harness()).toBeNull();
    TestBed.tick();
    await settle();

    // ActiveAgents settles without `newId`.
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({ agents: [] });
    await settle();
    TestBed.tick();

    // Triggering read after ActiveAgents settled initiates one AGENT_DETAIL fallback.
    expect(harness()).toBeNull();
    await settle();

    http
      .expectOne(`/workspaces/api/agents/${newId}`)
      .flush({ ...detail, agentId: newId, harness: 'AGY' });
    await settle();
    TestBed.tick();

    expect(harness()).toBe('AGY');
  });

  it('returns knownHarness directly without instantiating ActiveAgents or calling HTTP', async () => {
    configure('browser');
    const activeId = signal<string | null>('agent-1');
    const known = signal<string | null>('AGY');

    const harness = TestBed.runInInjectionContext(() =>
      useAgentHarness({
        activeAgentId: () => activeId(),
        knownHarness: () => known(),
      }),
    );

    expect(harness()).toBe('AGY');
    TestBed.tick();
    await settle();
    http.expectNone(() => true);
  });

  it('stays null on server platform', () => {
    configure('server');
    const harnesses = TestBed.inject(AgentHarnesses);
    expect(harnesses.of('agent-1')()).toBeNull();
  });
});
