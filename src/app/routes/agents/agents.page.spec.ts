import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as projectsClient } from '../../api/projects/client.gen';
import { provideHeyApiClient } from '../../api/projects/client/client.gen';
import { client as releaseClient } from '../../api/release/client.gen';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { WORKSPACE_REFRESH_DEBOUNCE_MS } from '$core/workspaces/workspace-events';
import { goldenMaster, workspacesGoldenMaster } from '../../../testing/golden-masters';
import { adhocAgent, provideSignedInAs, waiting } from '../../../testing/adhoc';
import { provideTestPlatformOrigins } from '../../../testing/platform-origins';
import { AgentsPage } from './agents.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const AGENTS = '/workspaces/api/agents?state=ACTIVE';
const SLOTS = '/workspaces/api/workspaces';
const TWO_PROJECTS = 'agents of two projects waiting';
const SLOTS_OF_TWO = 'workspaces of two projects';
const NEEDS = 'a ticket that needs another';

/**
 * `AgentsPage` with no project open: the ACTIVE agents of all projects, then the slots of all
 * projects under "Workspaces" (qits-workspaces' recordings), with the Targets link and the data
 * marks (qits-2141); and both read again after the domain events of any project (qits-5418).
 */
describe('AgentsPage', () => {
  let http: HttpTestingController;
  /** The app's one stream, as the page's resources read it (`QITS_DOMAIN_EVENTS`). */
  let events: Subject<DomainEvent>;

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'agents', component: AgentsPage }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(workspacesClient),
        provideTestPlatformOrigins({}, { system: 'https://system.qits.example' }),
        {
          provide: DomainEvents,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name ?? ''))),
          },
        },
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
        provideSignedInAs(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function answered(harness: RouterTestingHarness) {
    await settle();
    TestBed.tick();
    await settle();
    for (const read of http.match('/release/api/release-requests')) read.flush({ requests: [] });
    harness.fixture.detectChanges();
  }

  /** The page with `agents` and `slots` as the two reads' answers. */
  async function render(agents: object, slots: object = { entries: [] }) {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/agents');
    await settle();
    http.expectOne(AGENTS).flush(agents);
    http.expectOne(SLOTS).flush(slots);
    await answered(harness);
    const element = harness.routeNativeElement as HTMLElement;
    return {
      harness,
      element,
      row: (item: string) => element.querySelector(`li[data-qits-item="${item}"]`),
      link: (name: string) =>
        [...element.querySelectorAll('a')].find((a) => a.textContent?.trim() === name),
    };
  }

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('lists the agents and the workspaces of all projects, each wait linked into its own', async () => {
    const { agents } = workspacesGoldenMaster(TWO_PROJECTS, 'listAgents');
    const slots = workspacesGoldenMaster(SLOTS_OF_TWO, 'listWorkspaces');
    const { harness, element, row, link } = await render({ agents }, slots);

    const headings = [...element.querySelectorAll('h2')].map((h) => h.textContent?.trim());
    expect(headings).toEqual(['Active agents', 'Workspaces']);
    // The two agents are of two projects, and each waits on a request of the other's.
    expect(
      new Set(agents.map((a: { entityId: string }) => a.entityId.replace(/-\d+$/, ''))).size,
    ).toBe(2);
    for (const agent of agents) {
      expect(link(agent.entityId)?.getAttribute('href')).toBe(`/agents/${agent.agentId}`);
      const [wait] = agent.waits;
      const waitLine = row(`agentId=${agent.agentId}`)?.querySelector('[data-wait]');
      const trigger = waitLine?.querySelector<HTMLButtonElement>('qits-rr-ref button.qits-rr-ref');
      expect(trigger).not.toBeNull();
      trigger!.click();
      harness.fixture.detectChanges();
      const waits = waitLine?.querySelector<HTMLAnchorElement>('qits-rr-ref a.qits-rr-ref-link');
      expect(waits?.getAttribute('href')).toBe(`/releases/requests/${wait.subjectQualifiedId}`);
    }
    await settle();
    for (const agent of agents) {
      const [wait] = agent.waits;
      for (const read of http.match(`/release/api/release-requests/${wait.subjectQualifiedId}`)) {
        read.flush({ request: { qualifiedId: wait.subjectQualifiedId } });
      }
    }
    for (const { workspace } of slots.entries) {
      const slot = row(`id=${workspace.id}`);
      const trigger = slot?.querySelector<HTMLButtonElement>('app-workspace-ref button');
      expect(trigger?.textContent?.trim()).toBe(workspace.workspaceId);
      expect(text(slot)).toContain(workspace.projectSlug);
      // Clicking opens the workspace InfoCard popover with a link to the slot (zero extra HTTP calls).
      trigger?.click();
      harness.fixture.detectChanges();
      const popoverLink = slot?.querySelector<HTMLAnchorElement>('[popover] a');
      expect(popoverLink?.getAttribute('href')).toBe(`/workspaces/${workspace.id}`);
      expect(popoverLink?.getAttribute('data-qits-outcome')).toBe('open-agents-slot:slot');
      trigger?.click();
      harness.fixture.detectChanges();
    }

    // The System section's Targets page, in this app (qits-2351): the old cross-origin link 404ed.
    expect(link('Targets')?.getAttribute('href')).toBe('/system/targets');
    expect(link('Targets')?.getAttribute('data-qits-outcome')).toBe('open-system-targets:open');

    // The data marks (qits-2141): each list names its read.
    const sources = [...element.querySelectorAll('[data-qits-source]')].map((e) =>
      e.getAttribute('data-qits-source'),
    );
    expect(sources).toEqual([
      'qits-workspaces-goservice#listAgents',
      'qits-workspaces-goservice#listWorkspaces',
    ]);
  });

  it('links no request whose project the wait does not say yet', async () => {
    const [agent] = workspacesGoldenMaster(TWO_PROJECTS, 'listAgents').agents;
    const waits = [{ ...agent.waits[0], subjectProjectSlug: null }];
    const { row } = await render({ agents: [{ ...agent, waits }] });
    const line = row(`agentId=${agent.agentId}`)?.querySelector('[data-wait]');
    expect(text(line)).toContain(waits[0].subjectQualifiedId);
    expect(line?.querySelector('a')).toBeNull();
    // Nor does the overdue wait's action lead anywhere wrong.
    expect(row(`agentId=${agent.agentId}`)?.querySelector('a[href*="/releases/"]')).toBeNull();
  });

  it('shows an agent of another project come, change and go by its events (qits-5418)', async () => {
    const { harness, row } = await render({ agents: [] });
    const agent = {
      agentId: 'a-9',
      entityId: 'another-project-3',
      state: 'ACTIVE',
      runState: 'RUNNING',
      activity: 'BUSY',
      waits: [],
    };
    const after = async (name: string, agents: readonly object[]) => {
      const payload = { projectSlug: 'another-project', agentId: 'a-9' };
      events.next({ name, payload: JSON.stringify(payload) });
      events.next({ name, payload: JSON.stringify(payload) });
      await new Promise((resolve) => setTimeout(resolve, WORKSPACE_REFRESH_DEBOUNCE_MS + 100));
      await answered(harness);
      http.expectOne(AGENTS).flush({ agents });
      // An event that also moves the slots reads those again too.
      for (const read of http.match(SLOTS)) read.flush({ entries: [] });
      await answered(harness);
      return text(row('agentId=a-9'));
    };
    expect(await after('AgentStarted', [agent])).toContain('working');
    const [wait] = workspacesGoldenMaster(TWO_PROJECTS, 'listAgents').agents[0].waits;
    expect(await after('AgentWaitOpened', [{ ...agent, waits: [wait] }])).toContain(
      wait.subjectQualifiedId,
    );
    expect(await after('AgentRemoved', [])).toBe('');
  });

  it('says when there are no active agents', async () => {
    const { element } = await render({ agents: [] });
    const none = [...element.querySelectorAll('p')].find((p) =>
      p.textContent?.includes('No active agents.'),
    );
    expect(none?.classList.contains('hidden')).toBe(false);
  });

  it('shows an agent with no wait on an item with unmet needs as waiting on them, not on you (qits-2494)', async () => {
    const item = goldenMaster(NEEDS, 'getWork');
    const agent = {
      agentId: 'a-2',
      entityId: item.qualifiedId,
      entityStatus: 'REFINED',
      state: 'ACTIVE',
      runState: 'RUNNING',
      activity: 'WAITING',
      waits: [],
    };
    const { harness, row } = await render({
      agents: [
        agent,
        { ...agent, agentId: 'a-3', entityId: 'other-13' },
        // Working, so its needs are nobody's question: they are not read.
        { ...agent, agentId: 'a-4', entityId: 'other-14', activity: 'BUSY' },
      ],
    });
    http.expectOne(`/projects/api/work/${item.qualifiedId}`).flush(item);
    http
      .expectOne('/projects/api/work/other-13')
      .flush({ ...item, qualifiedId: 'other-13', needs: [] });
    await answered(harness);

    const needs = row('agentId=a-2')?.querySelector('[data-agent-needs]');
    expect(text(needs)).toContain('waits on');
    const needed = item.needs.find((need: { met: boolean }) => !need.met).qualifiedId as string;
    expect(needs?.querySelector('a')?.getAttribute('href')).toBe(`/work/detail/${needed}`);
    expect(text(row('agentId=a-2'))).not.toContain('waiting on you');
    // Nothing explains the other one's wait: it waits on you.
    expect(row('agentId=a-3')?.querySelector('[data-agent-needs]')).toBeNull();
    expect(text(row('agentId=a-3'))).toContain('waiting on you');

    // The needed item moved: only the item that needs it is read again.
    events.next({
      name: 'EntityTransitioned',
      payload: JSON.stringify({ entities: [{ qualifiedId: needed }] }),
    });
    await new Promise((resolve) => setTimeout(resolve, WORKSPACE_REFRESH_DEBOUNCE_MS + 100));
    await answered(harness);
    http.expectOne(`/projects/api/work/${item.qualifiedId}`).flush({
      ...item,
      needs: item.needs.map((need: object) => ({ ...need, met: true, state: 'MET' })),
    });
    await answered(harness);
    expect(text(row('agentId=a-2'))).toContain('waiting on you');
  });

  it('counts a slot’s agents by the slot, one without a known item too (qits-4912)', async () => {
    const recorded = workspacesGoldenMaster(TWO_PROJECTS, 'listAgents').agents[0];
    const base = { ...recorded, waits: [], attention: null, activity: 'BUSY' };
    // An agent dispatched while qits-projects was away: its item is not known (`entityId` null).
    const nameless = { ...base, agentId: 'a-5', entityId: null, entityTitle: null };
    const { row } = await render(
      {
        agents: [
          { ...nameless, workspaceRowId: 1 },
          { ...base, agentId: 'b-1', workspaceRowId: 2 },
          { ...base, agentId: 'b-2', workspaceRowId: 2 },
        ],
      },
      workspacesGoldenMaster(SLOTS_OF_TWO, 'listWorkspaces'),
    );
    const agent = row('agentId=a-5');
    expect(agent?.querySelector('a')?.getAttribute('href')).toBe('/agents/a-5');
    expect(agent?.querySelector('a[href*="/work/detail/"]')).toBeNull();
    // Its item does not name its project, so the row does.
    expect(text(agent)).toContain(recorded.repositoryProjectSlug);
    expect(text(row('id=1'))).toContain('1 active agent');
    expect(text(row('id=2'))).toContain('2 active agents');
  });

  it('marks an ad-hoc agent and its workspace with their leader (qits-4758), and as admin (qits-5065)', async () => {
    const fox = adhocAgent({ ...waiting, admin: true });
    const owl = adhocAgent({ agentId: 'agent-2', name: 'owl', admin: false });
    const { row } = await render(
      { agents: [fox, owl] },
      {
        entries: [
          {
            workspace: {
              id: 1,
              workspaceId: 'ws-1',
              runtimeStatus: 'QUEUED',
              admin: true,
              adhoc: true,
              leader: fox.leader,
            },
          },
          { workspace: { id: 2, workspaceId: 'ws-2', runtimeStatus: 'RUNNING', admin: false } },
        ],
      },
    );
    expect(text(row(`agentId=${fox.agentId}`))).toMatch(
      /fox.*waits for its terminal.*admin agent.*led by you/,
    );
    expect(text(row('id=1'))).toMatch(/waits for its terminal.*admin agent.*led by you/);
    expect(text(row(`agentId=${owl.agentId}`))).not.toContain('admin');
    expect(text(row('id=2'))).not.toContain('admin');
  });
});
