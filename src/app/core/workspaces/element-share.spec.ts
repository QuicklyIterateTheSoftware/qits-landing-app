import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  QITS_AGENT_AUDIO_ENGINE_FACTORY,
  QITS_AUDIO_WEB_SOCKET,
  QITS_DOMAIN_EVENTS,
  QITS_ELEMENT_SHARE,
  QitsAgentVoiceService,
  WEB_SOCKET_CLOSED,
  WEB_SOCKET_CONNECTING,
  WEB_SOCKET_OPEN,
  type AgentAudioEngine,
  type AudioWebSocketLike,
  type QitsElementScreenshot,
  type QitsElementShareHandler,
  type QitsElementShareTarget,
  type WebSocketLike,
} from '@qits/angular';
import { NEVER } from 'rxjs';
import { WEB_SOCKET } from '$core/platform/web-socket';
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
  ELEMENT_SHARE_TARGET_KEY,
  formatAgentShareDetail,
  formatElementSharePrompt,
  imageIdFromPath,
  isShareableAgent,
  NATIVE_VOICE_AGENT_EVENT,
  NATIVE_VOICE_AGENT_WINDOW_KEY,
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

  it('includes a running project refiner named agent and excludes it when not running (qits-6096)', () => {
    const refiner = makeAgent({
      agentId: 'refiner',
      kind: 'PROJECT',
      name: 'refiner',
      displayName: undefined,
      sessionName: undefined,
      entityId: null,
      entityTitle: null,
      entityStatus: null,
      workspaceRowId: 1000178,
      projectSlug: 'qits',
      harness: 'CLAUDE',
      activity: 'IDLE',
      runState: 'RUNNING',
      phase: 'READY',
    });
    expect(isShareableAgent(refiner)).toBe(true);
    expect(isShareableAgent({ ...refiner, runState: 'STOPPED' })).toBe(false);
    expect(isShareableAgent({ ...refiner, workspaceRowId: null })).toBe(false);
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

  it('extracts imageId basename from uploaded container paths (qits-6095)', () => {
    expect(
      imageIdFromPath('/var/tmp/qits-agent-images/a1/0195a000-0000-7000-8000-000000000001.png'),
    ).toBe('0195a000-0000-7000-8000-000000000001.png');
    expect(imageIdFromPath('  /var/tmp/qits-agent-images/a1/shot.png/  ')).toBe('shot.png');
    expect(imageIdFromPath('shot.jpg')).toBe('shot.jpg');
    expect(imageIdFromPath('   ')).toBe('');
  });

  it('formats prompts with and without a user note or frozen HTML path', () => {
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
    expect(
      formatElementSharePrompt(
        shot,
        '/var/tmp/qits-agent-images/a1/0195a000-0000-7000-8000-000000000001.png',
        'Try a pill button',
        '/var/tmp/qits-agent-images/a1/0195a000-0000-7000-8000-000000000001.html',
      ),
    ).toBe(
      'Try a pill button\n\n' +
        'UI element screenshot from /projects/qits/work (button, 320x180px): /var/tmp/qits-agent-images/a1/0195a000-0000-7000-8000-000000000001.png\n' +
        'Frozen HTML snapshot: /var/tmp/qits-agent-images/a1/0195a000-0000-7000-8000-000000000001.html\n' +
        'Please inspect this image. To pitch a modified revision in F7, run: qits agents images pitch --image 0195a000-0000-7000-8000-000000000001.png --html <file> --note "..."',
    );
    expect(formatElementSharePrompt(shot, '/var/tmp/qits-agent-images/a1/1.png', '', '   ')).toBe(
      'UI element screenshot from /projects/qits/work (button, 320x180px): /var/tmp/qits-agent-images/a1/1.png\n' +
        'Please inspect this image.',
    );
    expect(
      formatElementSharePrompt(
        makeScreenshot({ scope: 'element' }),
        '/var/tmp/qits-agent-images/a1/1.png',
        '',
      ),
    ).toBe(
      'UI element screenshot from /projects/qits/work (button, 320x180px): /var/tmp/qits-agent-images/a1/1.png\n' +
        'Please inspect this image.',
    );
  });

  it('formats whole-page prompts cleanly with and without a user note or frozen HTML path (qits-6217)', () => {
    const pageShot = makeScreenshot({
      scope: 'page',
      tag: 'page',
      selector: 'viewport',
      width: 1280,
      height: 720,
    });
    expect(formatElementSharePrompt(pageShot, '/var/tmp/qits-agent-images/a1/page.png', '')).toBe(
      'Whole-page screenshot from /projects/qits/work (1280x720px): /var/tmp/qits-agent-images/a1/page.png\n' +
        'Please inspect this image.',
    );
    expect(
      formatElementSharePrompt(
        pageShot,
        '/var/tmp/qits-agent-images/a1/page.png',
        '  Review overall layout  ',
      ),
    ).toBe(
      'Review overall layout\n\n' +
        'Whole-page screenshot from /projects/qits/work (1280x720px): /var/tmp/qits-agent-images/a1/page.png\n' +
        'Please inspect this image.',
    );
    expect(
      formatElementSharePrompt(
        pageShot,
        '/var/tmp/qits-agent-images/a1/0195a000-0000-7000-8000-000000000002.png',
        'Check header spacing',
        '/var/tmp/qits-agent-images/a1/0195a000-0000-7000-8000-000000000002.html',
      ),
    ).toBe(
      'Check header spacing\n\n' +
        'Whole-page screenshot from /projects/qits/work (1280x720px): /var/tmp/qits-agent-images/a1/0195a000-0000-7000-8000-000000000002.png\n' +
        'Frozen HTML snapshot: /var/tmp/qits-agent-images/a1/0195a000-0000-7000-8000-000000000002.html\n' +
        'Please inspect this image. To pitch a modified revision in F7, run: qits agents images pitch --image 0195a000-0000-7000-8000-000000000002.png --html <file> --note "..."',
    );
  });
});

describe('provideElementShare (QITS_ELEMENT_SHARE)', () => {
  let http: HttpTestingController;
  let live: FakeLiveStreams;
  let routerUrl: string;
  let navigateCalls: unknown[];

  function configure(options?: {
    platform?: 'browser' | 'server';
    routerUrl?: string;
    withDomainEvents?: boolean;
    document?: Document;
  }) {
    live = new FakeLiveStreams();
    live.exist = false;
    routerUrl = options?.routerUrl ?? '/projects/qits';
    navigateCalls = [];
    workspacesClient.setConfig({ baseUrl: '' });
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: options?.platform ?? 'browser' },
        ...(options?.document ? [{ provide: DOCUMENT, useValue: options.document }] : []),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(workspacesClient),
        provideTestPlatformOrigins({ workspaces: 'https://workspaces.qits.example' }),
        live.provider,
        ...(options?.withDomainEvents === false
          ? []
          : [{ provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } }]),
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

  function makeTargets(...ids: string[]): readonly QitsElementShareTarget[] {
    return ids.map((id) => ({ id, label: `Agent ${id}` }));
  }

  function clearNativeWindowHint(): void {
    delete (window as Window & { [NATIVE_VOICE_AGENT_WINDOW_KEY]?: unknown })[
      NATIVE_VOICE_AGENT_WINDOW_KEY
    ];
  }

  beforeEach(() => {
    localStorage.clear();
    clearNativeWindowHint();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    clearNativeWindowHint();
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

  it('lists a running project refiner agent as a share target and persists it once picked (qits-6096)', async () => {
    const handler = configure({
      routerUrl: '/projects/qits/components/qits-landing-app/ui-builder',
    });

    const targetsPromise = handler.listTargets();
    TestBed.tick();
    await settle();

    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
      agents: [
        makeAgent({
          agentId: 'refiner',
          kind: 'PROJECT',
          name: 'refiner',
          displayName: undefined,
          sessionName: undefined,
          entityId: null,
          entityTitle: null,
          entityStatus: null,
          workspaceRowId: 1000178,
          projectSlug: 'qits',
          harness: 'CLAUDE',
          activity: 'IDLE',
          runState: 'RUNNING',
          phase: 'READY',
        }),
        makeAgent({
          agentId: 'front-desk',
          kind: 'PROJECT',
          name: 'front-desk',
          displayName: undefined,
          sessionName: undefined,
          entityId: null,
          entityTitle: null,
          entityStatus: null,
          workspaceRowId: 1000179,
          projectSlug: 'qits',
          runState: 'STOPPED',
        }),
      ],
    });
    await settle();
    TestBed.tick();

    const targets = await targetsPromise;
    expect(targets).toEqual([
      {
        id: 'refiner',
        label: 'refiner',
        detail: 'CLAUDE · qits · idle',
      },
    ]);

    handler.setPersistedTargetId?.('refiner');
    expect(localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBe('refiner');
    expect(handler.persistedTargetId?.()).toBe('refiner');
    expect(handler.preferredTargetId?.(targets)).toBe('refiner');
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
      agentId: 'agent-1',
      imageId: 'shot-1.png',
      agentLabel: '1/2 qits-6088 Picker',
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
      agentId: 'agent-2',
      imageId: 'shot-2.png',
      agentLabel: 'agent-2',
    });
  });

  it('omits imageId from the share result when uploaded path has no basename', async () => {
    const handler = configure();
    const shot = makeScreenshot();

    const sendPromise = handler.send({
      targetId: 'agent-3',
      screenshot: shot,
      note: '',
    });
    await settle();

    http
      .expectOne('https://workspaces.qits.example/workspaces/agent/agent-3/images')
      .flush({ path: '/' }, { status: 201, statusText: 'Created' });
    await settle();

    http
      .expectOne('/workspaces/api/agents/agent-3/prompt')
      .flush({ agentId: 'agent-3', delivered: true });

    const result = await sendPromise;
    expect(result).toEqual({
      summary: 'Sent screenshot to agent-3',
      agentId: 'agent-3',
      agentLabel: 'agent-3',
    });
    expect(result && 'imageId' in result).toBe(false);
  });

  it('uploads frozen capture HTML alongside PNG and includes both paths and pitch CLI hint in prompt (qits-6095)', async () => {
    const handler = configure();
    const imageId = '0195a000-0000-7000-8000-000000000001.png';
    const pngPath = `/var/tmp/qits-agent-images/agent-1/${imageId}`;
    const htmlPath = '/var/tmp/qits-agent-images/agent-1/0195a000-0000-7000-8000-000000000001.html';
    const htmlDoc = '<!doctype html><html><body><button>Save</button></body></html>';
    const shot = makeScreenshot({
      width: 320,
      height: 180,
      html: htmlDoc,
      backdropColor: '#0f172a',
      colorScheme: 'dark',
    });

    const sendPromise = handler.send({
      targetId: 'agent-1',
      screenshot: shot,
      note: 'Tighten spacing',
    });
    await settle();

    http
      .expectOne('https://workspaces.qits.example/workspaces/agent/agent-1/images')
      .flush({ path: pngPath }, { status: 201, statusText: 'Created' });
    await settle();

    const htmlReq = http.expectOne(
      `https://workspaces.qits.example/workspaces/agent/agent-1/images/${imageId}/html`,
    );
    expect(htmlReq.request.method).toBe('PUT');
    expect(htmlReq.request.body).toEqual({
      html: htmlDoc,
      width: 320,
      height: 180,
      backdropColor: '#0f172a',
      colorScheme: 'dark',
    });
    htmlReq.flush({ id: imageId, htmlPath, htmlBytes: htmlDoc.length });
    await settle();

    const promptReq = http.expectOne('/workspaces/api/agents/agent-1/prompt');
    expect(promptReq.request.body).toEqual({
      compactFirst: false,
      text:
        'Tighten spacing\n\n' +
        `UI element screenshot from /projects/qits/work (button, 320x180px): ${pngPath}\n` +
        `Frozen HTML snapshot: ${htmlPath}\n` +
        `Please inspect this image. To pitch a modified revision in F7, run: qits agents images pitch --image ${imageId} --html <file> --note "..."`,
    });
    promptReq.flush({ agentId: 'agent-1', delivered: true });

    await expect(sendPromise).resolves.toEqual({
      summary: 'Sent screenshot to agent-1',
      agentId: 'agent-1',
      imageId,
      agentLabel: 'agent-1',
    });
  });

  it('uploads PNG and frozen HTML and formats whole-page prompt when scope is page (qits-6217)', async () => {
    const handler = configure();
    const imageId = '0195a000-0000-7000-8000-000000000099.png';
    const pngPath = `/var/tmp/qits-agent-images/agent-1/${imageId}`;
    const htmlPath = '/var/tmp/qits-agent-images/agent-1/0195a000-0000-7000-8000-000000000099.html';
    const htmlDoc = '<!doctype html><html><body><main>Page</main></body></html>';
    const shot = makeScreenshot({
      scope: 'page',
      tag: 'page',
      selector: 'viewport',
      width: 1280,
      height: 720,
      html: htmlDoc,
      backdropColor: '#ffffff',
      colorScheme: 'light',
    });

    const sendPromise = handler.send({
      targetId: 'agent-1',
      screenshot: shot,
      note: 'Whole page spacing',
    });
    await settle();

    http
      .expectOne('https://workspaces.qits.example/workspaces/agent/agent-1/images')
      .flush({ path: pngPath }, { status: 201, statusText: 'Created' });
    await settle();

    const htmlReq = http.expectOne(
      `https://workspaces.qits.example/workspaces/agent/agent-1/images/${imageId}/html`,
    );
    expect(htmlReq.request.method).toBe('PUT');
    expect(htmlReq.request.body).toEqual({
      html: htmlDoc,
      width: 1280,
      height: 720,
      backdropColor: '#ffffff',
      colorScheme: 'light',
    });
    htmlReq.flush({ id: imageId, htmlPath, htmlBytes: htmlDoc.length });
    await settle();

    const promptReq = http.expectOne('/workspaces/api/agents/agent-1/prompt');
    expect(promptReq.request.body).toEqual({
      compactFirst: false,
      text:
        'Whole page spacing\n\n' +
        `Whole-page screenshot from /projects/qits/work (1280x720px): ${pngPath}\n` +
        `Frozen HTML snapshot: ${htmlPath}\n` +
        `Please inspect this image. To pitch a modified revision in F7, run: qits agents images pitch --image ${imageId} --html <file> --note "..."`,
    });
    promptReq.flush({ agentId: 'agent-1', delivered: true });

    await expect(sendPromise).resolves.toEqual({
      summary: 'Sent screenshot to agent-1',
      agentId: 'agent-1',
      imageId,
      agentLabel: 'agent-1',
    });
  });

  it('gracefully tolerates 404 and 405 from older daemons on PUT /html so PNG delivery still succeeds (qits-6095)', async () => {
    for (const status of [404, 405] as const) {
      const handler = configure();
      const imageId = `0195a000-0000-7000-8000-000000000${status}.png`;
      const pngPath = `/var/tmp/qits-agent-images/agent-old/${imageId}`;
      const shot = makeScreenshot({
        html: '<!doctype html><html><body><div>Old daemon</div></body></html>',
        backdropColor: '#ffffff',
        colorScheme: 'light',
      });

      const sendPromise = handler.send({
        targetId: 'agent-old',
        screenshot: shot,
        note: 'Inspect spacing',
      });
      await settle();

      http
        .expectOne('https://workspaces.qits.example/workspaces/agent/agent-old/images')
        .flush({ path: pngPath }, { status: 201, statusText: 'Created' });
      await settle();

      const htmlReq = http.expectOne(
        `https://workspaces.qits.example/workspaces/agent/agent-old/images/${imageId}/html`,
      );
      expect(htmlReq.request.method).toBe('PUT');
      htmlReq.flush({ message: 'Unsupported' }, { status, statusText: 'Unsupported' });
      await settle();

      const promptReq = http.expectOne('/workspaces/api/agents/agent-old/prompt');
      expect(promptReq.request.body).toEqual({
        compactFirst: false,
        text:
          'Inspect spacing\n\n' +
          `UI element screenshot from /projects/qits/work (button, 320x180px): ${pngPath}\n` +
          'Please inspect this image.',
      });
      promptReq.flush({ agentId: 'agent-old', delivered: true });

      await expect(sendPromise).resolves.toEqual({
        summary: 'Sent screenshot to agent-old',
        agentId: 'agent-old',
        imageId,
        agentLabel: 'agent-old',
      });
      http.verify();
      TestBed.resetTestingModule();
    }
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

  it('persists target agent in localStorage across reload simulation, trims values, and clears on null or blank', () => {
    const handler = configure();

    expect(handler.persistedTargetId?.()).toBeNull();

    handler.setPersistedTargetId?.('  agent-desk  ');
    expect(localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBe('agent-desk');
    expect(handler.persistedTargetId?.()).toBe('agent-desk');

    // Simulate a page reload by resetting TestBed and creating a fresh handler.
    TestBed.resetTestingModule();
    const reloaded = configure();
    expect(reloaded.persistedTargetId?.()).toBe('agent-desk');
    expect(reloaded.preferredTargetId?.(makeTargets('agent-1', 'agent-desk'))).toBe('agent-desk');

    // Clearing with null removes the key from localStorage.
    reloaded.setPersistedTargetId?.(null);
    expect(localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBeNull();
    expect(reloaded.persistedTargetId?.()).toBeNull();

    // Blank strings normalize to null and remove any stored key.
    reloaded.setPersistedTargetId?.('agent-1');
    reloaded.setPersistedTargetId?.('   ');
    expect(localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBeNull();
    expect(reloaded.persistedTargetId?.()).toBeNull();

    // Whitespace-padded or blank pre-existing storage values are trimmed / cleaned on read.
    localStorage.setItem(ELEMENT_SHARE_TARGET_KEY, '  agent-padded  ');
    expect(reloaded.persistedTargetId?.()).toBe('agent-padded');
    localStorage.setItem(ELEMENT_SHARE_TARGET_KEY, '   ');
    expect(reloaded.persistedTargetId?.()).toBeNull();
    expect(localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBeNull();
  });

  it('never reads or writes localStorage on server platform (SSR)', () => {
    localStorage.setItem(ELEMENT_SHARE_TARGET_KEY, 'agent-existing');
    const getSpy = vi.spyOn(Storage.prototype, 'getItem');
    const setSpy = vi.spyOn(Storage.prototype, 'setItem');
    const removeSpy = vi.spyOn(Storage.prototype, 'removeItem');

    const handler = configure({ platform: 'server', routerUrl: '/agents/route-agent' });

    expect(handler.persistedTargetId?.()).toBeNull();
    handler.setPersistedTargetId?.('agent-ssr');
    handler.setPersistedTargetId?.(null);
    expect(handler.persistedTargetId?.()).toBeNull();
    expect(handler.preferredTargetId?.(makeTargets('route-agent', 'agent-existing'))).toBe(
      'route-agent',
    );
    expect(getSpy).not.toHaveBeenCalled();
    expect(setSpy).not.toHaveBeenCalled();
    expect(removeSpy).not.toHaveBeenCalled();
  });

  it('falls back to in-memory persistence when localStorage throws', () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    const fakeDoc = {
      defaultView: {
        localStorage: throwingStorage,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    } as unknown as Document;

    const handler = configure({ document: fakeDoc });

    expect(handler.persistedTargetId?.()).toBeNull();
    handler.setPersistedTargetId?.('  agent-mem  ');
    expect(handler.persistedTargetId?.()).toBe('agent-mem');
    expect(handler.preferredTargetId?.(makeTargets('agent-1', 'agent-mem'))).toBe('agent-mem');

    // Stale target still prunes the in-memory fallback.
    expect(handler.preferredTargetId?.(makeTargets('agent-1'))).toBeNull();
    expect(handler.persistedTargetId?.()).toBeNull();
  });

  it('falls back to in-memory persistence when accessing document.defaultView.localStorage throws', () => {
    const fakeView = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(fakeView, 'localStorage', {
      get() {
        throw new Error('SecurityError');
      },
    });
    const fakeDoc = { defaultView: fakeView } as unknown as Document;

    const handler = configure({ document: fakeDoc });
    handler.setPersistedTargetId?.('agent-private');
    expect(handler.persistedTargetId?.()).toBe('agent-private');
    handler.setPersistedTargetId?.(null);
    expect(handler.persistedTargetId?.()).toBeNull();
  });

  it('evaluates 4-tier priority: in-browser Voice Live > Android native Voice Live > persisted > route > null', () => {
    const handler = configure({ routerUrl: '/agents/route-agent/terminal' });
    const ctx = TestBed.inject(ActiveAgentContext);
    const targets = makeTargets('browser-live', 'native-live', 'saved-agent', 'route-agent');

    handler.setPersistedTargetId?.('saved-agent');
    window.dispatchEvent(
      new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: 'native-live' } }),
    );
    ctx.setLiveAgent('browser-live');

    // Tier 1a: in-browser Voice Live wins over everything.
    expect(handler.preferredTargetId?.(targets)).toBe('browser-live');

    // Tier 1b: clearing in-browser Voice Live falls through to Android native Voice Live without clobbering it.
    ctx.clearLiveAgent('browser-live');
    expect(handler.preferredTargetId?.(targets)).toBe('native-live');

    // Tier 2: clearing Android native Voice Live falls through to persisted target.
    window.dispatchEvent(new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: null } }));
    expect(handler.preferredTargetId?.(targets)).toBe('saved-agent');

    // Tier 3: clearing persisted target falls through to /agents/:agentId route.
    handler.setPersistedTargetId?.(null);
    expect(handler.preferredTargetId?.(targets)).toBe('route-agent');

    // Tier 4: non-agent route (or archive/workers) falls through to null.
    routerUrl = '/agents/archive';
    expect(handler.preferredTargetId?.(targets)).toBeNull();
    routerUrl = '/agents/workers';
    expect(handler.preferredTargetId?.(targets)).toBeNull();
    routerUrl = '/projects/qits';
    expect(handler.preferredTargetId?.(targets)).toBeNull();
  });

  it('falls back from stale Voice Live to persisted target, and from stale route to null', () => {
    const handler = configure({ routerUrl: '/agents/stale-route/chat' });
    const ctx = TestBed.inject(ActiveAgentContext);

    ctx.setLiveAgent('stale-voice');
    handler.setPersistedTargetId?.('active-saved');

    // Stale Voice Live falls back to active persisted target.
    expect(handler.preferredTargetId?.(makeTargets('active-saved', 'other'))).toBe('active-saved');

    // Without persisted target, stale Voice Live + stale route fall back to null.
    handler.setPersistedTargetId?.(null);
    expect(handler.preferredTargetId?.(makeTargets('other'))).toBeNull();
  });

  it('auto-clears stale persisted target both on fallback and when Voice Live wins tier 1', () => {
    const handler = configure({ routerUrl: '/agents/route-agent' });
    const ctx = TestBed.inject(ActiveAgentContext);

    // Case 1: stale persisted target cleared on fallback to route agent.
    handler.setPersistedTargetId?.('gone-agent');
    expect(localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBe('gone-agent');
    expect(handler.preferredTargetId?.(makeTargets('route-agent'))).toBe('route-agent');
    expect(handler.persistedTargetId?.()).toBeNull();
    expect(localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBeNull();

    // Case 2: stale persisted target still pruned even when Voice Live wins tier 1.
    handler.setPersistedTargetId?.('also-gone');
    ctx.setLiveAgent('voice-agent');
    expect(handler.preferredTargetId?.(makeTargets('voice-agent', 'route-agent'))).toBe(
      'voice-agent',
    );
    expect(handler.persistedTargetId?.()).toBeNull();
    expect(localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBeNull();
  });

  it('preserves persisted target when listTargets() fails with an HTTP error', async () => {
    const handler = configure();
    handler.setPersistedTargetId?.('saved-agent');

    const targetsPromise = handler.listTargets();
    TestBed.tick();
    await settle();

    http
      .expectOne('/workspaces/api/agents?state=ACTIVE')
      .flush({ message: 'Internal Server Error' }, { status: 500, statusText: 'Server Error' });
    await settle();
    TestBed.tick();

    await expect(targetsPromise).rejects.toThrow('Could not load active agents.');
    expect(handler.persistedTargetId?.()).toBe('saved-agent');
    expect(localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBe('saved-agent');
  });

  it('preserves persisted target when fallback listTargets() (without domain events) fails', async () => {
    const handler = configure({ withDomainEvents: false });
    handler.setPersistedTargetId?.('saved-agent');

    const targetsPromise = handler.listTargets();
    await settle();

    http
      .expectOne('/workspaces/api/agents?state=ACTIVE')
      .flush({ message: 'Unavailable' }, { status: 503, statusText: 'Service Unavailable' });

    await expect(targetsPromise).rejects.toThrow('Could not load active agents.');
    expect(handler.persistedTargetId?.()).toBe('saved-agent');
    expect(localStorage.getItem(ELEMENT_SHARE_TARGET_KEY)).toBe('saved-agent');
  });
});

describe('ActiveAgentContext native Android Voice Live hints', () => {
  function clearNativeWindowHint(): void {
    delete (window as Window & { [NATIVE_VOICE_AGENT_WINDOW_KEY]?: unknown })[
      NATIVE_VOICE_AGENT_WINDOW_KEY
    ];
  }

  beforeEach(() => {
    clearNativeWindowHint();
  });

  afterEach(() => {
    clearNativeWindowHint();
    TestBed.resetTestingModule();
  });

  it('reads initial window.__qitsNativeVoiceAgentId, reacts to events, ignores malformed payloads, and removes listener on destroy', () => {
    (window as Window & { [NATIVE_VOICE_AGENT_WINDOW_KEY]?: unknown })[
      NATIVE_VOICE_AGENT_WINDOW_KEY
    ] = '  native-initial  ';

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });
    const ctx = TestBed.inject(ActiveAgentContext);
    expect(ctx.liveAgentId()).toBe('native-initial');

    // Update via CustomEvent.
    window.dispatchEvent(
      new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: '  native-2  ' } }),
    );
    expect(ctx.liveAgentId()).toBe('native-2');

    // Malformed payloads are ignored and never clobber the current native agent.
    window.dispatchEvent(new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: null }));
    window.dispatchEvent(new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: 'native-3' }));
    window.dispatchEvent(new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: ['native-3'] }));
    window.dispatchEvent(new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: {} }));
    window.dispatchEvent(new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: 123 } }));
    window.dispatchEvent(
      new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: { id: 'x' } } }),
    );
    window.dispatchEvent(
      new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: undefined } }),
    );
    window.dispatchEvent(new Event(NATIVE_VOICE_AGENT_EVENT));
    expect(ctx.liveAgentId()).toBe('native-2');

    // In-browser live agent overrides native without clobbering it; clearing native preserves browser live.
    ctx.setLiveAgent('browser-1');
    expect(ctx.liveAgentId()).toBe('browser-1');
    window.dispatchEvent(new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: null } }));
    expect(ctx.liveAgentId()).toBe('browser-1');
    ctx.clearLiveAgent('browser-1');
    expect(ctx.liveAgentId()).toBeNull();

    // Set again and clear with blank string.
    window.dispatchEvent(
      new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: 'native-4' } }),
    );
    expect(ctx.liveAgentId()).toBe('native-4');
    window.dispatchEvent(new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: '   ' } }));
    expect(ctx.liveAgentId()).toBeNull();

    // Listener is removed when the injector is destroyed.
    TestBed.resetTestingModule();
    window.dispatchEvent(
      new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: 'after-destroy' } }),
    );
    expect(ctx.liveAgentId()).toBeNull();
  });

  it('ignores non-string or blank initial window.__qitsNativeVoiceAgentId and skips window wiring on SSR', () => {
    (window as Window & { [NATIVE_VOICE_AGENT_WINDOW_KEY]?: unknown })[
      NATIVE_VOICE_AGENT_WINDOW_KEY
    ] = 42;
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });
    expect(TestBed.inject(ActiveAgentContext).liveAgentId()).toBeNull();
    TestBed.resetTestingModule();

    (window as Window & { [NATIVE_VOICE_AGENT_WINDOW_KEY]?: unknown })[
      NATIVE_VOICE_AGENT_WINDOW_KEY
    ] = 'native-ssr';
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });
    const ssrCtx = TestBed.inject(ActiveAgentContext);
    expect(ssrCtx.liveAgentId()).toBeNull();
    window.dispatchEvent(
      new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: 'native-ssr-event' } }),
    );
    expect(ssrCtx.liveAgentId()).toBeNull();
  });

  it('derives in-browser liveAgentId from shared root QitsAgentVoiceService and preserves native/persisted/route priority (qits-6140)', async () => {
    interface TestAudioSocket extends AudioWebSocketLike {
      open(): void;
      serverClose(code: number, reason?: string): void;
    }
    const audioSockets: TestAudioSocket[] = [];
    let routerUrl = '/agents/route-agent/terminal';

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTestPlatformOrigins({ workspaces: 'https://workspaces.qits.example' }),
        provideElementShare(),
        {
          provide: Router,
          useValue: {
            get url() {
              return routerUrl;
            },
          },
        },
        {
          provide: WEB_SOCKET,
          useValue: (): WebSocketLike => ({
            onopen: null,
            onmessage: null,
            onclose: null,
            onerror: null,
            readyState: WEB_SOCKET_CONNECTING,
            send: () => undefined,
            close: () => undefined,
          }),
        },
        {
          provide: QITS_AUDIO_WEB_SOCKET,
          useValue: (url: string): TestAudioSocket => {
            let state = WEB_SOCKET_CONNECTING;
            const ws: TestAudioSocket = {
              url,
              binaryType: 'arraybuffer',
              onopen: null,
              onmessage: null,
              onclose: null,
              onerror: null,
              get readyState() {
                return state;
              },
              send: () => undefined,
              close() {
                state = WEB_SOCKET_CLOSED;
              },
              open() {
                state = WEB_SOCKET_OPEN;
                this.onopen?.(new Event('open'));
              },
              serverClose(code: number, reason = '') {
                state = WEB_SOCKET_CLOSED;
                this.onclose?.(new CloseEvent('close', { code, reason, wasClean: code === 1000 }));
              },
            };
            audioSockets.push(ws);
            return ws;
          },
        },
        {
          provide: QITS_AGENT_AUDIO_ENGINE_FACTORY,
          useValue: (): AgentAudioEngine => ({
            unlock: () => undefined,
            startCapture: async () => undefined,
            playPcm: () => undefined,
            clearPlayback: () => undefined,
            dispose: () => undefined,
          }),
        },
      ],
    });

    const ctx = TestBed.inject(ActiveAgentContext);
    const voice = TestBed.inject(QitsAgentVoiceService);
    const handler = TestBed.inject(QITS_ELEMENT_SHARE) as QitsElementShareHandler;
    const targets: readonly QitsElementShareTarget[] = [
      { id: 'dock-live', label: 'Dock Live' },
      { id: 'native-live', label: 'Native Live' },
      { id: 'saved-agent', label: 'Saved Agent' },
      { id: 'route-agent', label: 'Route Agent' },
    ];

    handler.setPersistedTargetId?.('saved-agent');
    window.dispatchEvent(
      new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: 'native-live' } }),
    );
    expect(ctx.liveAgentId()).toBe('native-live');
    expect(handler.preferredTargetId?.(targets)).toBe('native-live');

    // Connecting (not yet live) does NOT preempt Android native Voice Live.
    void voice.start({
      workspacesOrigin: 'https://workspaces.qits.example',
      agentId: 'dock-live',
      harness: 'AGY',
      sessionOrigin: 'dock',
    });
    await settle();
    expect(voice.state()).toBe('connecting');
    expect(ctx.liveAgentId()).toBe('native-live');

    // Once live, dock-started Voice Live wins Tier 1a without clobbering the Android native hint.
    audioSockets[0].open();
    expect(ctx.liveAgentId()).toBe('dock-live');
    expect(handler.preferredTargetId?.(targets)).toBe('dock-live');

    // Muting keeps the session live and keeps ActiveAgentContext pointing at the active agent.
    voice.toggleMute();
    expect(ctx.liveAgentId()).toBe('dock-live');

    // Server close (superseded) falls back to Android native Voice Live without losing it.
    audioSockets[0].serverClose(1000, 'superseded');
    expect(ctx.liveAgentId()).toBe('native-live');
    expect(handler.preferredTargetId?.(targets)).toBe('native-live');

    // Clearing native falls back to persisted, then route.
    window.dispatchEvent(new CustomEvent(NATIVE_VOICE_AGENT_EVENT, { detail: { agentId: null } }));
    expect(handler.preferredTargetId?.(targets)).toBe('saved-agent');
    handler.setPersistedTargetId?.(null);
    expect(handler.preferredTargetId?.(targets)).toBe('route-agent');
    routerUrl = '/projects/qits';
    expect(handler.preferredTargetId?.(targets)).toBeNull();
  });
});
