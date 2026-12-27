import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page } from 'vitest/browser';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { answerItemNeeds } from '../../../../testing/browser/item-needs';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';
import { shootWorkRefPreview } from '../../../../testing/browser/work-ref-preview';

/**
 * Screenshots of an agent's Overview tab (qits-5254) inside the shell and the agent's layout
 * (`openRoute`): the agent of "an agent with a saved prompt draft", with the wait that "an agent
 * whose workspace is starting" lists for it, its work from qits-projects' "work of two projects that
 * one agent holds" (qits-5428) and qits-release's "release requests of two projects an agent takes
 * part in" (qits-5418), with no project open. The clock is pinned four minutes before the recorded wait ends.
 *
 * Its exits (epic qits-2000), each followed once: an item (`open-agent-assigned-item` `open`) and a
 * request (`open-agent-release-request` `open`).
 */
const AGENT = 'an agent with a saved prompt draft';
const ACTIVE = 'an agent whose workspace is starting';
/** Items of two projects, one of them done. */
const HELD = 'work of two projects that one agent holds';
const TAKES_PART = 'release requests of two projects an agent takes part in';
const NOW = new Date('2025-12-31T23:56:00Z');

describe('AgentOverviewPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    vi.useRealTimers();
    await page.viewport(800, 600);
  });

  /** Opens the tab, its agent and the agent's start answered; its two own reads are left open. */
  async function shown(width = 1140, height = 1100) {
    await page.viewport(width, height);
    const agent = await goldenMaster(AGENT, 'getAgent', 'qits-workspaces');
    const opened = await openRoute(`/agents/${agent.agentId}`, { agents: ACTIVE });
    http.expectOne(`/workspaces/api/agents/${agent.agentId}`).flush(agent);
    await opened.settled();
    await answerItemNeeds(http);
    await opened.settled();
    http
      .expectOne(`/workspaces/api/agents/${agent.agentId}/active-process`)
      .flush(
        await goldenMaster(
          'a workspace slot hosting agents',
          'getAgentActiveProcess',
          'qits-workspaces',
        ),
      );
    await opened.settled();
    return {
      opened,
      work: http.expectOne(`/projects/api/work?assigneeId=${agent.agentId}`),
      requests: http.expectOne(
        `/release/api/release-requests?state=all&agent=${agent.agentId}&limit=21`,
      ),
    };
  }

  async function answered(width?: number, height?: number) {
    const { opened, work, requests } = await shown(width, height);
    const held = await goldenMaster(HELD, 'listWork');
    const taken = await goldenMaster(TAKES_PART, 'listReleaseRequests', 'qits-release');
    work.flush(held);
    requests.flush(taken);
    await opened.settled();
    return { opened, held, taken, view: page.elementLocator(opened.page) };
  }

  it('lists the agent’s work, release requests and waits', async () => {
    const { opened, held, taken, view } = await answered();
    await expect.element(view).toMatchTextContent(held.entities[0].title);
    await expect.element(view).toMatchTextContent(taken.requests[0].qualifiedId);
    await expect.element(view).toMatchTextContent(taken.requests[1].qualifiedId);
    await expect.element(view).toMatchTextContent('ends in 4m');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('overview', { kind: 'DATA' });
    await shootShellMenus(opened, 'overview');
    // The reference stands in the agent's frame, above the tab.
    await shootWorkRefPreview(
      opened,
      'overview',
      opened.frame.querySelector<HTMLElement>('app-work-ref a[aria-describedby]'),
    );
  });

  it('fits a phone without scrolling sideways', async () => {
    const { opened } = await answered(390, 1100);
    expect(opened.page.scrollWidth).toBeLessThanOrEqual(opened.page.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });

  it('shows that the lists are loading', async () => {
    const { opened, work, requests } = await shown();
    const view = page.elementLocator(opened.page);
    await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('loading', { kind: 'PENDING' });
    for (const read of [work, requests]) {
      read.flush(null, { status: 500, statusText: 'Server Error' });
    }
    await opened.settled();
  });

  it('says which lists could not be read', async () => {
    const { opened, work, requests } = await shown();
    for (const read of [work, requests]) {
      read.flush(null, { status: 500, statusText: 'Server Error' });
    }
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await expect.element(view).toMatchTextContent('The work of this agent could not be read.');
    await expect
      .element(view)
      .toMatchTextContent('The release requests of this agent could not be read.');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('error', { kind: 'ERROR' });
  });

  /** Lets an exit's navigation finish; the page it left for is its own spec's (404s). */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
  }

  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it('open-agent-assigned-item open: an item opens its page', async () => {
    const { opened, held, view } = await answered();
    const [item] = held.entities;
    await view.getByRole('link', { name: item.title }).click();
    await leftFor(opened);
    expect(reached()).toEqual(['open-agent-assigned-item:open']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/work/detail/${item.qualifiedId}`,
    );
  });

  it('open-agent-assigned-item open: an item of another project opens in that project', async () => {
    const { opened, held, view } = await answered();
    const item = held.entities.find(
      (one: { projectSlug: string }) => one.projectSlug !== opened.project.slug,
    );
    await view.getByRole('link', { name: item.title }).click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${item.projectSlug}/work/detail/${item.qualifiedId}`,
    );
  });

  it('open-agent-release-request open: a request opens its page', async () => {
    const { opened, taken, view } = await answered();
    const [request] = taken.requests;
    await view.getByRole('link', { name: request.qualifiedId }).click();
    await leftFor(opened);
    expect(reached()).toEqual(['open-agent-release-request:open']);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${request.projectSlug}/releases/requests/${request.qualifiedId}`,
    );
  });
});
