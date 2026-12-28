import { client as idpClient } from '../../../api/idp/client.gen';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, computed, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import {
  adhocAgent,
  provideSignedInAs,
  SOMEBODY,
  stopped,
  SUBJECTS_URL,
  waiting,
} from '../../../../testing/adhoc';
import { goldenMaster } from '../../../../testing/golden-masters';
import { requestsInEveryState } from '../../../../testing/release-request';
import { DomainEvents, type DomainEvent } from '$core/events/domain-events';
import { SelectedProject } from '$core/projects/selected-project';
import { loadState } from '$core/resources/load-state';
import { ActiveAgents } from '$core/workspaces/active-agents';
import { SESSION_NAME_DELAY_MS } from '$core/workspaces/session-names';
import { activityChip, AgentsMenu, clockTime } from './agents-menu';

/**
 * The shell's part: it hands the menu the active agents and how their read stands, and
 * counts the choices on which it closes the burger's navigation (qits-2792).
 */
@Component({
  imports: [AgentsMenu],
  template: `<app-agents-menu
    [agents]="active.resource"
    [state]="state()"
    (chosen)="chosen.set(chosen() + 1)"
  />`,
})
class Host {
  protected readonly active = inject(ActiveAgents);
  protected readonly state = computed(() => loadState(this.active.resource));
  readonly chosen = signal(0);
}

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/**
 * `AgentsMenu` on inline agents: the pinned `@qits/workspaces-golden-masters` holds no waits or
 * attention yet (state `a project with agents needing attention` comes with its bump), so the
 * agents here are written out. The project is qits-projects' recorded one and
 * its release requests are qits-release's; one case has no project open (qits-5418). The menu is drawn as the shell draws it (`Host`), handed `ActiveAgents`' resource;
 * the open project's release requests are `ProjectReleaseRequests`' (qits-2146).
 */
describe('AgentsMenu', () => {
  let http: HttpTestingController;
  let events: Subject<DomainEvent>;
  const recorded = goldenMaster('a project exists', 'getProject').project;
  const project = signal<typeof recorded | undefined>(undefined);
  const slug = recorded.slug;
  const agentsUrl = `/workspaces/api/agents?state=ACTIVE`;
  const requestsUrl = `/release/api/projects/${recorded.slug}/release-requests`;
  const noRequests = { requests: [] };
  const requestsAnswer = { requests: requestsInEveryState() };
  const [request] = requestsAnswer.requests;

  beforeEach(() => {
    events = new Subject<DomainEvent>();
    project.set(recorded);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(idpClient),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(workspacesClient),
        {
          provide: DomainEvents,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name ?? ''))),
          },
        },
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
        provideSignedInAs(),
        {
          provide: SelectedProject,
          useValue: { project, slug: computed(() => project()?.slug), url: signal('') },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    await settle();
    http.verify();
  });

  const agent = (n: number, extra: Record<string, unknown> = {}) => ({
    agentId: `agent-${n}`,
    repositoryId: 'repo-1',
    entityId: `${slug}-${n}`,
    entityTitle: `Item ${n}`,
    state: 'ACTIVE',
    activity: 'BUSY',
    lastActivityAt: `2026-10-28T10:0${n}:00Z`,
    waits: [],
    ...extra,
  });

  async function render(agents: readonly object[], requests: object = noRequests) {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await settle();
    http.expectOne(agentsUrl).flush({ agents });
    if (project()) http.expectOne(requestsUrl).flush(requests);
    await settle();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const button = element.querySelector('button')!;
    const panel = element.querySelector<HTMLElement>('#agents-menu')!;
    const badge = () => element.querySelector<HTMLElement>('button span[aria-hidden="true"]')!;
    const open = async () => {
      button.click();
      fixture.detectChanges();
      await settle();
      http.expectOne(agentsUrl).flush({ agents });
      await settle();
      fixture.detectChanges();
    };
    return { fixture, element, button, panel, badge, open };
  }

  const attention = (code: string, extra: Record<string, unknown> = {}) => ({
    attention: { code, reason: `because ${code}`, since: '2026-10-28T10:00:00Z', ...extra },
  });

  it('lists every project’s agents with no project open, each link into the right project', async () => {
    project.set(undefined);
    const wait = (id: string, subjectKind: string, extra: object) => ({
      id,
      subjectKind,
      ...extra,
    });
    const { panel, open } = await render([
      agent(1, {
        activity: 'WAITING',
        waits: [
          wait('request', 'RELEASE_REQUEST', {
            subjectQualifiedId: 'napp-rr-1',
            subjectProjectSlug: 'nodes',
            subjectState: 'PENDING',
          }),
          wait('run', 'CI_RUN', { subjectRef: 'run-4', subjectProjectSlug: 'nodes' }),
          wait('item', 'WORK_ITEM', { subjectQualifiedId: 'two-words-3' }),
          // Neither its project nor the open one is known: the request is named, not linked.
          wait('unknown', 'RELEASE_REQUEST', {
            subjectQualifiedId: 'napp-rr-2',
            subjectProjectSlug: null,
          }),
        ],
      }),
      agent(2, {
        entityId: undefined,
        entityTitle: undefined,
        name: 'ui-builder',
        projectSlug: 'nodes',
      }),
    ]);
    await open();
    const [request, run, item, unknown] = panel.querySelectorAll('[data-wait]');
    const href = (line: Element) => line.querySelector('a')?.getAttribute('href');
    expect(href(request)).toBe('/projects/nodes/releases/requests/napp-rr-1');
    // The wait's last known state, as no open project's requests hold it.
    expect(request.textContent).toContain('PENDING');
    expect(href(run)).toBe('/projects/nodes/releases/builds/run-4');
    expect(href(item)).toBe('/projects/two-words/work/detail/two-words-3');
    expect(unknown.textContent).toContain('napp-rr-2');
    expect(href(unknown)).toBeUndefined();
    const named = panel.querySelector('a[href="/agents/agent-2"]');
    expect(named?.textContent?.replace(/\s+/g, ' ').trim()).toBe('ui-builder nodes');
  });

  it('badges the agents needing a person in red', async () => {
    const { badge } = await render([
      agent(1, attention('IDLE_NO_WAIT')),
      agent(2, attention('BLOCKED_NO_DESK')),
      agent(3),
    ]);
    expect(badge().textContent?.trim()).toBe('2');
    expect(badge().className).toContain('bg-danger');
    expect(badge().classList.contains('hidden')).toBe(false);
  });

  it('badges the active agents in amber when none needs a person', async () => {
    const { badge } = await render([agent(1), agent(2), agent(3)]);
    expect(badge().textContent?.trim()).toBe('3');
    expect(badge().className).toContain('bg-warning-soft');
    expect(badge().classList.contains('hidden')).toBe(false);
  });

  it('hides the badge with no active agent, and says so in the panel', async () => {
    const { badge, panel, open } = await render([]);
    expect(badge().classList.contains('hidden')).toBe(true);
    await open();
    expect(panel.textContent).toContain('No active agents');
    const all = panel.querySelector<HTMLAnchorElement>('a:last-of-type')!;
    expect(all.textContent?.trim()).toBe('All agents');
    expect(all.getAttribute('href')).toBe(`/agents`);
  });

  it('lists the agents needing a person first, then the newest activity first', async () => {
    const { fixture, panel, open } = await render([
      agent(1),
      agent(2, attention('IDLE_NO_WAIT')),
      agent(3),
      agent(4, { lastActivityAt: undefined }),
    ]);
    await open();
    const links = Array.from(panel.querySelectorAll<HTMLAnchorElement>('li > div:first-child a'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual(
      [2, 3, 1, 4].map((n) => `/agents/agent-${n}`),
    );
    expect(links[0].textContent?.replace(/\s+/g, ' ').trim()).toBe(`${slug}-2 Item 2`);
    // The data marks (qits-2141): the list names its read, each row its agent.
    expect(panel.querySelector('ul')?.getAttribute('data-qits-source')).toBe(
      'qits-workspaces-goservice#listAgents',
    );
    expect(links[0].closest('li')?.getAttribute('data-qits-item')).toBe('agentId=agent-2');
    expect(links[0].querySelector('[data-qits-field="entityId"]')?.textContent).toBe(`${slug}-2`);

    expect(fixture.componentInstance.chosen()).toBe(0);
    links[0].click();
    fixture.detectChanges();
    expect(panel.classList.contains('hidden')).toBe(true);
    // A choice, on which the shell closes the burger's navigation, as a sidebar link does.
    expect(fixture.componentInstance.chosen()).toBe(1);
  });

  it('is a sidebar row: the robot, "Agents" and the badge, its panel hung from its left edge', async () => {
    const { button, panel, badge } = await render([agent(1), agent(2)]);
    expect(button.getAttribute('aria-label')).toBe('Agents');
    expect(button.textContent?.replace(/\s+/g, '')).toBe('Agents2');
    expect(badge().textContent?.trim()).toBe('2');
    expect(panel.classList.contains('left-0')).toBe(true);
    expect(panel.classList.contains('w-80')).toBe(true);
  });

  it('says what each agent is doing', async () => {
    const idleSince = '2026-10-28T09:41:00Z';
    const { panel, open } = await render([
      agent(4),
      agent(3, { activity: 'WAITING', waits: [{ id: 'w', subjectKind: 'OTHER', label: 'x' }] }),
      agent(2, { activity: 'IDLE', waitingSince: idleSince }),
      agent(1, { activity: 'ENDED' }),
    ]);
    await open();
    const chips = Array.from(panel.querySelectorAll('[data-activity]')).map((c) =>
      c.textContent?.trim(),
    );
    expect(chips).toEqual(['Working', 'Waiting', `Idle since ${clockTime(idleSince)}`, 'Ended']);
    expect(clockTime(idleSince)).toMatch(/^\d\d:\d\d$/);
  });

  it('says an agent whose item is VERIFIED or DONE is done, not idle (qits-1776)', async () => {
    const idleSince = '2026-10-28T09:41:00Z';
    const { panel, open } = await render([
      agent(4, { entityStatus: 'VERIFIED' }),
      agent(3, { activity: 'IDLE', entityStatus: 'VERIFIED', waitingSince: idleSince }),
      agent(2, { activity: 'WAITING', entityStatus: 'DONE', waitingSince: idleSince }),
      agent(1, { activity: 'ENDED', entityStatus: 'VERIFIED' }),
    ]);
    await open();
    const chips = Array.from(panel.querySelectorAll('[data-activity]')).map((c) =>
      c.textContent?.trim(),
    );
    expect(chips).toEqual(['Working', 'Done, awaiting acceptance', 'Done', 'Ended']);
  });

  it('orders the activity chip: ended, working, waits, a finished item, then idle (qits-1776)', () => {
    const waits = [{ id: 'w' }];
    expect(activityChip({ activity: 'ENDED', entityStatus: 'VERIFIED' })).toEqual({
      label: 'Ended',
      tone: 'neutral',
    });
    expect(activityChip({ activity: 'BUSY', entityStatus: 'VERIFIED' })).toEqual({
      label: 'Working',
      tone: 'ok',
    });
    expect(activityChip({ activity: 'IDLE', entityStatus: 'VERIFIED', waits })).toEqual({
      label: 'Waiting',
      tone: 'waiting',
    });
    expect(activityChip({ activity: 'IDLE', entityStatus: 'verified' })).toEqual({
      label: 'Done, awaiting acceptance',
      tone: 'ok',
    });
    expect(activityChip({ activity: 'WAITING', entityStatus: 'DONE' })).toEqual({
      label: 'Done',
      tone: 'ok',
    });
    expect(activityChip({ activity: 'IDLE', entityStatus: 'IMPLEMENTING' })).toEqual({
      label: 'Idle',
      tone: 'neutral',
    });
  });

  it('shows where an agent coming up stands, and for how long (qits-2007)', () => {
    const since = '2026-01-01T00:00:00Z';
    const now = Date.parse('2026-01-01T00:07:42Z');
    const waits = [{ id: 'w' }];
    expect(activityChip({ phase: 'QUEUED', phaseSince: since }, now)).toEqual({
      label: 'Queued: waiting for a slot · 7 min',
      tone: 'waiting',
    });
    expect(activityChip({ phase: 'PROVISIONING', phaseSince: since }, now)).toEqual({
      label: 'Starting: provisioning workspace · 7 min',
      tone: 'waiting',
    });
    expect(activityChip({ phase: 'STARTING', phaseSince: since }, now)).toEqual({
      label: 'Starting: launching session · 7 min',
      tone: 'waiting',
    });
    // BUSY, open waits and a finished item prove the harness is up: they outrank the phase.
    expect(activityChip({ phase: 'QUEUED', phaseSince: since, activity: 'BUSY' }, now)).toEqual({
      label: 'Working',
      tone: 'ok',
    });
    expect(activityChip({ phase: 'STARTING', phaseSince: since, waits }, now)).toEqual({
      label: 'Waiting',
      tone: 'waiting',
    });
    expect(
      activityChip({ phase: 'PROVISIONING', phaseSince: since, entityStatus: 'DONE' }, now).label,
    ).toBe('Done');
    // An idle activity does not: the phase still says where the start stands.
    expect(activityChip({ phase: 'QUEUED', phaseSince: since, activity: 'IDLE' }, now).label).toBe(
      'Queued: waiting for a slot · 7 min',
    );
    expect(activityChip({ phase: 'QUEUED', phaseSince: since, activity: 'ENDED' }, now)).toEqual({
      label: 'Ended',
      tone: 'neutral',
    });
    // Under a minute, and with no instant (or an unparseable one): no count.
    expect(activityChip({ phase: 'QUEUED', phaseSince: '2026-01-01T00:07:10Z' }, now).label).toBe(
      'Queued: waiting for a slot · <1 min',
    );
    expect(activityChip({ phase: 'QUEUED', phaseSince: null }, now).label).toBe(
      'Queued: waiting for a slot',
    );
    expect(activityChip({ phase: 'PROVISIONING', phaseSince: 'soon' }, now).label).toBe(
      'Starting: provisioning workspace',
    );
  });

  it('keeps a READY agent’s chip, with Idle only once it is idle (qits-2007)', () => {
    const since = '2026-01-01T00:00:00Z';
    const now = Date.parse('2026-01-01T00:07:00Z');
    const ready = { phase: 'READY', phaseSince: since };
    expect(activityChip({ ...ready, activity: 'BUSY' }, now)).toEqual({
      label: 'Working',
      tone: 'ok',
    });
    expect(activityChip({ ...ready, activity: 'IDLE', waits: [{ id: 'w' }] }, now).label).toBe(
      'Waiting',
    );
    expect(activityChip({ ...ready, activity: 'IDLE', entityStatus: 'DONE' }, now).label).toBe(
      'Done',
    );
    expect(activityChip({ ...ready, activity: 'IDLE' }, now)).toEqual({
      label: 'Idle',
      tone: 'neutral',
    });
    expect(
      activityChip({ ...ready, activity: 'IDLE', waitingSince: '2026-01-01T00:05:00' }, now).label,
    ).toBe('Idle since 00:05');
    // WAITING (the harness blocked on its user) reads as idle, as it did before phases.
    expect(activityChip({ ...ready, activity: 'WAITING' }, now).label).toBe('Idle');
    // No activity yet: the session is still launching; READY's instant is not the launch's.
    expect(activityChip({ ...ready, activity: null }, now)).toEqual({
      label: 'Starting: launching session',
      tone: 'waiting',
    });
    expect(activityChip({ ...ready, activity: null, entityStatus: 'VERIFIED' }, now).label).toBe(
      'Done, awaiting acceptance',
    );
  });

  it('keeps the old chip for an agent with no phase: stopped, an older service', () => {
    expect(activityChip({ activity: null })).toEqual({ label: 'Idle', tone: 'neutral' });
    expect(activityChip({ phase: null, activity: undefined, waitingSince: null })).toEqual({
      label: 'Idle',
      tone: 'neutral',
    });
    expect(activityChip({ phase: null, activity: 'BUSY' }).label).toBe('Working');
    expect(activityChip({ phase: null, waits: [{ id: 'w' }] }).label).toBe('Waiting');
  });

  it('gives each wait a line: a request with its state and lifecycle, a run, an item, comments, a label', async () => {
    const { panel, open } = await render(
      [
        agent(1, {
          activity: 'WAITING',
          waits: [
            {
              id: 'rr',
              subjectKind: 'RELEASE_REQUEST',
              subjectQualifiedId: request.qualifiedId,
            },
            {
              id: 'run',
              subjectKind: 'CI_RUN',
              subjectRef: '108974',
              subjectProjectSlug: slug,
              subjectState: 'RUNNING',
            },
            {
              id: 'item',
              subjectKind: 'WORK_ITEM',
              subjectQualifiedId: `${slug}-9`,
              subjectState: 'IMPLEMENTING',
            },
            { id: 'comments', subjectKind: 'COMMENTS', subjectQualifiedId: `${slug}-9` },
            { id: 'other', subjectKind: 'OTHER', label: 'the desk' },
          ],
        }),
      ],
      requestsAnswer,
    );
    await open();
    const lines = Array.from(panel.querySelectorAll<HTMLElement>('[data-wait]'));
    expect(lines).toHaveLength(5);
    const [rr, run, item, comments, other] = lines;
    expect(rr.querySelector('a')!.getAttribute('href')).toBe(
      `/projects/${slug}/releases/requests/${request.qualifiedId}`,
    );
    expect(rr.textContent).toContain(request.state);
    expect(rr.querySelector('ui-lifecycle-line')).not.toBeNull();
    expect(run.querySelector('a')!.getAttribute('href')).toBe(
      `/projects/${slug}/releases/builds/108974`,
    );
    expect(run.textContent).toContain('Step run 108974');
    expect(run.textContent).toContain('RUNNING');
    expect(item.querySelector('a')!.getAttribute('href')).toBe(
      `/projects/${slug}/work/detail/${slug}-9`,
    );
    expect(item.textContent).toContain('IMPLEMENTING');
    expect(comments.textContent).toContain(`Comments on ${slug}-9`);
    expect(other.textContent).toContain('the desk');
    expect(other.querySelector('a')).toBeNull();
  });

  it('links an item of another project that an agent waits on in that project (qits-5428)', async () => {
    const { panel, open } = await render([
      agent(1, {
        activity: 'WAITING',
        waits: [
          { id: 'item', subjectKind: 'WORK_ITEM', subjectQualifiedId: 'nodes-32' },
          { id: 'comments', subjectKind: 'COMMENTS', subjectQualifiedId: 'nodes-32' },
        ],
      }),
    ]);
    await open();
    expect(
      Array.from(panel.querySelectorAll('[data-wait] a')).map((a) => a.getAttribute('href')),
    ).toEqual(['/projects/nodes/work/detail/nodes-32', '/projects/nodes/work/detail/nodes-32']);
  });

  it('links a request and a step of another project in that project (qits-5404)', async () => {
    // Their ids do not name the project, so nothing links while a wait does not say it.
    const wait = (id: string, subjectProjectSlug: string | null) => [
      { id, subjectKind: 'RELEASE_REQUEST', subjectQualifiedId: 'nctrl-rr-7', subjectProjectSlug },
      { id: `${id}-run`, subjectKind: 'CI_RUN', subjectRef: '42', subjectProjectSlug },
    ];
    const overdue = {
      attention: { code: 'WAIT_OVERDUE', reason: 'Overdue', since: null, waitId: 'named' },
    };
    const { panel, open } = await render([
      agent(1, { ...overdue, waits: [...wait('named', 'nodes'), ...wait('untold', null)] }),
    ]);
    await open();
    const hrefs = (links: string) =>
      Array.from(panel.querySelectorAll(links)).map((a) => a.getAttribute('href'));
    expect(hrefs('[data-wait] a')).toEqual([
      '/projects/nodes/releases/requests/nctrl-rr-7',
      '/projects/nodes/releases/builds/42',
    ]);
    expect(hrefs('[data-attention] [data-action]')).toEqual([
      '/projects/nodes/releases/requests/nctrl-rr-7',
    ]);
  });

  it('opens the blocked item of another project in that project (qits-5428)', async () => {
    const { panel, open } = await render([
      agent(1, { ...attention('BLOCKED_NO_DESK'), entityId: 'nodes-32' }),
    ]);
    await open();
    const link = panel.querySelector('[data-attention] [data-action]');
    expect(link?.textContent?.trim()).toBe('Open item');
    expect(link?.getAttribute('href')).toBe('/projects/nodes/work/detail/nodes-32');
  });

  it('says when the item is blocked', async () => {
    const at = '2026-10-28T08:15:00Z';
    const { panel, open } = await render([
      agent(2, { entityBlocked: true, blockedAt: at }),
      agent(1, { entityBlocked: true }),
      agent(3),
    ]);
    await open();
    expect(
      Array.from(panel.querySelectorAll('[data-blocked]')).map((b) => b.textContent?.trim()),
    ).toEqual([`Blocked since ${clockTime(at)}`, 'Blocked']);
  });

  it('gives each attention its reason in the danger tone and its action', async () => {
    const { fixture, panel, open } = await render([
      agent(1, attention('IDLE_NO_WAIT')),
      agent(2, {
        ...attention('WAIT_SUBJECT_PASSED', { waitId: 'w2' }),
        waits: [{ id: 'w2', subjectKind: 'WORK_ITEM', subjectQualifiedId: `${slug}-8` }],
      }),
      agent(3, attention('BLOCKED_NO_DESK')),
      agent(4, {
        ...attention('WAIT_OVERDUE', { waitId: 'w4' }),
        waits: [{ id: 'w4', subjectKind: 'CI_RUN', subjectRef: 'run-4', subjectProjectSlug: slug }],
      }),
      agent(5, {
        ...attention('WAIT_OVERDUE', { waitId: 'w5' }),
        waits: [
          {
            id: 'w5',
            subjectKind: 'RELEASE_REQUEST',
            subjectQualifiedId: 'qits-landing-rr-5',
            subjectProjectSlug: slug,
          },
        ],
      }),
    ]);
    await open();
    const blocks = Array.from(panel.querySelectorAll<HTMLElement>('[data-attention]'));
    const byReason = (code: string) =>
      blocks.filter((b) => b.textContent?.includes(`because ${code}`));
    for (const block of blocks) {
      expect(block.querySelector('span')!.className).toContain('text-danger');
    }
    const action = (block: HTMLElement) => block.querySelector<HTMLAnchorElement>('[data-action]')!;

    const idle = byReason('IDLE_NO_WAIT')[0];
    expect(action(idle).textContent?.trim()).toBe('Prompt agent');
    expect(action(idle).getAttribute('href')).toBe(`/agents/agent-1/chat`);
    const passed = byReason('WAIT_SUBJECT_PASSED')[0];
    expect(action(passed).getAttribute('href')).toBe(`/agents/agent-2/chat`);
    const blocked = byReason('BLOCKED_NO_DESK')[0];
    expect(action(blocked).textContent?.trim()).toBe('Open item');
    expect(action(blocked).getAttribute('href')).toBe(`/projects/${slug}/work/detail/${slug}-3`);
    // Newest activity first: agent 5 (the request) before agent 4 (the CI run: its step, qits-4063).
    const [rr, run] = byReason('WAIT_OVERDUE');
    expect(action(run).getAttribute('href')).toBe(`/projects/${slug}/releases/builds/run-4`);
    expect(action(rr).getAttribute('href')).toBe(
      `/projects/${slug}/releases/requests/qits-landing-rr-5`,
    );

    action(blocked).click();
    fixture.detectChanges();
    expect(panel.classList.contains('hidden')).toBe(true);
  });

  it('reads the agents again after a status event of any project', async () => {
    await render([agent(1)]);
    vi.useFakeTimers();
    try {
      events.next({
        name: 'AgentAttentionChanged',
        payload: JSON.stringify({ projectId: 'nodes' }),
      } as DomainEvent);
      await vi.advanceTimersByTimeAsync(1500);
    } finally {
      vi.useRealTimers();
    }
    await settle();
    http.expectOne(agentsUrl).flush({ agents: [] });
  });

  it('titles an agent by its session, its own name below, and follows a change (qits-5785)', async () => {
    const titled = (sessionName: string) => adhocAgent({ sessionName });
    const { panel, fixture } = await render([titled('0/2 fox')]);
    const row = () => panel.querySelector('li')?.textContent?.replace(/\s+/g, ' ').trim();
    expect(row()).toMatch(/^0\/2 fox /);
    expect(row()?.match(/fox/g)).toHaveLength(1);
    vi.useFakeTimers();
    try {
      events.next({ name: 'EntityTransitioned', payload: '{}' } as DomainEvent);
      await vi.advanceTimersByTimeAsync(SESSION_NAME_DELAY_MS - 1000);
      http.expectNone(agentsUrl);
      await vi.advanceTimersByTimeAsync(1500);
    } finally {
      vi.useRealTimers();
    }
    await settle();
    http.expectOne(agentsUrl).flush({ agents: [titled('1/2 qits-12 Fix the login')] });
    await settle();
    fixture.detectChanges();
    expect(row()).toMatch(/^1\/2 qits-12 Fix the login .*fox/);
    expect(panel.querySelector('li a')?.getAttribute('title')).toBe('1/2 qits-12 Fix the login');
  });

  it('has the identifier of an ad-hoc agent on hover alone (qits-5788)', async () => {
    const { panel } = await render([
      adhocAgent({ name: 'adhoc-red-fox', displayName: 'Ad hoc 1', sessionName: '1/3 Ad hoc 1' }),
    ]);
    expect(panel.querySelector('li')?.textContent).toContain('1/3 Ad hoc 1');
    expect(panel.querySelector('li')?.textContent).not.toContain('adhoc-red-fox');
    expect(panel.querySelector('li a')?.getAttribute('title')).toBe('1/3 Ad hoc 1 · adhoc-red-fox');
  });

  it('shows an ad-hoc agent by its name, with who leads it and where (qits-4758)', async () => {
    const theirs = adhocAgent({
      agentId: 'agent-2',
      name: 'owl',
      leader: SOMEBODY,
      ...attention('IDLE_NO_WAIT'),
    });
    const { panel, open, fixture } = await render([adhocAgent(waiting), theirs]);
    http.expectNone(SUBJECTS_URL);
    await open();
    http.expectOne(SUBJECTS_URL).flush([{ subject: SOMEBODY, username: 'alex' }]);
    await settle();
    fixture.detectChanges();
    const rows = [...panel.querySelectorAll('li')].map((li) =>
      li.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(rows[0]).toContain('owl');
    expect(rows[0]).toContain('led by alex on contract-laptop');
    expect(rows[0]).not.toContain('Prompt agent');
    expect(rows[1]).toContain('fox');
    expect(rows[1]).toContain('Waits for its terminal');
    expect(rows[1]).toContain('led by you');
  });

  it('marks an admin agent, and no other (qits-5065)', async () => {
    const { panel } = await render([
      adhocAgent({ admin: true }),
      adhocAgent({ agentId: 'agent-2', name: 'owl', admin: false }),
    ]);
    const row = (name: string) =>
      [...panel.querySelectorAll('li')].find((li) => li.textContent?.includes(name));
    expect(row('fox')?.textContent).toContain('admin agent');
    expect(row('owl')?.textContent).not.toContain('admin');
  });

  it('chips an ad-hoc agent that does not run in plain words', () => {
    expect(activityChip(adhocAgent(stopped)).label).toBe('Stopped');
    expect(activityChip(adhocAgent(waiting)).label).toBe('Waits for its terminal');
    expect(activityChip(adhocAgent({ activity: 'BUSY' })).label).toBe(
      activityChip({ activity: 'BUSY', phase: 'READY' }).label,
    );
  });
});
