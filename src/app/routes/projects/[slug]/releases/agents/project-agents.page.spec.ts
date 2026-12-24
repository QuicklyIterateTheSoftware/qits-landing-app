import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, Subject } from 'rxjs';
import { client as projectsClient } from '../../../../../api/projects/client.gen';
import { client as releaseClient } from '../../../../../api/release/client.gen';
import { client as githostClient } from '../../../../../api/githost/client.gen';
import { provideHeyApiClient } from '../../../../../api/projects/client/client.gen';
import { client as workspacesClient } from '../../../../../api/workspaces/client.gen';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { WORKSPACE_REFRESH_DEBOUNCE_MS } from '$core/workspaces/workspace-events';
import { SelectedProject } from '$core/projects/selected-project';
import {
  githostGoldenMaster,
  goldenMaster,
  workspacesGoldenMaster,
} from '../../../../../../testing/golden-masters';
import { adhocAgent, provideSignedInAs, waiting } from '../../../../../../testing/adhoc';
import { provideTestPlatformOrigins } from '../../../../../../testing/platform-origins';
import { ProjectAgentsPage } from './project-agents.page';
import { flushProjectWork, readsProjectWork } from '../../../../../../testing/project-work';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const SLOTS = 'a project with workspace slots hosting agents';
/** The slots of the wrapper `invoices`, asked for by its name and its project's slug (qits-4912). */
const NAMED = 'an agent named by its work item';
const REPOSITORIES = 'a project with a wrapper repository, asked for by its slug';
const SLUG = 'contract-00000001';
const PROJECT_ID = 'p-1';

/**
 * `ProjectAgentsPage`: the project's ACTIVE agents (inline, with the waits and attention no
 * published state records yet), then its wrapper's slots under "Workspaces" (qits-projects' and
 * qits-workspaces' recordings), with the Targets link and the data marks (qits-2141); and its
 * `qitsResource`s read again after the domain events about them (qits-1270, qits-2143).
 */
describe('ProjectAgentsPage', () => {
  let http: HttpTestingController;
  /** The app's one stream, as the page's resources read it (`QITS_DOMAIN_EVENTS`). */
  let events: Subject<DomainEvent>;

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'projects/:slug/releases/agents', component: ProjectAgentsPage }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(githostClient),
        provideHeyApiClient(workspacesClient),
        provideTestPlatformOrigins({}, { system: 'https://system.qits.example' }),
        {
          provide: SelectedProject,
          useValue: { slug: signal(SLUG), project: signal({ id: PROJECT_ID, slug: SLUG }) },
        },
        // The app's one stream, faked; the page's resources read it as `app.config.ts` provides it.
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

  afterEach(() => {
    // The open project's release requests, which the status lines' context reads
    // (`OpenProjectWaits`, `ProjectReleaseRequests`, qits-2146); not this page's.
    http.match(`/release/api/projects/${PROJECT_ID}/release-requests`);
    // The project's work (`SelectedWork`), for the needs a row shows (qits-2494); the next test's.
    http.match(readsProjectWork(PROJECT_ID));
    http.verify();
  });

  async function answered(harness: RouterTestingHarness) {
    await settle();
    TestBed.tick();
    await settle();
    harness.fixture.detectChanges();
  }

  it('lists the agents first, with their waits and attention, then the workspaces', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/projects/${SLUG}/releases/agents`);
    await settle();
    http.expectOne(`/workspaces/api/agents?projectId=${PROJECT_ID}&state=ACTIVE`).flush({
      agents: [
        {
          agentId: 'a-1',
          entityId: `${SLUG}-10`,
          entityTitle: 'Invoice totals are off by one cent',
          state: 'ACTIVE',
          runState: 'RUNNING',
          activity: 'WAITING',
          waits: [
            {
              id: 'w-1',
              label: 'the run to end',
              subjectKind: 'CI_RUN',
              subjectRef: 'run-1234567890',
              subjectState: 'RUNNING',
            },
          ],
          attention: { code: 'WAIT_OVERDUE', reason: 'The wait is overdue', waitId: 'w-1' },
        },
      ],
    });
    const repositories = githostGoldenMaster(REPOSITORIES, 'listProjectRepositoryRecords');
    http.expectOne(`/githost/api/projects/${SLUG}/repositories`).flush(repositories);
    await answered(harness);
    const wrapper = repositories.wrapper.repositoryName as string;
    http
      .expectOne(`/workspaces/api/workspaces?repositoryId=${wrapper}&project=${SLUG}`)
      .flush(workspacesGoldenMaster(NAMED, 'listWorkspaces'));
    http.expectOne('/workspaces/api/agents').flush(workspacesGoldenMaster(SLOTS, 'listAgents'));
    await answered(harness);

    const element = harness.routeNativeElement as HTMLElement;
    const headings = [...element.querySelectorAll('h2')].map((h) => h.textContent?.trim());
    expect(headings).toEqual(['Active agents', 'Workspaces']);
    const link = (name: string) =>
      [...element.querySelectorAll('a')].find((a) => a.textContent?.trim() === name);
    expect(link(`${SLUG}-10`)?.getAttribute('href')).toBe(`/projects/${SLUG}/releases/agents/a-1`);
    expect(element.querySelector('[data-wait]')?.textContent).toContain('Step run run-1234');
    expect(element.querySelector('[data-attention]')?.textContent).toContain('The wait is overdue');
    // The System section's Targets page, in this app (qits-2351): the old cross-origin link 404ed.
    expect(link('Targets')?.getAttribute('href')).toBe('/system/targets');
    expect(link('Targets')?.getAttribute('data-qits-outcome')).toBe('open-system-targets:open');
    const slot = [...element.querySelectorAll('a')].find((a) =>
      a.getAttribute('href')?.startsWith(`/projects/${SLUG}/workspaces/`),
    );
    expect(slot?.textContent).toContain('agents');

    // The data marks (qits-2141): each list names its read, each row its record.
    const sources = [...element.querySelectorAll('[data-qits-source]')].map((e) =>
      e.getAttribute('data-qits-source'),
    );
    expect(sources).toEqual([
      'qits-workspaces-goservice#listAgents',
      'qits-workspaces-goservice#listWorkspaces',
    ]);
    expect(element.querySelector('li[data-qits-item="agentId=a-1"]')).not.toBeNull();
    expect(slot?.closest('li')?.getAttribute('data-qits-item')).toMatch(/^id=\d+$/);
    expect(slot?.querySelector('[data-qits-field="workspaceId"]')?.textContent).toContain('ws-');
  });

  it('reads the active agents again after a status event about the project, not another’s', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/projects/${SLUG}/releases/agents`);
    await settle();
    const active = `/workspaces/api/agents?projectId=${PROJECT_ID}&state=ACTIVE`;
    http.expectOne(active).flush({ agents: [] });
    http
      .expectOne(`/githost/api/projects/${SLUG}/repositories`)
      .flush(null, { status: 500, statusText: 'Server Error' });
    await answered(harness);

    const status = (projectSlug: string): DomainEvent => ({
      name: 'AgentWaitOpened',
      payload: JSON.stringify({ projectId: projectSlug, projectSlug, agentId: 'a-9' }),
    });
    events.next(status('another-project'));
    await new Promise((resolve) => setTimeout(resolve, WORKSPACE_REFRESH_DEBOUNCE_MS + 100));
    await answered(harness);
    http.expectNone(active);

    events.next(status(SLUG));
    events.next(status(SLUG));
    await new Promise((resolve) => setTimeout(resolve, WORKSPACE_REFRESH_DEBOUNCE_MS + 100));
    await answered(harness);
    http.expectOne(active).flush({ agents: [] });
  });

  it('says when the project has no active agents', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/projects/${SLUG}/releases/agents`);
    await settle();
    http
      .expectOne(`/workspaces/api/agents?projectId=${PROJECT_ID}&state=ACTIVE`)
      .flush({ agents: [] });
    http
      .expectOne(`/githost/api/projects/${SLUG}/repositories`)
      .flush(null, { status: 500, statusText: 'Server Error' });
    await answered(harness);
    const element = harness.routeNativeElement as HTMLElement;
    const none = [...element.querySelectorAll('p')].find((p) =>
      p.textContent?.includes('No active agents.'),
    );
    expect(none?.classList.contains('hidden')).toBe(false);
  });

  it('shows an agent with no wait on an item with unmet needs as waiting on them, not on you (qits-2494)', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/projects/${SLUG}/releases/agents`);
    await settle();
    const agent = {
      agentId: 'a-2',
      entityId: `${SLUG}-12`,
      entityStatus: 'REFINED',
      state: 'ACTIVE',
      runState: 'RUNNING',
      activity: 'WAITING',
      waits: [],
    };
    http
      .expectOne(`/workspaces/api/agents?projectId=${PROJECT_ID}&state=ACTIVE`)
      .flush({ agents: [agent, { ...agent, agentId: 'a-3', entityId: `${SLUG}-13` }] });
    http
      .expectOne(`/githost/api/projects/${SLUG}/repositories`)
      .flush(null, { status: 500, statusText: 'Server Error' });
    flushProjectWork(http, PROJECT_ID, {
      entities: [
        {
          id: 'e-11',
          qualifiedId: `${SLUG}-11`,
          title: 'The needed ticket',
          archetype: 'TICKET',
          status: 'IMPLEMENTING',
        },
        {
          id: 'e-12',
          qualifiedId: `${SLUG}-12`,
          title: 'The waiting ticket',
          archetype: 'TICKET',
          status: 'REFINED',
          needs: [
            {
              qualifiedId: `${SLUG}-11`,
              status: 'IMPLEMENTED',
              currentStatus: 'IMPLEMENTING',
              met: false,
            },
          ],
          unmetNeeds: 1,
        },
        {
          id: 'e-13',
          qualifiedId: `${SLUG}-13`,
          title: 'A ticket that needs nothing',
          archetype: 'TICKET',
          status: 'REFINED',
        },
      ],
    });
    await answered(harness);

    const element = harness.routeNativeElement as HTMLElement;
    const row = (id: string) => element.querySelector(`li[data-qits-item="agentId=${id}"]`);
    const needs = row('a-2')?.querySelector('[data-agent-needs]');
    expect(needs?.textContent?.replace(/\s+/g, ' ')).toContain('waits on');
    expect(needs?.textContent).toContain('(IMPLEMENTING)');
    expect(needs?.querySelector('a')?.getAttribute('href')).toBe(
      `/projects/${SLUG}/work/detail/${SLUG}-11`,
    );
    expect(row('a-2')?.textContent).not.toContain('waiting on you');
    // Nothing explains the other one's wait: it waits on you.
    expect(row('a-3')?.querySelector('[data-agent-needs]')).toBeNull();
    expect(row('a-3')?.textContent).toContain('waiting on you');
  });

  it('counts a slot’s agents by the slot: one without a known item, none of another project’s (qits-4912)', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/projects/${SLUG}/releases/agents`);
    await settle();
    // An agent dispatched while qits-projects was away: its item is not known (`entityId` null).
    const recorded = workspacesGoldenMaster(NAMED, 'listAgents').agents[0];
    const nameless = { ...recorded, agentId: 'a-5', entityId: null, entityTitle: null, waits: [] };
    http
      .expectOne(`/workspaces/api/agents?projectId=${PROJECT_ID}&state=ACTIVE`)
      .flush({ agents: [nameless] });
    const repositories = githostGoldenMaster(REPOSITORIES, 'listProjectRepositoryRecords');
    http.expectOne(`/githost/api/projects/${SLUG}/repositories`).flush(repositories);
    await answered(harness);
    http
      .expectOne((r) => r.url.startsWith('/workspaces/api/workspaces'))
      .flush(workspacesGoldenMaster(NAMED, 'listWorkspaces'));
    // The other project's wrapper has the same name, and its agent sits in a slot of its own.
    const other = { ...recorded, agentId: 'b-1', entityId: 'other-9', workspaceRowId: 77 };
    http.expectOne('/workspaces/api/agents').flush({ agents: [nameless, other] });
    await answered(harness);

    const element = harness.routeNativeElement as HTMLElement;
    const row = element.querySelector('li[data-qits-item="agentId=a-5"]');
    expect(row?.querySelector('a')?.getAttribute('href')).toBe(
      `/projects/${SLUG}/releases/agents/a-5`,
    );
    expect(row?.querySelector('a[href*="/work/detail/"]')).toBeNull();
    const slot = element.querySelector('li[data-qits-item="id=1"]');
    expect(slot?.textContent?.replace(/\s+/g, ' ')).toContain('1 agent');
    expect(slot?.textContent).not.toContain('2 agents');

    // An event about the other project's agent reads nothing again here.
    events.next({
      name: 'AgentPlaced',
      payload: JSON.stringify({
        agentId: 'b-1',
        workQualifiedId: 'other-9',
        workspaceId: '77',
        repositoryId: 'elsewhere',
        repoName: repositories.wrapper.repositoryName,
      }),
    });
    await new Promise((resolve) => setTimeout(resolve, WORKSPACE_REFRESH_DEBOUNCE_MS + 100));
    await answered(harness);
    http.expectNone('/workspaces/api/agents');
  });

  it('marks an ad-hoc agent and its workspace with their leader (qits-4758), and as admin (qits-5065)', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/projects/${SLUG}/releases/agents`);
    await settle();
    const fox = adhocAgent({ ...waiting, admin: true });
    const owl = adhocAgent({ agentId: 'agent-2', name: 'owl', admin: false });
    http
      .expectOne(`/workspaces/api/agents?projectId=${PROJECT_ID}&state=ACTIVE`)
      .flush({ agents: [fox, owl] });
    const repositories = githostGoldenMaster(REPOSITORIES, 'listProjectRepositoryRecords');
    http.expectOne(`/githost/api/projects/${SLUG}/repositories`).flush(repositories);
    await answered(harness);
    http
      .expectOne((r) => r.url.startsWith('/workspaces/api/workspaces'))
      .flush({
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
      });
    http.expectOne('/workspaces/api/agents').flush({ agents: [fox, owl] });
    await answered(harness);
    const text = (id: string) =>
      (harness.routeNativeElement as HTMLElement)
        .querySelector(`li[data-qits-item="${id}"]`)
        ?.textContent?.replace(/\s+/g, ' ');
    expect(text(`agentId=${fox.agentId}`)).toMatch(
      /fox.*waits for its terminal.*admin agent.*led by you/,
    );
    expect(text('id=1')).toMatch(/waits for its terminal.*admin agent.*led by you/);
    expect(text(`agentId=${owl.agentId}`)).not.toContain('admin');
    expect(text('id=2')).not.toContain('admin');
  });
});
