import { client as idpClient } from '../../../api/idp/client.gen';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS, type QitsDomainEvent } from '@qits/angular';
import { Subject } from 'rxjs';
import { SelectedProject } from '$core/projects/selected-project';
import { WORKSPACE_REFRESH_DEBOUNCE_MS } from '$core/workspaces/workspace-events';
import { client as observabilityClient } from '../../../api/observability/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import {
  adhocAgent,
  ME,
  provideSignedInAs,
  SOMEBODY,
  SUBJECTS_URL,
} from '../../../../testing/adhoc';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { FakeLiveStreams } from '../../../../testing/live-release';
import { WorkspaceSlotPage } from './workspace-slot.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

/**
 * `WorkspaceSlotPage` on an ad-hoc workspace (qits-4758), written out as no recording holds one;
 * the recorded slots are its screenshot spec's.
 */
describe('WorkspaceSlotPage (ad-hoc)', () => {
  let http: HttpTestingController;
  let streams: FakeLiveStreams;
  let events: Subject<QitsDomainEvent>;

  beforeEach(() => {
    events = new Subject();
    streams = new FakeLiveStreams();
    streams.exist = false;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'workspaces/:slotId', component: WorkspaceSlotPage }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(idpClient),
        provideHeyApiClient(observabilityClient),
        provideHeyApiClient(workspacesClient),
        provideTestPlatformOrigins(),
        provideSignedInAs(),
        streams.provider,
        {
          provide: SelectedProject,
          useValue: { slug: signal('qits'), project: signal({ slug: 'qits' }) },
        },
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => events } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  async function open(leader: string, runtimeStatus = 'RUNNING') {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/workspaces/1');
    await settle();
    const led = { adhoc: true, leader, host: 'contract-laptop' };
    http.expectOne('/workspaces/api/workspaces/1').flush({
      workspace: { id: 1, workspaceId: 'ws-1', runtimeStatus, ...led },
    });
    http.expectOne('/workspaces/api/workspaces/1/agents').flush({ agents: [adhocAgent(led)] });
    http
      .match((r) => r.url.endsWith('/active-process'))
      .forEach((r) => r.flush({ technicalProcessId: null }));
    await settle();
    TestBed.tick();
    await settle();
    harness.fixture.detectChanges();
    const element = harness.routeNativeElement as HTMLElement;
    return { element, text: () => element.textContent?.replace(/\s+/g, ' ') ?? '', harness };
  }

  const setUp = (element: HTMLElement) => element.querySelector('app-harness-setup');

  it('offers its leader the harness setup, and its agents’ verbs for the container’s', async () => {
    const { element, text } = await open(ME);
    expect(text()).toContain('led by you on contract-laptop');
    expect(text()).toContain('on its leader’s machine, uses no slot');
    expect(text()).toContain('qits agents adhoc');
    expect(element.querySelector('app-container-actions')).toBeNull();
    const verbs = element.querySelector('app-adhoc-actions')?.textContent;
    expect(verbs).toContain('Stop');
    expect(verbs).toContain('Remove');
    expect(setUp(element)?.textContent).toContain('in this workspace only');
    expect(element.querySelector('[data-leader-only]')).toBeNull();
  });

  it('asks what its container uses, by the workspace (nodes-146)', async () => {
    await open(ME);
    const [asked] = http.match((r) => r.url.includes('/observability/api/memory/containers?'));
    expect(asked.request.urlWithParams).toContain('?kind=workspace&id=ws-1');
  });

  it('offers no harness setup while it does not run (qits-4758)', async () => {
    const { element, text } = await open(ME, 'STOPPED');
    expect(setUp(element)).toBeNull();
    expect(text()).toContain('starts again with qits agents adhoc restore');
    expect(text()).toContain('Its harness sign-in and plugins show here while it runs');
  });

  it('offers anybody else neither, and says why', async () => {
    const { element, text, harness } = await open(SOMEBODY);
    http.expectOne(SUBJECTS_URL).flush([{ subject: SOMEBODY, username: 'alex' }]);
    await settle();
    harness.fixture.detectChanges();
    expect(text()).toContain('led by alex on contract-laptop');
    expect(text()).not.toContain(SOMEBODY);
    expect(element.querySelector('app-container-actions, app-adhoc-actions')).toBeNull();
    expect(setUp(element)).toBeNull();
    expect(element.querySelector('[data-leader-only]')?.textContent).toContain('Only the person');
  });

  it('reads again when the live stream names an agent it hosts, or is back (qits-5603)', async () => {
    streams.exist = true;
    const LIVE = '/workspaces/api/live';
    const led = { adhoc: true, leader: ME, host: 'contract-laptop' };
    const agent = adhocAgent(led);
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/workspaces/1');
    /** Answers what was read; how often the slot, its agents and its start were. */
    const answer = async () => {
      await settle();
      TestBed.tick();
      await settle();
      const slot = http.match('/workspaces/api/workspaces/1');
      slot.forEach((read) =>
        read.flush({ workspace: { id: 1, workspaceId: 'ws-1', runtimeStatus: 'RUNNING', ...led } }),
      );
      const hosted = http.match('/workspaces/api/workspaces/1/agents');
      hosted.forEach((read) => read.flush({ agents: [agent] }));
      const start = http.match('/workspaces/api/workspaces/1/active-process');
      start.forEach((read) => read.flush({ technicalProcessId: null }));
      await settle();
      TestBed.tick();
      return [slot.length, hosted.length, start.length];
    };
    expect(await answer()).toEqual([0, 0, 0]);
    streams.open(LIVE)[0].tell({ kind: 'ready' });
    expect(await answer()).toEqual([1, 1, 1]);
    streams.open(LIVE)[0].tell({ kind: 'agents', ids: ['another'] });
    expect(await answer()).toEqual([0, 0, 0]);
    streams.open(LIVE)[0].tell({ kind: 'agents', ids: [agent.agentId!] });
    expect(await answer()).toEqual([1, 1, 1]);
    streams.reconnect(LIVE);
    expect(await answer()).toEqual([1, 1, 1]);

    // An event counts only when it is about an agent the page does not know: one just placed here.
    const placed = (agentId: string) => ({
      name: 'AgentPlaced',
      payload: JSON.stringify({ agentId, workspaceId: '1' }),
    });
    events.next(placed(agent.agentId!));
    await new Promise((resolve) => setTimeout(resolve, WORKSPACE_REFRESH_DEBOUNCE_MS + 100));
    expect(await answer()).toEqual([0, 0, 0]);
    events.next(placed('new'));
    await new Promise((resolve) => setTimeout(resolve, WORKSPACE_REFRESH_DEBOUNCE_MS + 100));
    expect(await answer()).toEqual([1, 1, 1]);

    // One stream for all that follow the agents, gone with the page.
    expect(streams.open(LIVE)).toHaveLength(1);
    streams.left(() => harness.fixture.destroy());
    expect(streams.open(LIVE)).toHaveLength(0);
  });
});
