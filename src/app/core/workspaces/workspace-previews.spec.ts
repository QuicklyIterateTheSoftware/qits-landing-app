import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../api/workspaces/client/client.gen';
import { DomainEvents } from '$core/events/domain-events';
import { workspacesGoldenMaster } from '../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../testing/live-release';
import { parseWorkspaceSlotId, WorkspacePreviews } from './workspace-previews';

const SLOT = 'a workspace slot hosting agents';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('parseWorkspaceSlotId', () => {
  it('parses positive numeric ws-<digits> ids case-insensitively', () => {
    expect(parseWorkspaceSlotId('ws-1')).toBe(1);
    expect(parseWorkspaceSlotId('ws-1000178')).toBe(1000178);
    expect(parseWorkspaceSlotId('WS-42')).toBe(42);
    expect(parseWorkspaceSlotId(' ws-7 ')).toBe(7);
  });

  it('rejects node names, zero, overflow, and non-numeric strings', () => {
    expect(parseWorkspaceSlotId('ws-proof')).toBeUndefined();
    expect(parseWorkspaceSlotId('ws-0')).toBeUndefined();
    expect(parseWorkspaceSlotId('workspace 17')).toBeUndefined();
    expect(parseWorkspaceSlotId('ws-')).toBeUndefined();
    expect(parseWorkspaceSlotId('ws-12a')).toBeUndefined();
    expect(parseWorkspaceSlotId('ws-99999999999999999999')).toBeUndefined();
    expect(parseWorkspaceSlotId('')).toBeUndefined();
    expect(parseWorkspaceSlotId(null)).toBeUndefined();
    expect(parseWorkspaceSlotId(undefined)).toBeUndefined();
  });
});

describe('WorkspacePreviews', () => {
  let http: HttpTestingController;
  let previews: WorkspacePreviews;

  function setup(options: { server?: boolean; withEvents?: boolean } = {}) {
    const live = new FakeLiveStreams();
    live.exist = false;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        live.provider,
        provideHeyApiClient(workspacesClient),
        ...(options.server ? [{ provide: PLATFORM_ID, useValue: 'server' }] : []),
        ...(options.withEvents
          ? [
              { provide: DomainEvents, useValue: { on: () => NEVER } },
              { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
            ]
          : []),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    previews = TestBed.inject(WorkspacePreviews);
  }

  afterEach(() => {
    try {
      http?.verify();
    } finally {
      TestBed.resetTestingModule();
    }
  });

  it('fires zero requests on peek and uses seeded slots without fetching', () => {
    setup();
    const state = previews.peek(1);
    expect(state()).toEqual({ status: 'idle' });
    previews.seed([{ id: 1, workspaceId: 'ws-1', runtimeStatus: 'RUNNING' }]);
    expect(state()).toEqual({
      status: 'loaded',
      slot: { id: 1, workspaceId: 'ws-1', runtimeStatus: 'RUNNING' },
    });
    previews.load(1);
    http.expectNone('/workspaces/api/workspaces/1');
  });

  it('fetches lazily on load, deduplicates in flight, and caches the loaded slot', async () => {
    setup();
    const state = previews.peek(1);
    previews.load(1);
    previews.load(1);
    expect(state()).toEqual({ status: 'loading' });
    await settle();

    const req = http.expectOne('/workspaces/api/workspaces/1');
    req.flush(workspacesGoldenMaster(SLOT, 'getWorkspace'));
    await settle();

    const current = state();
    expect(current.status).toBe('loaded');
    if (current.status === 'loaded') {
      expect(current.slot.workspaceId).toBe('ws-contract');
      expect(current.slot.projectSlug).toBe('contract-qits');
      expect(current.slot.repository).toBe('invoices');
    }

    // Subsequent loads reuse the cached slot without another HTTP request.
    previews.load(1);
    http.expectNone('/workspaces/api/workspaces/1');
  });

  it('maps 404 to missing and keeps it cached', async () => {
    setup();
    const state = previews.peek(999);
    previews.load(999);
    await settle();
    http.expectOne('/workspaces/api/workspaces/999').flush(null, {
      status: 404,
      statusText: 'Not Found',
    });
    await settle();
    expect(state()).toEqual({ status: 'missing' });

    previews.load(999);
    http.expectNone('/workspaces/api/workspaces/999');
  });

  it('maps non-404 failures to error and supports explicit retry', async () => {
    setup();
    const state = previews.peek(7);
    previews.load(7);
    await settle();
    http.expectOne('/workspaces/api/workspaces/7').flush(null, {
      status: 500,
      statusText: 'Server Error',
    });
    await settle();
    expect(state()).toEqual({ status: 'error' });

    // load() does not auto-hammer an errored slot.
    previews.load(7);
    await settle();
    http.expectNone('/workspaces/api/workspaces/7');

    // retry() re-fetches and transitions back to loaded.
    previews.retry(7);
    expect(state()).toEqual({ status: 'loading' });
    await settle();
    http
      .expectOne('/workspaces/api/workspaces/7')
      .flush(workspacesGoldenMaster(SLOT, 'getWorkspace'));
    await settle();
    expect(state().status).toBe('loaded');
  });

  it('reads live active agents from ActiveAgents without extra requests when domain events are provided', async () => {
    setup({ withEvents: true });
    expect(previews.agentsIn(1)).toEqual([]);
    await settle();
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
      agents: [
        { agentId: 'a-1', workspaceRowId: 1, entityId: 'qits-10', harness: 'CLAUDE' },
        { agentId: 'a-2', workspaceRowId: 2, entityId: 'qits-11', harness: 'AGY' },
      ],
    });
    await settle();
    expect(previews.agentsIn(1).map((a) => a.agentId)).toEqual(['a-1']);
    expect(previews.agentsIn(2).map((a) => a.agentId)).toEqual(['a-2']);
  });

  it('is a no-op on the server', () => {
    setup({ server: true, withEvents: true });
    previews.load(1);
    previews.retry(1);
    expect(previews.peek(1)()).toEqual({ status: 'idle' });
    expect(previews.agentsIn(1)).toEqual([]);
  });
});
