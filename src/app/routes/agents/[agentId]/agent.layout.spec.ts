import { client as idpClient } from '../../../api/idp/client.gen';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { client as releaseClient } from '../../../api/release/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import {
  workspacesGoldenMaster,
  workspacesGoldenMasters,
} from '../../../../testing/golden-masters';
import {
  adhocAgent,
  provideSignedInAs,
  SOMEBODY,
  stopped,
  SUBJECTS_URL,
} from '../../../../testing/adhoc';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { LIVE_READ_EVERY_MS } from '$core/events/live-changes';
import { FakeLiveStreams } from '../../../../testing/live-release';
import { AgentLayout } from './agent.layout';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const AGENT = 'an agent with a saved prompt draft';
const NO_AGENT = 'no agent with that id';
const SLUG = 'contract-00000001';
const agentIdOf = (state: string) =>
  workspacesGoldenMasters.operation(state, 'getAgent').params['agentId'];
const AGENT_ID = agentIdOf(AGENT);

/**
 * `AgentLayout` on qits-workspaces' recorded `getAgent` (the bug ticket's agent, slot 1) and the
 * slot "an agent whose workspace is starting" records, with no project open; the ACTIVE agents, which carry the
 * waits and attention no published state records yet, inline.
 */
describe('AgentLayout', () => {
  let http: HttpTestingController;
  let streams: FakeLiveStreams;

  beforeEach(() => {
    streams = new FakeLiveStreams();
    streams.exist = false;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          {
            path: 'agents/:agentId',
            component: AgentLayout,
            children: [
              { path: '', children: [] },
              { path: 'chat', children: [] },
            ],
          },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(idpClient),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(workspacesClient),
        provideTestPlatformOrigins(),
        provideSignedInAs(),
        streams.provider,
        {
          provide: EVENT_SOURCE,
          useValue: () => ({ onmessage: null, onerror: null, readyState: 0, close: () => {} }),
        },
        // The status line's context, the project's release requests (`ProjectReleaseRequests`,
        // qits-2146), follows the app's one stream, as `app.config.ts` provides it.
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  async function open(agentId: string, tab = '') {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/agents/${agentId}${tab}`);
    await settle();
    return harness;
  }

  async function answered(harness: RouterTestingHarness) {
    await settle();
    TestBed.tick();
    await settle();
    for (const read of http.match('/release/api/release-requests')) read.flush({ requests: [] });
    harness.fixture.detectChanges();
  }

  const listed = {
    agents: [
      {
        agentId: AGENT_ID,
        entityId: 'contract-00000001-9',
        state: 'ACTIVE',
        waits: [
          {
            id: 'w-1',
            label: 'contract-00000001-12 to be VERIFIED',
            subjectKind: 'WORK_ITEM',
            subjectQualifiedId: 'contract-00000001-12',
            subjectState: 'IMPLEMENTING',
          },
        ],
        attention: { code: 'IDLE_NO_WAIT', reason: 'Idle with no wait declared' },
      },
    ],
  };

  it('shows the agent’s item, its waits and attention, and its workspace as a field', async () => {
    const harness = await open(AGENT_ID, '/chat');
    http
      .expectOne(`/workspaces/api/agents/${AGENT_ID}`)
      .flush(workspacesGoldenMaster(AGENT, 'getAgent'));
    http.expectOne(`/workspaces/api/agents?state=ACTIVE`).flush(listed);
    await answered(harness);
    // The agent page asks nothing of the slot: only the agent's start, which no start runs.
    http
      .expectOne(`/workspaces/api/agents/${AGENT_ID}/active-process`)
      .flush(workspacesGoldenMaster('a workspace slot hosting agents', 'getAgentActiveProcess'));
    await answered(harness);
    const element = harness.routeNativeElement as HTMLElement;
    const link = (name: string) =>
      [...element.querySelectorAll('a')].find((a) => a.textContent?.trim() === name);
    expect(element.querySelector('h1')?.textContent).toContain('Agent contract-00000001-9');
    const itemRef = element.querySelector<HTMLButtonElement>('qits-work-ref button.qits-work-ref')!;
    expect(itemRef.textContent?.trim()).toBe('contract-00000001-9');
    itemRef.click();
    harness.fixture.detectChanges();
    expect(link('contract-00000001-9')?.getAttribute('href')).toBe(
      `/work/detail/contract-00000001-9`,
    );
    expect(element.textContent).toContain('Invoice totals are off by one cent');
    expect(element.querySelector('[data-wait]')?.textContent).toContain('contract-00000001-12');
    expect(element.querySelector('[data-attention]')?.textContent).toContain(
      'Idle with no wait declared',
    );
    expect(link('Prompt agent')?.getAttribute('href')).toBe(`/agents/${AGENT_ID}/chat`);
    const workspace = element.querySelector('#agent-workspace');
    expect(workspace?.textContent?.trim()).toBe('Workspace');
    const wsTrigger = element.querySelector<HTMLButtonElement>('app-workspace-ref button');
    expect(wsTrigger?.textContent?.trim()).toBe('ws-1');
    wsTrigger?.click();
    harness.fixture.detectChanges();
    await settle();
    http
      .expectOne('/workspaces/api/workspaces/1')
      .flush(workspacesGoldenMaster('a workspace slot hosting agents', 'getWorkspace'));
    await answered(harness);
    const wsLink = element.querySelector<HTMLAnchorElement>('app-workspace-ref [popover] a');
    expect(wsLink?.getAttribute('href')).toBe('/workspaces/1');
    expect(wsLink?.getAttribute('data-qits-outcome')).toBe('open-agent-workspace:open');
    wsTrigger?.click();
    harness.fixture.detectChanges();
    // The agent's own verbs, for a RUNNING agent; the container's are the workspace page's.
    expect(
      [...element.querySelectorAll('[role=group][aria-label=Agent] button')].map((b) =>
        b.textContent?.trim(),
      ),
    ).toEqual(['Interrupt', 'Stop', 'Restart']);
    expect(element.querySelector('[role=group][aria-label=Container]')).toBeNull();
    expect(
      [...element.querySelectorAll('nav[aria-label=Agent] a')].map((a) => a.getAttribute('href')),
    ).toEqual(['', '/chat', '/files', '/terminal'].map((tab) => `/agents/${AGENT_ID}${tab}`));
    const current = () =>
      [...element.querySelectorAll('nav[aria-label=Agent] a[aria-current=page]')].map((a) =>
        a.textContent?.trim(),
      );
    expect(current()).toEqual(['Chat']);
    // The Overview lists the waits itself (qits-5254): the header leaves them out there.
    await harness.navigateByUrl(`/agents/${AGENT_ID}`);
    await answered(harness);
    expect(current()).toEqual(['Overview']);
    expect(element.querySelector('[data-wait]')).toBeNull();
    expect(element.querySelector('[data-attention]')).not.toBeNull();
  });

  it('reads the agent and its waits again when the live stream names it, or is back (qits-5603)', async () => {
    streams.exist = true;
    const LIVE = '/workspaces/api/live';
    const harness = await open(AGENT_ID, '/chat');
    /** Answers what was read; how often the agent and the ACTIVE agents were. */
    const answer = async () => {
      await answered(harness);
      const agent = http.match(`/workspaces/api/agents/${AGENT_ID}`);
      agent.forEach((read) => read.flush(workspacesGoldenMaster(AGENT, 'getAgent')));
      const active = http.match(`/workspaces/api/agents?state=ACTIVE`);
      active.forEach((read) => read.flush(listed));
      await answered(harness);
      http
        .match(`/workspaces/api/agents/${AGENT_ID}/active-process`)
        .forEach((read) => read.flush({ technicalProcessId: null }));
      await answered(harness);
      return [agent.length, active.length];
    };
    expect(await answer()).toEqual([0, 0]);
    // The page and the shell's agents follow one stream.
    expect(streams.open(LIVE)).toHaveLength(1);
    streams.open(LIVE)[0].tell({ kind: 'ready' });
    expect(await answer()).toEqual([1, 1]);
    streams.open(LIVE)[0].tell({ kind: 'agents', ids: [AGENT_ID] });
    expect(await answer()).toEqual([1, 1]);
    streams.reconnect(LIVE);
    expect(await answer()).toEqual([1, 1]);
    streams.open(LIVE)[0].tell({ kind: 'agents', ids: ['another'] });
    await new Promise((resolve) => setTimeout(resolve, LIVE_READ_EVERY_MS));
    expect(await answer()).toEqual([0, 1]);
  });

  it('says the service does not know an agent', async () => {
    const id = agentIdOf(NO_AGENT);
    const harness = await open(id);
    http
      .expectOne(`/workspaces/api/agents/${id}`)
      .flush(workspacesGoldenMaster(NO_AGENT, 'getAgent'), {
        status: 404,
        statusText: 'Not Found',
      });
    http.expectOne(`/workspaces/api/agents?state=ACTIVE`).flush({ agents: [] });
    await answered(harness);
    const element = harness.routeNativeElement as HTMLElement;
    const missing = [...element.querySelectorAll('p')].find((p) =>
      p.textContent?.includes(`No agent ${id}`),
    );
    expect(missing?.classList.contains('hidden')).toBe(false);
    expect(element.querySelector('nav[aria-label=Agent]')).toBeNull();
  });

  /** Opens an ad-hoc agent (qits-4758), written out as `getAgent` records none. */
  async function openAdhoc(extra: object) {
    const agent = adhocAgent(extra);
    const harness = await open(agent.agentId);
    http.expectOne(`/workspaces/api/agents/${agent.agentId}`).flush(agent);
    http.expectOne(`/workspaces/api/agents?state=ACTIVE`).flush({ agents: [agent] });
    await answered(harness);
    http
      .expectOne(`/workspaces/api/agents/${agent.agentId}/active-process`)
      .flush({ technicalProcessId: null });
    await answered(harness);
    const element = harness.routeNativeElement as HTMLElement;
    return { harness, element, text: () => element.textContent?.replace(/\s+/g, ' ') ?? '' };
  }

  it('gives an ad-hoc agent’s leader the tabs, Remove, and the command that starts it', async () => {
    const { element, text } = await openAdhoc(stopped);
    expect(element.querySelector('h1')?.textContent).toContain('Agent fox');
    expect(text()).toContain('led by you on contract-laptop');
    expect(text()).toContain('when you run qits agents adhoc restore fox');
    expect(element.querySelector('[data-adhoc-restore]')?.textContent).toContain(
      'qits agents adhoc restore fox',
    );
    expect(element.querySelector('app-adhoc-actions')?.textContent).toContain('Remove');
    expect(element.querySelector('app-agent-run-actions, app-agent-discard')).toBeNull();
    expect(element.querySelectorAll('nav[aria-label=Agent] a')).toHaveLength(4);
    expect(element.querySelector('[data-leader-only]')).toBeNull();
  });

  it('is titled by the agent’s session, with its own name below (qits-5785)', async () => {
    const { element } = await openAdhoc({ sessionName: '1/2 qits-12 Fix the login' });
    expect(element.querySelector('h1')?.textContent).toContain('Agent 1/2 qits-12 Fix the login');
    expect(element.querySelector('[data-own-name]')?.textContent?.trim()).toBe('fox');
  });

  it('says an ad-hoc agent’s display name and its identifier (qits-5788)', async () => {
    const names = { name: 'adhoc-red-fox', displayName: 'Ad hoc 1' };
    const { element } = await openAdhoc({ ...names, sessionName: '1/2 qits-12 Fix the login' });
    const own = () => element.querySelector('[data-own-name]')?.textContent?.trim();
    expect(own()).toBe('Ad hoc 1 · adhoc-red-fox');
  });

  it('says the identifier alone where the title has the display name (qits-5788)', async () => {
    const names = { name: 'adhoc-red-fox', displayName: 'Ad hoc 1' };
    const { element } = await openAdhoc({ ...names, sessionName: '1/3 Ad hoc 1' });
    expect(element.querySelector('h1')?.textContent).toContain('Agent 1/3 Ad hoc 1');
    expect(element.querySelector('[data-own-name]')?.textContent?.trim()).toBe('adhoc-red-fox');
  });

  it('gives anybody else the Overview alone, neither tabs nor verbs, and says why', async () => {
    const { harness, element, text } = await openAdhoc({ leader: SOMEBODY });
    http
      .expectOne(SUBJECTS_URL)
      .flush({ error: 'access_denied' }, { status: 403, statusText: 'Forbidden' });
    await answered(harness);
    expect(text()).toContain('led by another person on contract-laptop');
    expect(text()).not.toContain(SOMEBODY);
    expect(element.querySelector('[data-leader-only]')?.textContent).toContain('Only the person');
    expect(element.querySelector('nav[aria-label=Agent]')).toBeNull();
    expect(element.querySelector('router-outlet')).not.toBeNull();
    expect(element.querySelector('app-agent-run-actions, app-agent-discard')).toBeNull();
    expect(element.querySelector('app-adhoc-actions, [data-adhoc-restore]')).toBeNull();
  });

  it('marks an admin agent (qits-5065)', async () => {
    const { text } = await openAdhoc({ admin: true });
    expect(text()).toContain('admin agent');
  });

  it('gives any other agent no admin mark', async () => {
    const { text } = await openAdhoc({ admin: false });
    expect(text()).not.toContain('admin');
  });

  /** Opens the recorded agent with `extra`: no recording holds an `agentConfigurationError` yet. */
  async function openRecorded(extra: object) {
    const harness = await open(AGENT_ID);
    http
      .expectOne(`/workspaces/api/agents/${AGENT_ID}`)
      .flush({ ...(workspacesGoldenMaster(AGENT, 'getAgent') as object), ...extra });
    http.expectOne(`/workspaces/api/agents?state=ACTIVE`).flush(listed);
    await answered(harness);
    http
      .expectOne(`/workspaces/api/agents/${AGENT_ID}/active-process`)
      .flush(workspacesGoldenMaster('a workspace slot hosting agents', 'getAgentActiveProcess'));
    await answered(harness);
    return harness.routeNativeElement as HTMLElement;
  }

  const warning = 'ui-agent-configuration-warning[role=status]';

  it('warns once that the agent runs without its configuration, why and what to do (qits-5154)', async () => {
    const element = await openRecorded({ agentConfigurationError: 'qits-projects did not answer' });
    const warnings = element.querySelectorAll(warning);
    expect(warnings).toHaveLength(1);
    const text = warnings[0].textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('run without their configured prompts and MCP servers');
    expect(text).toContain('Reason: qits-projects did not answer');
    expect(text).toContain('stop the workspace and start it again');
    expect(
      warnings[0].querySelector('[data-qits-field=agentConfigurationError]')?.textContent,
    ).toBe('qits-projects did not answer');
    expect(warnings[0].closest('section')?.getAttribute('aria-labelledby')).toBe('agent-workspace');
  });

  it('links the item of another project in that project (qits-5428)', async () => {
    const element = await openRecorded({ entityId: 'nodes-32' });
    const trigger = [
      ...element.querySelectorAll<HTMLButtonElement>('qits-work-ref button.qits-work-ref'),
    ].find((b) => b.textContent?.trim() === 'nodes-32')!;
    trigger.click();
    TestBed.tick();
    const link = [...element.querySelectorAll('a.qits-work-ref-link')].find(
      (a) => a.textContent?.trim() === 'nodes-32',
    );
    expect(link?.getAttribute('href')).toBe('/work/detail/nodes-32');
  });

  it('gives an agent with its configuration no such warning', async () => {
    const element = await openRecorded({});
    expect(element.querySelector(warning)).toBeNull();
  });

  it('hides empty Workspace, skips AGENT_START, and hides Files/Terminal tabs for a REMOVED agent (qits-6022)', async () => {
    const harness = await open(AGENT_ID);
    http.expectOne(`/workspaces/api/agents/${AGENT_ID}`).flush({
      ...(workspacesGoldenMaster(AGENT, 'getAgent') as object),
      state: 'REMOVED',
      runState: 'STOPPED',
      workspaceRowId: null,
    });
    http.expectOne(`/workspaces/api/agents?state=ACTIVE`).flush({ agents: [] });
    await answered(harness);
    http.expectNone(`/workspaces/api/agents/${AGENT_ID}/active-process`);
    const element = harness.routeNativeElement as HTMLElement;
    expect(element.querySelector('#agent-workspace')).toBeNull();
    const tabs = [...element.querySelectorAll('nav[aria-label=Agent] a')].map((a) =>
      a.textContent?.trim(),
    );
    expect(tabs).toEqual(['Overview', 'Chat']);
    expect(element.querySelector('app-agent-harness-pin')).toBeNull();
  });

  it('hides Files and Terminal tabs for an OBSOLETE agent (qits-6022)', async () => {
    const harness = await open(AGENT_ID);
    http.expectOne(`/workspaces/api/agents/${AGENT_ID}`).flush({
      ...(workspacesGoldenMaster(AGENT, 'getAgent') as object),
      state: 'OBSOLETE',
      runState: 'STOPPED',
      workspaceRowId: 1,
    });
    http.expectOne(`/workspaces/api/agents?state=ACTIVE`).flush({ agents: [] });
    await answered(harness);
    http
      .expectOne(`/workspaces/api/agents/${AGENT_ID}/active-process`)
      .flush(workspacesGoldenMaster('a workspace slot hosting agents', 'getAgentActiveProcess'));
    await answered(harness);
    const element = harness.routeNativeElement as HTMLElement;
    const tabs = [...element.querySelectorAll('nav[aria-label=Agent] a')].map((a) =>
      a.textContent?.trim(),
    );
    expect(tabs).toEqual(['Overview', 'Chat']);
    expect(element.querySelector('app-agent-harness-pin')).toBeNull();
  });

  it('pins and unpins an active agent’s harness and reflects harnessPinned in the header (qits-6209)', async () => {
    const harness = await open(AGENT_ID);
    const unpinned = workspacesGoldenMaster(AGENT, 'getAgent');
    const pinned = { ...(unpinned as object), harnessPinned: true };
    http.expectOne(`/workspaces/api/agents/${AGENT_ID}`).flush(unpinned);
    http.expectOne(`/workspaces/api/agents?state=ACTIVE`).flush(listed);
    await answered(harness);
    http
      .expectOne(`/workspaces/api/agents/${AGENT_ID}/active-process`)
      .flush(workspacesGoldenMaster('a workspace slot hosting agents', 'getAgentActiveProcess'));
    await answered(harness);

    const element = harness.routeNativeElement as HTMLElement;
    expect(element.querySelector('[data-qits-derived=harnessPinned]')).toBeNull();
    const pinButton = () =>
      element.querySelector<HTMLButtonElement>('app-agent-harness-pin button');
    expect(pinButton()?.textContent?.trim()).toBe('Pin harness');

    pinButton()?.click();
    await answered(harness);
    const pinRequest = http.expectOne(`/workspaces/api/agents/${AGENT_ID}/harness-pin`);
    expect(pinRequest.request.method).toBe('PUT');
    expect(pinRequest.request.body).toEqual({ pinned: true });
    pinRequest.flush(pinned);
    await answered(harness);
    http.expectOne(`/workspaces/api/agents/${AGENT_ID}`).flush(pinned);
    await answered(harness);
    http
      .expectOne(`/workspaces/api/agents/${AGENT_ID}/active-process`)
      .flush(workspacesGoldenMaster('a workspace slot hosting agents', 'getAgentActiveProcess'));
    await answered(harness);

    expect(element.querySelector('[data-qits-derived=harnessPinned]')?.textContent?.trim()).toBe(
      'harness pinned',
    );
    expect(pinButton()?.textContent?.trim()).toBe('Unpin harness');

    pinButton()?.click();
    await answered(harness);
    const unpinRequest = http.expectOne(`/workspaces/api/agents/${AGENT_ID}/harness-pin`);
    expect(unpinRequest.request.method).toBe('PUT');
    expect(unpinRequest.request.body).toEqual({ pinned: false });
    unpinRequest.flush(unpinned);
    await answered(harness);
    http.expectOne(`/workspaces/api/agents/${AGENT_ID}`).flush(unpinned);
    await answered(harness);
    http
      .expectOne(`/workspaces/api/agents/${AGENT_ID}/active-process`)
      .flush(workspacesGoldenMaster('a workspace slot hosting agents', 'getAgentActiveProcess'));
    await answered(harness);

    expect(element.querySelector('[data-qits-derived=harnessPinned]')).toBeNull();
    expect(pinButton()?.textContent?.trim()).toBe('Pin harness');
  });

  it('offers Pin harness to an ad-hoc agent’s leader and hides it from non-leaders (qits-6209)', async () => {
    const leader = await openAdhoc({ harnessPinned: false });
    expect(
      leader.element
        .querySelector<HTMLButtonElement>('app-agent-harness-pin button')
        ?.textContent?.trim(),
    ).toBe('Pin harness');
  });

  it('hides Pin harness for non-leaders of an ad-hoc agent while showing the pinned badge (qits-6209)', async () => {
    const { harness, element } = await openAdhoc({ leader: SOMEBODY, harnessPinned: true });
    http
      .expectOne(SUBJECTS_URL)
      .flush({ error: 'access_denied' }, { status: 403, statusText: 'Forbidden' });
    await answered(harness);
    expect(element.querySelector('app-agent-harness-pin')).toBeNull();
    expect(element.querySelector('[data-qits-derived=harnessPinned]')?.textContent?.trim()).toBe(
      'harness pinned',
    );
  });
});
