import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import { ProjectReleaseRequests } from '$core/projects/project-release-requests';
import type { AgentDetail } from '$core/workspaces/agents.consumes';
import { OPEN_AGENT } from '$core/workspaces/open-agent';
import { client as observabilityClient } from '../../../api/observability/client.gen';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { provideHeyApiClient } from '../../../api/workspaces/client/client.gen';
import { AgentOverviewPage } from './agent-overview.page';

const SLUG = 'contract-00000001';
const AGENT_ID = '00000000-0000-4000-8000-0000000000a1';
const WORK_URL = `/projects/api/work?assigneeId=${AGENT_ID}`;
const requestsUrl = (agent: string, limit = 21) =>
  `/release/api/release-requests?state=all&agent=${agent}&limit=${limit}`;
const WAITS_URL = `/workspaces/api/agents?state=ACTIVE`;
const FAILED = { status: 500, statusText: 'Server Error' };

const settle = () => new Promise((resolve) => setTimeout(resolve));

/** The Overview tab's own rules, on answers written out here (the browser spec shows recorded ones). */
describe('AgentOverviewPage', () => {
  let http: HttpTestingController;
  let stream: { onmessage: ((message: { data: string }) => void) | null };

  function create(agent: object = { agentId: AGENT_ID, name: null, kind: null, state: 'ACTIVE' }) {
    stream = { onmessage: null };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(observabilityClient),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(workspacesClient),
        {
          provide: EVENT_SOURCE,
          useValue: () => Object.assign(stream, { onerror: null, readyState: 1, close: () => {} }),
        },
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
        { provide: ProjectReleaseRequests, useValue: { requests: () => [] } },
        {
          provide: OPEN_AGENT,
          useValue: {
            agentId: signal(AGENT_ID),
            agent: signal(agent as AgentDetail),
            reload: () => {},
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.createComponent(AgentOverviewPage);
  }

  async function run(fixture: ReturnType<typeof create>) {
    for (let round = 0; round < 3; round++) {
      fixture.detectChanges();
      await settle();
    }
  }

  const section = (fixture: ReturnType<typeof create>, id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      `section[aria-labelledby=${id}]`,
    )!;
  const rows = (element: HTMLElement) =>
    [...element.querySelectorAll('li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
  const empty = (element: HTMLElement) => element.querySelector('p[uiEmptyText]')!;
  const failure = (element: HTMLElement) => element.querySelector('ui-load-failure')!;

  it('shows what the container it shares with other agents uses (nodes-146)', async () => {
    const fixture = create({
      agentId: AGENT_ID,
      name: null,
      kind: null,
      state: 'ACTIVE',
      workspaceRowId: 7,
    });
    await run(fixture);
    http.expectOne(WAITS_URL).flush({
      agents: [
        { agentId: AGENT_ID, workspaceRowId: 7 },
        { agentId: 'beside it', workspaceRowId: 7 },
        { agentId: 'elsewhere', workspaceRowId: 8 },
      ],
    });
    const [asked] = http.match((r) => r.url.includes('/observability/api/memory/containers?'));
    expect(asked.request.urlWithParams).toContain('?kind=workspace&id=ws-7');
    asked.flush({ owners: [{ kind: 'workspace', id: 'ws-7', use: { running: 1 } }] });
    await run(fixture);
    expect(fixture.nativeElement.querySelector('[data-shared]').textContent).toContain(
      '2 agents share this container',
    );
  });

  it('asks nothing of the workspace of an agent that has ended (nodes-146)', async () => {
    const fixture = create({
      agentId: AGENT_ID,
      name: null,
      kind: null,
      state: 'DISCARDED',
      workspaceRowId: 7,
    });
    await run(fixture);
    http.expectNone((r) => r.url.includes('/observability/api/memory/containers?'));
  });

  it('lists the work of every project, the release requests and the waits, each linked', async () => {
    const fixture = create();
    await run(fixture);
    http.expectOne(WORK_URL).flush({
      entities: [
        {
          qualifiedId: `${SLUG}-2`,
          projectSlug: SLUG,
          title: 'Old',
          status: 'DONE',
          blocked: false,
        },
        {
          qualifiedId: 'nodes-5',
          projectSlug: 'nodes',
          title: 'Current',
          status: 'IMPLEMENTING',
          blocked: true,
        },
      ],
    });
    http.expectOne(requestsUrl(AGENT_ID)).flush({
      requests: [
        {
          qualifiedId: 'qapp-rr-4',
          projectSlug: 'nodes',
          repoName: 'qits-app',
          state: 'REJECTED',
          detail: 'tests',
        },
        {
          qualifiedId: 'qapp-rr-1',
          projectSlug: SLUG,
          repoName: 'qits-app',
          state: 'FINALIZED',
          version: '2026.1.1',
        },
      ],
    });
    http.expectOne(WAITS_URL).flush({
      agents: [
        { agentId: 'another', waits: [{ id: 'w-0', label: 'not this agent’s' }] },
        {
          agentId: AGENT_ID,
          waits: [
            {
              id: 'w-1',
              label: 'qapp-rr-4 to release',
              createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
              expiresAt: new Date(Date.now() + 2 * 3_600_000).toISOString(),
              brokenReason: 'the request was withdrawn',
              work: 'qits-5',
              subjectKind: 'RELEASE_REQUEST',
              subjectQualifiedId: 'qapp-rr-4',
              subjectState: 'REJECTED',
            },
          ],
        },
      ],
    });
    await run(fixture);

    const work = section(fixture, 'agent-work');
    expect(rows(work)).toHaveLength(2);
    expect(rows(work)[0]).toMatch(/nodes-5 Current.*implementing \(blocked\)/);
    // Each in its own project, not in the open one (qits-5428).
    expect([...work.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/work/detail/nodes-5',
      `/work/detail/${SLUG}-2`,
    ]);
    const requests = section(fixture, 'agent-requests');
    expect(rows(requests)[0]).toMatch(/qapp-rr-4\s*qits-app\s*tests/);
    expect(rows(requests)[1]).toContain('2026.1.1');
    expect([...requests.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/releases/requests/qapp-rr-4',
      `/releases/requests/qapp-rr-1`,
    ]);
    const waits = section(fixture, 'agent-waits');
    expect(rows(waits)).toHaveLength(1);
    expect(rows(waits)[0]).toMatch(
      /waits on\s*qapp-rr-4.*since .*, ends in 2h 0m.*for qits-5.*the request was withdrawn/,
    );
    for (const list of [work, requests, waits]) {
      expect(empty(list).classList.contains('hidden')).toBe(true);
      expect(failure(list).classList.contains('hidden')).toBe(true);
    }
    http.verify();
  });

  it('links what the agent waits on in its own project, with none open (qits-5428, qits-5418)', async () => {
    const fixture = create();
    await run(fixture);
    http.expectOne(WAITS_URL).flush({
      agents: [
        {
          agentId: AGENT_ID,
          waits: [
            { id: 'w-1', subjectKind: 'WORK_ITEM', subjectQualifiedId: 'nodes-32' },
            { id: 'w-2', subjectKind: 'COMMENTS', subjectQualifiedId: 'nodes-32' },
            {
              id: 'w-3',
              subjectKind: 'RELEASE_REQUEST',
              subjectQualifiedId: 'napp-rr-1',
              subjectProjectSlug: 'nodes',
            },
            // Its project is not known before its first lookup, and its id does not say it.
            {
              id: 'w-4',
              subjectKind: 'RELEASE_REQUEST',
              subjectQualifiedId: 'napp-rr-2',
              subjectProjectSlug: null,
            },
          ],
        },
      ],
    });
    await run(fixture);
    const waitsSection = section(fixture, 'agent-waits');
    for (const trigger of waitsSection.querySelectorAll<HTMLButtonElement>(
      'qits-work-ref button.qits-work-ref',
    )) {
      trigger.click();
    }
    const rrTriggers = [
      ...waitsSection.querySelectorAll<HTMLButtonElement>('qits-rr-ref button.qits-rr-ref'),
    ];
    expect(rrTriggers.map((button) => button.textContent?.trim())).toEqual(['napp-rr-1']);
    rrTriggers[0].click();
    fixture.detectChanges();
    const links = [...waitsSection.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/work/detail/nodes-32',
      '/work/detail/nodes-32',
      '/releases/requests/napp-rr-1',
    ]);
  });

  it('says that a list is empty, once it was read', async () => {
    const fixture = create();
    await run(fixture);
    const lists = ['agent-work', 'agent-requests', 'agent-waits'].map((id) => section(fixture, id));
    for (const list of lists) expect(empty(list).classList.contains('invisible')).toBe(true);
    http.expectOne(WORK_URL).flush({ entities: [] });
    http.expectOne(requestsUrl(AGENT_ID)).flush({ requests: [] });
    http.expectOne(WAITS_URL).flush({ agents: [] });
    await run(fixture);
    for (const list of lists) {
      expect(empty(list).classList.contains('invisible')).toBe(false);
      expect(empty(list).classList.contains('hidden')).toBe(false);
    }
  });

  it('says which list could not be read, and reads it again', async () => {
    const fixture = create();
    await run(fixture);
    http.expectOne(WORK_URL).flush(null, FAILED);
    http.expectOne(requestsUrl(AGENT_ID)).flush(null, FAILED);
    http.expectOne(WAITS_URL).flush(null, FAILED);
    await run(fixture);
    for (const [id, url] of [
      ['agent-work', WORK_URL],
      ['agent-requests', requestsUrl(AGENT_ID)],
      ['agent-waits', WAITS_URL],
    ]) {
      const list = section(fixture, id);
      expect(failure(list).classList.contains('hidden')).toBe(false);
      expect(list.querySelector('ui-spinner')?.classList.contains('hidden')).toBe(true);
      failure(list).querySelector('button')!.click();
      await run(fixture);
      http.expectOne(url).flush({ entities: [], requests: [], agents: [] });
      await run(fixture);
      expect(failure(list).classList.contains('hidden')).toBe(true);
    }
  });

  it('asks for a long-running agent’s release requests by its name', async () => {
    const fixture = create({ agentId: AGENT_ID, name: 'developer', kind: 'STANDING' });
    await run(fixture);
    http.expectOne(WORK_URL);
    http.expectOne(requestsUrl('developer'));
  });

  it('shows a long list in chunks', async () => {
    const fixture = create();
    await run(fixture);
    http.expectOne(WORK_URL).flush({
      entities: Array.from({ length: 25 }, (_, i) => ({
        qualifiedId: `qits-${i + 1}`,
        title: 'Item',
        status: 'DONE',
        blocked: false,
      })),
    });
    await run(fixture);
    const work = section(fixture, 'agent-work');
    expect(rows(work)).toHaveLength(20);
    const more = [...work.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Show more work'),
    )!;
    more.click();
    await run(fixture);
    expect(rows(work)).toHaveLength(25);
    expect(more.classList.contains('hidden')).toBe(true);
  });

  it('reads the release requests of a busy agent a chunk at a time', async () => {
    const some = (count: number) => ({
      requests: Array.from({ length: count }, (_, i) => ({
        qualifiedId: `qapp-rr-${count - i}`,
        repoName: 'qits-app',
        state: 'FINALIZED',
        version: `2026.1.${count - i}`,
      })),
    });
    const fixture = create({ agentId: AGENT_ID, name: 'developer', kind: 'STANDING' });
    await run(fixture);
    http.expectOne(requestsUrl('developer')).flush(some(21));
    await run(fixture);
    const list = section(fixture, 'agent-requests');
    const more = [...list.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Show more release requests'),
    )!;
    expect(rows(list)).toHaveLength(20);
    expect(more.classList.contains('hidden')).toBe(false);
    more.click();
    await run(fixture);
    // What showed stays until the longer list is read.
    expect(rows(list).length).toBeGreaterThanOrEqual(20);
    http.expectOne(requestsUrl('developer', 41)).flush(some(30));
    await run(fixture);
    expect(rows(list)).toHaveLength(30);
    expect(more.classList.contains('hidden')).toBe(true);
  });

  it('reads the work and the requests again after their events', async () => {
    const fixture = create();
    await run(fixture);
    http.expectOne(WORK_URL).flush({ entities: [] });
    http.expectOne(requestsUrl(AGENT_ID)).flush({ requests: [] });
    http.expectOne(WAITS_URL).flush({ agents: [] });
    await run(fixture);
    // The stream opens a moment after its subscribers (`REOPEN_DEBOUNCE_MS`).
    await vi.waitFor(() => expect(stream.onmessage).not.toBeNull());
    const say = (name: string, payload: object) =>
      stream.onmessage?.({
        data: JSON.stringify({ id: `${name}-1`, name, payload: JSON.stringify(payload) }),
      });
    // An item of another project, which the agent may hold too (qits-5428).
    say('EntityAssigned', { projectSlug: 'nodes', qualifiedId: 'nodes-5' });
    say('ReleaseRequestStateChanged', { projectSlug: 'nodes', qualifiedId: 'qapp-rr-9' });
    // One wait each: `expectOne` takes the request, so a second try would miss it.
    for (const url of [WORK_URL, requestsUrl(AGENT_ID)]) {
      await vi.waitFor(
        () => {
          TestBed.tick();
          http.expectOne(url);
        },
        { timeout: 4_000 },
      );
    }
  });

  it('displays pushed branches and hides Waits when the agent is not ACTIVE (qits-6022)', async () => {
    const fixture = create({
      agentId: AGENT_ID,
      name: null,
      kind: null,
      state: 'REMOVED',
      branches: [
        {
          repositoryName: 'qits-landing-app',
          repositoryProjectSlug: 'qits',
          branch: 'epic/qits-6022',
          sha: '0123456789abcdef0123456789abcdef01234567',
          pushedAt: '2026-01-01T00:00:00Z',
        },
        {
          repositoryGone: true,
          branch: 'ticket/old-1',
          sha: null,
          pushedAt: null,
        },
      ],
    });
    await run(fixture);
    http.expectOne(WORK_URL).flush({ entities: [] });
    http.expectOne(requestsUrl(AGENT_ID)).flush({ requests: [] });
    await run(fixture);

    const branches = section(fixture, 'agent-branches');
    expect(rows(branches)).toHaveLength(2);
    expect(rows(branches)[0]).toContain('qits-landing-app');
    expect(rows(branches)[0]).toContain('epic/qits-6022');
    expect(rows(branches)[0]).toContain('0123456');
    expect(rows(branches)[1]).toContain('repository deleted');
    expect(rows(branches)[1]).toContain('ticket/old-1');
    expect(section(fixture, 'agent-waits')).toBeNull();
  });

  it('shows empty state in Branches when the agent has no pushed branches (qits-6022)', async () => {
    const fixture = create({
      agentId: AGENT_ID,
      name: null,
      kind: null,
      state: 'REMOVED',
      branches: [],
    });
    await run(fixture);
    http.expectOne(WORK_URL).flush({ entities: [] });
    http.expectOne(requestsUrl(AGENT_ID)).flush({ requests: [] });
    await run(fixture);

    const branches = section(fixture, 'agent-branches');
    expect(branches.textContent).toContain('No pushed branches recorded for this agent.');
  });
});
