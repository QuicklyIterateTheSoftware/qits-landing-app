import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  QITS_DOMAIN_EVENTS,
  QITS_ELEMENT_SHARE,
  type QitsElementScreenshot,
  type QitsElementShareHandler,
} from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../api/workspaces/client/client.gen';
import { adhocAgent, stopped, waiting } from '../../../testing/adhoc';
import { FakeLiveStreams } from '../../../testing/live-release';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';
import { ActiveAgents } from './active-agents';
import type { ListedAgent } from './agents.consumes';
import {
  ActiveAgentContext,
  agentIdFromRouteUrl,
  formatAgentShareDetail,
  formatElementSharePrompt,
  isShareableAgent,
  provideElementShare,
} from './element-share';

const settle = () => new Promise((resolve) => setTimeout(resolve));

function makeAgent(overrides: Partial<ListedAgent> = {}): ListedAgent {
  return {
    agentId: 'agent-1',
    projectSlug: 'qits',
    workspaceRowId: 42,
    entityId: 'qits-6088',
    entityTitle: 'Element screenshot picker',
    entityStatus: 'IMPLEMENTING',
    entityBlocked: false,
    state: 'ACTIVE',
    runState: 'RUNNING',
    admin: false,
    activity: 'BUSY',
    waitingSince: null,
    waitingOn: null,
    waitingOnSince: null,
    lastActivityAt: null,
    waits: [],
    attention: null,
    blockedAt: null,
    deskAskedAt: null,
    phase: 'READY',
    phaseSince: null,
    harness: 'AGY',
    wrapperBranch: 'ticket/qits-6088',
    sessionName: '1/2 qits-6088 Element screenshot picker',
    ...overrides,
  };
}

function makeScreenshot(overrides: Partial<QitsElementScreenshot> = {}): QitsElementScreenshot {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  return {
    mimeType: 'image/png',
    dataBase64: 'iVBORw0KGgo=',
    blob: new Blob([bytes], { type: 'image/png' }),
    width: 320,
    height: 180,
    tag: 'button',
    selector: 'button.save-btn',
    url: 'https://qits.example/projects/qits/work?view=board',
    ...overrides,
  };
}

describe('element-share pure helpers', () => {
  it('filters to active running agents placed in a workspace container', () => {
    expect(isShareableAgent(makeAgent())).toBe(true);
    expect(isShareableAgent(makeAgent({ adhoc: true, phase: 'READY', runState: 'RUNNING' }))).toBe(
      true,
    );

    expect(isShareableAgent(makeAgent({ agentId: '' }))).toBe(false);
    expect(isShareableAgent(makeAgent({ workspaceRowId: null }))).toBe(false);
    expect(isShareableAgent(makeAgent({ workspaceRowId: undefined }))).toBe(false);
    expect(isShareableAgent(makeAgent({ runState: 'STOPPED' }))).toBe(false);
    expect(isShareableAgent(makeAgent({ runState: 'QUEUED' }))).toBe(false);
    expect(isShareableAgent(makeAgent(adhocAgent(waiting) as Partial<ListedAgent>))).toBe(false);
    expect(isShareableAgent(makeAgent(adhocAgent(stopped) as Partial<ListedAgent>))).toBe(false);
  });

  it('formats concise agent share details from harness, project, and activity', () => {
    expect(formatAgentShareDetail(makeAgent())).toBe('AGY · qits · working');
    expect(
      formatAgentShareDetail(
        makeAgent({ harness: 'CLAUDE', projectSlug: 'demo', activity: 'WAITING' }),
      ),
    ).toBe('CLAUDE · demo · waiting on you');
    expect(
      formatAgentShareDetail(
        makeAgent({ harness: undefined, projectSlug: undefined, entityId: null, activity: null }),
      ),
    ).toBeUndefined();
  });

  it('extracts agentId from /agents/:agentId routes while excluding archive and workers', () => {
    expect(agentIdFromRouteUrl('/agents/agent-123')).toBe('agent-123');
    expect(agentIdFromRouteUrl('/agents/agent-123/terminal')).toBe('agent-123');
    expect(agentIdFromRouteUrl('/agents/agent-123/chat?draft=1#top')).toBe('agent-123');
    expect(agentIdFromRouteUrl('/agents/my%20agent/files')).toBe('my agent');

    expect(agentIdFromRouteUrl('/agents/archive')).toBeNull();
    expect(agentIdFromRouteUrl('/agents/archive?project=qits')).toBeNull();
    expect(agentIdFromRouteUrl('/agents/workers')).toBeNull();
    expect(agentIdFromRouteUrl('/agents/workers/queue')).toBeNull();
    expect(agentIdFromRouteUrl('/agents')).toBeNull();
    expect(agentIdFromRouteUrl('/projects/qits')).toBeNull();
  });

  it('formats prompts with and without a user note', () => {
    const shot = makeScreenshot();
    expect(formatElementSharePrompt(shot, '/var/tmp/qits-agent-images/a1/1.png', '')).toBe(
      'UI element screenshot from /projects/qits/work (button, 320x180px): /var/tmp/qits-agent-images/a1/1.png\n' +
        'Please inspect this image.',
    );
    expect(
      formatElementSharePrompt(shot, '/var/tmp/qits-agent-images/a1/1.png', '  Fix this padding  '),
    ).toBe(
      'Fix this padding\n\n' +
        'UI element screenshot from /projects/qits/work (button, 320x180px): /var/tmp/qits-agent-images/a1/1.png\n' +
        'Please inspect this image.',
    );
  });
});

describe('provideElementShare (QITS_ELEMENT_SHARE)', () => {
  let http: HttpTestingController;
  let live: FakeLiveStreams;
  let routerUrl: string;
  let navigateCalls: unknown[];

  function configure(options?: { platform?: 'browser' | 'server'; routerUrl?: string }) {
    live = new FakeLiveStreams();
    live.exist = false;
    routerUrl = options?.routerUrl ?? '/projects/qits';
    navigateCalls = [];
    workspacesClient.setConfig({ baseUrl: '' });
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: options?.platform ?? 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
        provideTestPlatformOrigins({ workspaces: 'https://workspaces.qits.example' }),
        live.provider,
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
        {
          provide: Router,
          useValue: {
            get url() {
              return routerUrl;
            },
            navigate: (...args: unknown[]) => {
              navigateCalls.push(args);
              return Promise.resolve(true);
            },
            navigateByUrl: (...args: unknown[]) => {
              navigateCalls.push(args);
              return Promise.resolve(true);
            },
          },
        },
        provideElementShare(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(QITS_ELEMENT_SHARE) as QitsElementShareHandler;
  }

  afterEach(() => {
    try {
      http?.verify();
    } finally {
      workspacesClient.setConfig({ baseUrl: '' });
      TestBed.resetTestingModule();
    }
  });

  it('triggers ActiveAgents read when not yet populated, filters shareable agents, and labels with agentTitle', async () => {
    const handler = configure();

    const targetsPromise = handler.listTargets();
    TestBed.tick();
    await settle();

    const req = http.expectOne('/workspaces/api/agents?state=ACTIVE');
    req.flush({
      agents: [
        makeAgent({
          agentId: 'run-1',
          sessionName: '1/2 qits-6088 Element picker',
          harness: 'AGY',
          projectSlug: 'qits',
          activity: 'BUSY',
        }),
        makeAgent({
          agentId: 'stopped-1',
          runState: 'STOPPED',
        }),
        makeAgent({
          agentId: 'no-slot',
          workspaceRowId: null,
        }),
        makeAgent({
          ...(adhocAgent({ ...waiting, name: 'adhoc-wait' }) as Partial<ListedAgent>),
          agentId: 'adhoc-asleep',
          workspaceRowId: 9,
        }),
        makeAgent({
          agentId: 'run-2',
          sessionName: undefined,
          entityId: null,
          displayName: 'Ad hoc 2',
          harness: 'CLAUDE',
          projectSlug: 'qits',
          activity: 'WAITING',
        }),
      ],
    });
    await settle();
    TestBed.tick();

    const targets = await targetsPromise;
    expect(targets).toEqual([
      {
        id: 'run-1',
        label: '1/2 qits-6088 Element picker',
        detail: 'AGY · qits · working',
      },
      {
        id: 'run-2',
        label: 'Ad hoc 2',
        detail: 'CLAUDE · qits · waiting on you',
      },
    ]);

    // Subsequent call reuses populated ActiveAgents with zero extra HTTP requests.
    const cached = await handler.listTargets();
    expect(cached).toEqual(targets);
    http.expectNone('/workspaces/api/agents?state=ACTIVE');
  });

  it('returns empty targets on server platform without making HTTP requests', async () => {
    const handler = configure({ platform: 'server' });
    await expect(handler.listTargets()).resolves.toEqual([]);
    http.expectNone(() => true);
  });

  it('prioritizes Voice Live context over /agents/:agentId route and falls back to null', () => {
    const handler = configure({ routerUrl: '/agents/route-agent/terminal' });
    const ctx = TestBed.inject(ActiveAgentContext);

    // Route fallback when no live session is active.
    expect(handler.preferredTargetId?.()).toBe('route-agent');

    // Voice Live takes precedence over current route.
    ctx.setLiveAgent('voice-agent');
    expect(handler.preferredTargetId?.()).toBe('voice-agent');

    // Clearing a different agent id does not wipe the active voice agent.
    ctx.clearLiveAgent('other-agent');
    expect(handler.preferredTargetId?.()).toBe('voice-agent');

    // Clearing the matching agent id falls back to the route.
    ctx.clearLiveAgent('voice-agent');
    expect(handler.preferredTargetId?.()).toBe('route-agent');

    // Archive and workers subpaths are excluded.
    routerUrl = '/agents/archive';
    expect(handler.preferredTargetId?.()).toBeNull();
    routerUrl = '/agents/workers';
    expect(handler.preferredTargetId?.()).toBeNull();
    routerUrl = '/projects/qits';
    expect(handler.preferredTargetId?.()).toBeNull();
  });

  it('uploads PNG to agent images endpoint then prompts agent with container path and note without navigating', async () => {
    const handler = configure();
    const activeAgents = TestBed.inject(ActiveAgents);
    TestBed.tick();
    await settle();
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
      agents: [
        makeAgent({
          agentId: 'agent-1',
          sessionName: '1/2 qits-6088 Picker',
        }),
      ],
    });
    await settle();
    TestBed.tick();
    expect(activeAgents.agents()).toHaveLength(1);
    await handler.listTargets();

    const shot = makeScreenshot();
    const sendPromise = handler.send({
      targetId: 'agent-1',
      screenshot: shot,
      note: 'Alignment is off here',
    });
    await settle();

    const uploadReq = http.expectOne(
      'https://workspaces.qits.example/workspaces/agent/agent-1/images',
    );
    expect(uploadReq.request.method).toBe('POST');
    expect(uploadReq.request.headers.get('Content-Type')).toBe('image/png');
    expect(uploadReq.request.body).toBe(shot.blob);
    uploadReq.flush(
      { path: '/var/tmp/qits-agent-images/agent-1/shot-1.png' },
      { status: 201, statusText: 'Created' },
    );
    await settle();

    const promptReq = http.expectOne('/workspaces/api/agents/agent-1/prompt');
    expect(promptReq.request.method).toBe('POST');
    expect(promptReq.request.body).toEqual({
      compactFirst: false,
      text:
        'Alignment is off here\n\n' +
        'UI element screenshot from /projects/qits/work (button, 320x180px): /var/tmp/qits-agent-images/agent-1/shot-1.png\n' +
        'Please inspect this image.',
    });
    promptReq.flush({
      agentId: 'agent-1',
      delivered: true,
      launched: false,
      resumed: false,
      detail: 'Delivered',
    });

    await expect(sendPromise).resolves.toEqual({
      summary: 'Sent screenshot to 1/2 qits-6088 Picker',
    });
    expect(navigateCalls).toEqual([]);
  });

  it('sends default prompt text when note is blank', async () => {
    const handler = configure();
    const shot = makeScreenshot();

    const sendPromise = handler.send({
      targetId: 'agent-2',
      screenshot: shot,
      note: '   ',
    });
    await settle();

    http
      .expectOne('https://workspaces.qits.example/workspaces/agent/agent-2/images')
      .flush(
        { path: '/var/tmp/qits-agent-images/agent-2/shot-2.png' },
        { status: 201, statusText: 'Created' },
      );
    await settle();

    const promptReq = http.expectOne('/workspaces/api/agents/agent-2/prompt');
    expect(promptReq.request.body).toEqual({
      compactFirst: false,
      text:
        'UI element screenshot from /projects/qits/work (button, 320x180px): /var/tmp/qits-agent-images/agent-2/shot-2.png\n' +
        'Please inspect this image.',
    });
    promptReq.flush({ agentId: 'agent-2', delivered: true });

    await expect(sendPromise).resolves.toEqual({
      summary: 'Sent screenshot to agent-2',
    });
  });

  it('throws readable upload refusal and never calls AGENT_PROMPT when image upload fails', async () => {
    const handler = configure();
    const sendPromise = handler.send({
      targetId: 'agent-1',
      screenshot: makeScreenshot(),
      note: 'Check this',
    });
    await settle();

    http
      .expectOne('https://workspaces.qits.example/workspaces/agent/agent-1/images')
      .flush(
        { message: 'The image is larger than 20 MB' },
        { status: 413, statusText: 'Too Large' },
      );

    await expect(sendPromise).rejects.toThrow(
      'Could not paste image: The image is larger than 20 MB.',
    );
    http.expectNone('/workspaces/api/agents/agent-1/prompt');
  });

  it('rejects and never prompts when upload returns an empty path', async () => {
    const handler = configure();
    const sendPromise = handler.send({
      targetId: 'agent-1',
      screenshot: makeScreenshot(),
      note: '',
    });
    await settle();

    http
      .expectOne('https://workspaces.qits.example/workspaces/agent/agent-1/images')
      .flush({ path: '   ' }, { status: 201, statusText: 'Created' });

    await expect(sendPromise).rejects.toThrow(
      'Could not paste image: the service returned no path.',
    );
    http.expectNone('/workspaces/api/agents/agent-1/prompt');
  });

  it('surfaces prompt refusal when AGENT_PROMPT fails', async () => {
    const handler = configure();
    const sendPromise = handler.send({
      targetId: 'agent-1',
      screenshot: makeScreenshot(),
      note: 'Look at this',
    });
    await settle();

    http
      .expectOne('https://workspaces.qits.example/workspaces/agent/agent-1/images')
      .flush(
        { path: '/var/tmp/qits-agent-images/agent-1/shot.png' },
        { status: 201, statusText: 'Created' },
      );
    await settle();

    http
      .expectOne('/workspaces/api/agents/agent-1/prompt')
      .flush(
        { message: 'Only the leader can prompt this agent', code: 'ADHOC_NOT_LEADER' },
        { status: 403, statusText: 'Forbidden' },
      );

    await expect(sendPromise).rejects.toThrow(
      'Could not send prompt to agent: 403 Only the leader can prompt this agent.',
    );
  });
});
