import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { DomainEvents, EVENT_SOURCE } from '$core/events/domain-events';
import { provideQitsWorkBriefs, workLink } from '$core/work/work-briefs';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import {
  projectReleaseRequests,
  releaseRequestAnswer,
} from '../../../../testing/browser/release-requests';
import type { ListedAgent } from '$core/workspaces/agents.consumes';
import { AgentStatus } from './agent-status';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const NEEDING_ATTENTION = 'a project with agents needing attention';
const OVERDUE = 'a project with an agent overdue on a release request';
const TWO_PROJECTS = 'agents of two projects waiting';

/**
 * Screenshots of what agents wait on and need a person for (epic qits-1681), 40rem wide, one block
 * per agent of a recorded `listAgents` of qits-workspaces: "a project with agents needing
 * attention" (a request wait already FINALIZED → Prompt agent; blocked with no `@desk` answer →
 * Open item; idle → Prompt agent; overdue on a CI run → the step's page, qits-4063; a wait on another
 * item and on its comments, not overdue) and "a project with an agent overdue on a release
 * request" (qits-2040: a wait on the item's comments; its request's project is not known, so it has no
 * link), and "agents of two projects waiting" (qits-5418: a request of the other project, unchanged
 * for hours → the request in that project). The open project is qits-projects' "a project exists" (slug `contract-00000001`),
 * which the states' entity ids name; it has no release requests and no work is loaded, so a subject
 * falls back to what the wait names.
 *
 * Its links are declared exits (epic qits-2000), each followed once to a stub of its page:
 * `open-agent-wait` (`releaseRequest`, `workItem`, `comments`, `step`) and `act-on-agent-attention`
 * (`prompt`, `openItem`, `overdueRequest`, `overdueStep`). A CI run is a qits-release step run, so
 * both open the step's page (qits-4063).
 */
@Component({
  imports: [AgentStatus],
  host: { class: 'flex w-[40rem] flex-col gap-3 p-4' },
  template: `
    @for (agent of agents(); track agent.agentId) {
      <div class="rounded-md border border-line p-2" [attr.data-entity]="agent.entityId">
        <app-agent-status [agent]="agent" />
      </div>
    }
  `,
})
class Statuses {
  readonly agents = input.required<readonly ListedAgent[]>();
}

describe('AgentStatus (screenshots)', () => {
  let http: HttpTestingController;
  let slug: string;

  beforeEach(async () => {
    slug = (await goldenMaster('a project exists', 'getProject')).project.slug;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'projects/:slug', children: [] },
          { path: 'releases/requests/:requestId', children: [] },
          { path: 'work/detail/:id', children: [] },
          { path: 'agents/:agentId/chat', children: [] },
          { path: 'releases/builds/:stepRunId', children: [] },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(releaseClient),
        provideTestPlatformOrigins(),
        workLink,
        provideQitsWorkBriefs(async () => []),
        // No live stream in a screenshot: the real DomainEvents, on a stream that never connects.
        {
          provide: EVENT_SOURCE,
          useValue: () => ({ onmessage: null, onerror: null, readyState: 0, close: () => {} }),
        },
        // The open project's release requests follow that stream (`ProjectReleaseRequests`).
        { provide: QITS_DOMAIN_EVENTS, useExisting: DomainEvents },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The open project's page, then each agent of `state`'s `listAgents`. */
  async function shown(state: string) {
    await TestBed.inject(Router).navigateByUrl(`/projects/${slug}`);
    const listed = await goldenMaster(state, 'listAgents', 'qits-workspaces');
    const fixture = TestBed.createComponent(Statuses);
    fixture.componentRef.setInput('agents', listed.agents);
    fixture.detectChanges();
    await settle();
    // In the browser `SelectedProject` reads the project list on its own; answer it as recorded.
    for (const request of http.match('/projects/api/projects')) {
      request.flush(await goldenMaster('a project exists', 'listProjects'));
    }
    // Then `ProjectReleaseRequests` the open project's release requests (the status lines'
    // context, qits-2146): none, so a subject falls back to what the wait names.
    await settle();
    TestBed.tick();
    await settle();
    for (const request of http.match((req) =>
      req.url.split('?')[0].endsWith('/release-requests'),
    )) {
      request.flush(await projectReleaseRequests('none'));
    }
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const agent = (entityId: string) =>
      page.elementLocator(element.querySelector<HTMLElement>(`[data-entity="${entityId}"]`)!);
    return { locator: page.elementLocator(element), agent, agents: listed.agents };
  }

  /** Clicks `link` and gives where it led and the outcomes the test reached. */
  async function follow(link: ReturnType<typeof page.elementLocator>) {
    await userEvent.click(link);
    await settle();
    await settle();
    // Leaving `/projects/:slug` widens `ProjectReleaseRequests` to all projects (`ALL_PROJECTS`).
    for (const request of http.match((req) =>
      req.url.split('?')[0].endsWith('/release-requests'),
    )) {
      request.flush(await projectReleaseRequests('none'));
    }
    return {
      url: TestBed.inject(Router).url,
      reached: outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`),
    };
  }

  it('needing-attention', async () => {
    const { locator, agent } = await shown(NEEDING_ATTENTION);
    await expect
      .element(agent('contract-00000001-9').getByRole('button', { name: 'contract-qits-rr-368' }))
      .toBeVisible();
    await expect
      .element(agent('contract-00000001-4'))
      .toMatchTextContent('Step run 00000000-0000-4000-8000-0000000000c2');
    await expect
      .element(agent('contract-00000001-10').getByRole('button', { name: 'contract-00000001-4' }))
      .toBeVisible();
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('needing-attention', { kind: 'DATA' });
  });

  it('overdue-on-a-request', async () => {
    const { locator, agent } = await shown(TWO_PROJECTS);
    for (const [id, project, request] of [
      ['contract-00000001-11', 'ledger', 'ledger-rr-7'],
      ['ledger-3', 'contract-qits', 'contract-qits-rr-369'],
    ]) {
      const action = agent(id).getByRole('link', { name: request }).last();
      await expect.element(action).toHaveAttribute('data-action');
      await expect.element(action).toHaveAttribute('href', `/releases/requests/${request}`);
    }
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('overdue-on-a-request', { kind: 'DATA' });
  });

  it('links no request whose project is not known (qits-5418)', async () => {
    const { locator, agent } = await shown(OVERDUE);
    const overdue = agent('contract-00000001-11');
    await expect.element(overdue).toMatchTextContent('contract-qits-rr-369');
    await expect
      .element(overdue.getByRole('link', { name: 'contract-qits-rr-369' }))
      .not.toBeInTheDocument();
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('request-project-unknown', { kind: 'DATA' });
  });

  it('open-agent-wait releaseRequest: a request wait opens the request from its popover', async () => {
    const { locator, agent } = await shown(NEEDING_ATTENTION);
    const recorded = await releaseRequestAnswer('awaitingApproval');
    const row = agent('contract-00000001-9');
    await userEvent.click(row.getByRole('button', { name: 'contract-qits-rr-368' }));
    await expect
      .poll(() =>
        http
          .match('/release/api/release-requests/contract-qits-rr-368')
          .map((call) => call.flush(recorded)),
      )
      .toHaveLength(1);
    const tooltip = row.getByRole('tooltip');
    await expect.element(tooltip).toMatchTextContent('awaiting approval');
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('rr-wait-open', { kind: 'DATA' });
    const { url, reached } = await follow(
      tooltip.getByRole('link', { name: 'contract-qits-rr-368' }),
    );
    expect(url).toBe('/releases/requests/contract-qits-rr-368');
    expect(reached).toEqual(['open-agent-wait:releaseRequest']);
  });

  it('open-work-ref opened: a wait on an item opens the item', async () => {
    const { agent } = await shown(NEEDING_ATTENTION);
    const card = agent('contract-00000001-10');
    await userEvent.click(card.getByRole('button', { name: 'contract-00000001-4' }));
    const { url, reached } = await follow(
      card.getByRole('tooltip').getByRole('link', { name: 'contract-00000001-4' }),
    );
    expect(url).toBe(`/work/detail/contract-00000001-4`);
    expect(reached).toEqual(['open-work-ref:opened']);
  });

  it('open-work-ref opened: a wait on an item’s comments opens the item', async () => {
    const { agent } = await shown(OVERDUE);
    const card = agent('contract-00000001-11');
    await userEvent.click(card.getByRole('button', { name: 'Comments on contract-00000001-11' }));
    const { url, reached } = await follow(
      card.getByRole('tooltip').getByRole('link', { name: 'contract-00000001-11' }),
    );
    expect(url).toBe(`/work/detail/contract-00000001-11`);
    expect(reached).toEqual(['open-work-ref:opened']);
  });

  it('open-agent-wait step: a wait on a CI run opens the step', async () => {
    const { agent } = await shown(NEEDING_ATTENTION);
    const { url, reached } = await follow(
      agent('contract-00000001-4')
        .getByRole('link', { name: 'Step run 00000000-0000-4000-8000-0000000000c2' })
        .first(),
    );
    expect(url).toBe('/releases/builds/00000000-0000-4000-8000-0000000000c2');
    expect(reached).toEqual(['open-agent-wait:step']);
  });

  it('act-on-agent-attention prompt: Prompt agent opens the agent’s Chat tab', async () => {
    const { agent, agents } = await shown(NEEDING_ATTENTION);
    const idle = agents.find((a: ListedAgent) => a.attention?.code === 'IDLE_NO_WAIT');
    const { url, reached } = await follow(
      agent(idle.entityId).getByRole('link', { name: 'Prompt agent' }),
    );
    expect(url).toBe(`/agents/${idle.agentId}/chat`);
    expect(reached).toEqual(['act-on-agent-attention:prompt']);
  });

  it('act-on-agent-attention openItem: Open item opens a blocked agent’s item', async () => {
    const { agent } = await shown(NEEDING_ATTENTION);
    const { url, reached } = await follow(
      agent('contract-00000001-1').getByRole('link', { name: 'Open item' }),
    );
    expect(url).toBe(`/work/detail/contract-00000001-1`);
    expect(reached).toEqual(['act-on-agent-attention:openItem']);
  });

  it('act-on-agent-attention overdueRequest: an overdue request’s action opens it', async () => {
    const { agent } = await shown(TWO_PROJECTS);
    const { url, reached } = await follow(
      agent('contract-00000001-11').getByRole('link', { name: 'ledger-rr-7' }).last(),
    );
    expect(url).toBe('/releases/requests/ledger-rr-7');
    expect(reached).toEqual(['act-on-agent-attention:overdueRequest']);
  });

  it('act-on-agent-attention overdueStep: an overdue CI run’s action opens its step', async () => {
    const { agent } = await shown(NEEDING_ATTENTION);
    const { url, reached } = await follow(
      agent('contract-00000001-4')
        .getByRole('link', { name: 'Step run 00000000-0000-4000-8000-0000000000c2' })
        .last(),
    );
    expect(url).toBe('/releases/builds/00000000-0000-4000-8000-0000000000c2');
    expect(reached).toEqual(['act-on-agent-attention:overdueStep']);
  });
});
