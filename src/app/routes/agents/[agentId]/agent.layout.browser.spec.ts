import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { workLink } from '$core/work/work-briefs';
import { EVENT_SOURCE } from '$core/events/domain-events';
import { WEB_SOCKET } from '$core/platform/web-socket';
import { provideTestPlatformOrigins } from '../../../../testing/platform-origins';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { answerItemNeeds } from '../../../../testing/browser/item-needs';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';

/**
 * Screenshots of an agent's page inside the shell (`openRoute`), at the agent's bare URL: its
 * Overview tab, whose lists are `agent-overview.page.browser.spec.ts`'s. The project is qits-projects' recording ("a project exists");
 * the agent is qits-workspaces' `getAgent` of "an agent with a saved prompt draft" (the bug
 * ticket's agent, slot 1), the ACTIVE agents (the same read as the shell's agents menu)
 * the same agent as "an agent whose workspace
 * is starting" lists it (no waits or attention: this agent is not among "a project with agents
 * needing attention"'s, which records a different fixture agent for the same ticket), and its slot
 * that state's: a container coming up while a start is live. The start's log stream opens but sends
 * nothing here: the log's segments are `ui-segment-log`'s own screenshots.
 *
 * Its Discard is refused as qits-workspaces' "an agent with leftover work" refuses it (409
 * `AGENT_HAS_LEFTOVER_WORK`, the same agent), and the page offers to discard it anyway.
 *
 * The clock is pinned four minutes after the recordings' instants. The event stream never connects.
 *
 * Its links are declared exits (epic qits-2000), shown by `starting` and each followed once: the
 * item (`open-work-ref:opened` via `<qits-work-ref lazy>`), the slot (`open-agent-workspace` `open`) and the tabs
 * (`switch-agent-tab` `overview`, `chat`, `files`, `terminal`). The page each leaves for is its own spec's:
 * its reads are answered with an error (`leftFor`), and the Terminal tab's socket never opens.
 */

const ITEM = 'contract-00000001-9';
const AGENT = 'an agent with a saved prompt draft';
const WORKING = 'an agent working on a ticket';
const STARTING = 'an agent whose workspace is starting';
const LEFTOVER = 'an agent with leftover work';
const NOW = new Date('2026-01-01T00:04:00Z');

/** Items of two projects, one of them done. */
const HELD = 'work of two projects that one agent holds';
const TAKES_PART = 'release requests of two projects an agent takes part in';

/** The layout's own element: the routed page is a tab's, the Overview at the bare address. */
function layoutOf(opened: OpenedRoute): HTMLElement {
  const layout = opened.frame.querySelector<HTMLElement>('app-agent-layout');
  if (!layout) throw new Error('no agent layout rendered');
  return layout;
}

describe('AgentLayout (screenshots)', () => {
  let http: HttpTestingController;
  let streams: string[];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    streams = [];
    TestBed.configureTestingModule({
      providers: [
        provideAppRoute(),
        workLink,
        provideTestPlatformOrigins({ workspaces: 'https://workspaces.test' }),
        {
          provide: EVENT_SOURCE,
          useValue: (url: string) => {
            streams.push(url);
            return { onmessage: null, onerror: null, readyState: 0, close: () => {} };
          },
        },
        // The Terminal tab's socket, once a tab exit opens it: it never opens.
        {
          provide: WEB_SOCKET,
          useValue: () => ({
            onopen: null,
            onmessage: null,
            onclose: null,
            onerror: null,
            readyState: 0,
            send: () => {},
            close: () => {},
          }),
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    vi.useRealTimers();
    await page.viewport(800, 600);
  });

  /** Opens the agent's page and answers the agent, the ACTIVE agents as `agents` names. */
  async function render(agents = STARTING) {
    // As wide as the page was, plus the sidebar.
    await page.viewport(1140, 900);
    const agent = await goldenMaster(AGENT, 'getAgent', 'qits-workspaces');
    const opened = await openRoute(`/agents/${agent.agentId}`, {
      agents,
    });
    return { opened, agent };
  }

  /** Answers the agent's read with `body`, then the Overview's own two (qits-5254). */
  async function answerAgent(opened: OpenedRoute, agentId: string, body: object) {
    http.expectOne(`/workspaces/api/agents/${agentId}`).flush(body);
    await opened.settled();
    await answerItemNeeds(http);
    await opened.settled();
    http
      .expectOne(`/projects/api/work?assigneeId=${agentId}`)
      .flush(await goldenMaster(HELD, 'listWork'));
    http
      .expectOne(`/release/api/release-requests?state=all&agent=${agentId}&limit=21`)
      .flush(await goldenMaster(TAKES_PART, 'listReleaseRequests', 'qits-release'));
    await opened.settled();
  }

  /**
   * Answers the start running against the agent's slot, asked of the agent
   * (`getAgentActiveProcess`, epic qits-1667). qits-workspaces records it only with no start
   * running; a live start is recorded for the slot's own lookup (the same `{ technicalProcessId }`,
   * which the slot page's pact binds), so this is that answer.
   */
  async function answerStart(opened: OpenedRoute, agentId: string) {
    const process = await goldenMaster(STARTING, 'getWorkspaceActiveProcess', 'qits-workspaces');
    http.expectOne(`/workspaces/api/agents/${agentId}/active-process`).flush(process);
    await opened.settled();
    return process;
  }

  it('shows the agent, its item, its workspace and its slot coming up', async () => {
    const { opened, agent } = await render();
    const { project } = opened;
    await answerAgent(opened, agent.agentId, agent);
    const slot = agent.workspaceRowId;
    const process = await answerStart(opened, agent.agentId);
    const view = page.elementLocator(layoutOf(opened));
    await expect.element(view.getByRole('heading', { name: `Agent ${ITEM}` })).toBeVisible();
    await expect.element(view.getByRole('button', { name: ITEM })).toBeVisible();
    await expect.element(view).not.toMatchTextContent('waiting on you');
    await expect
      .element(view.getByRole('button', { name: `ws-${slot}`, exact: true }))
      .toHaveAttribute('aria-expanded', 'false');
    await expect.element(view.getByRole('region', { name: 'Starting' })).toBeVisible();
    // The start's log, beside the app's one domain-event stream (which the item's needs follow,
    // qits-2494).
    expect(streams.filter((url) => !url.startsWith('/events/api/stream'))).toEqual([
      `https://workspaces.test/workspaces/api/technical-processes/${process.technicalProcessId}/events`,
    ]);
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('starting', { kind: 'DATA' });
  });

  /**
   * Lets the navigation an exit started finish, and answers every read the page it left for makes
   * with a 404 (an error answer is only a status): that page is its own spec's (`idle()`, not
   * `settled()`, qits-2056). Answers in rounds, until a round leaves nothing open.
   */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
  }

  /** The outcomes the test reached, as their marks name them. */
  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it('open-work-ref opened: the agent’s item opens the item’s page', async () => {
    const { opened, agent } = await render();
    await answerAgent(opened, agent.agentId, agent);
    await answerStart(opened, agent.agentId);
    const view = page.elementLocator(layoutOf(opened));
    await view.getByRole('button', { name: ITEM }).click();
    await commands.parkPointer();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('work-item-popover-open', {
        kind: 'DATA',
        viewports: ['DESKTOP'],
        reason: 'work-ref popover layout is covered in work-ref.browser.spec.ts',
      });
    await view.getByRole('tooltip').getByRole('link', { name: ITEM }).click();
    await leftFor(opened);
    expect(reached()).toEqual(['open-work-ref:opened']);
    expect(TestBed.inject(Router).url).toBe(`/work/detail/${ITEM}`);
  });

  it('open-agent-workspace open: the agent’s workspace popover opens and leads to the slot’s page', async () => {
    const { opened, agent } = await render();
    await answerAgent(opened, agent.agentId, agent);
    await answerStart(opened, agent.agentId);
    const slot = agent.workspaceRowId;
    const view = page.elementLocator(layoutOf(opened));
    await userEvent.click(view.getByRole('button', { name: `ws-${slot}`, exact: true }));
    http
      .expectOne(`/workspaces/api/workspaces/${slot}`)
      .flush(await goldenMaster(STARTING, 'getWorkspace', 'qits-workspaces'));
    await opened.settled();
    const region = view.getByRole('region', { name: 'Workspace ws-contract' });
    await expect.element(region).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('starting-workspace-popover', {
        kind: 'DATA',
        viewports: ['DESKTOP'],
        reason: "workspace popover widths are workspace-ref.browser.spec.ts's",
      });
    await userEvent.click(region.getByRole('link', { name: 'ws-contract', exact: true }));
    await leftFor(opened);
    expect(reached()).toEqual(['open-agent-workspace:open']);
    expect(TestBed.inject(Router).url).toBe(`/workspaces/${slot}`);
  });

  it.each([
    ['chat', 'Chat'],
    ['files', 'Files'],
    ['terminal', 'Terminal'],
  ])('switch-agent-tab %s: the %s tab opens', async (segment, label) => {
    const { opened, agent } = await render();
    await answerAgent(opened, agent.agentId, agent);
    await answerStart(opened, agent.agentId);
    const tab = page
      .elementLocator(layoutOf(opened))
      .getByRole('navigation', { name: 'Agent' })
      .getByRole('link', { name: label });
    await tab.click();
    await leftFor(opened);
    expect(reached()).toEqual([`switch-agent-tab:${segment}`]);
    expect(TestBed.inject(Router).url).toBe(`/agents/${agent.agentId}/${segment}`);
    await expect.element(tab).toHaveAttribute('aria-current', 'page');
  });

  it('switch-agent-tab overview: the Overview tab opens', async () => {
    const { opened, agent } = await render();
    await answerAgent(opened, agent.agentId, agent);
    await answerStart(opened, agent.agentId);
    const tabs = page.elementLocator(layoutOf(opened)).getByRole('navigation', { name: 'Agent' });
    await tabs.getByRole('link', { name: 'Files' }).click();
    await leftFor(opened);
    await tabs.getByRole('link', { name: 'Overview' }).click();
    await leftFor(opened);
    expect(reached()).toEqual(['switch-agent-tab:files', 'switch-agent-tab:overview']);
    expect(TestBed.inject(Router).url).toBe(`/agents/${agent.agentId}`);
  });

  it('pins and unpins the agent’s harness', async () => {
    const { opened, agent } = await render();
    await answerAgent(opened, agent.agentId, agent);
    await answerStart(opened, agent.agentId);
    const view = page.elementLocator(layoutOf(opened));
    await expect.element(view.getByRole('button', { name: 'Pin harness' })).toBeVisible();
    await expect.element(view).not.toMatchTextContent('harness pinned');

    await view.getByRole('button', { name: 'Pin harness' }).click();
    await opened.settled();
    const pinned = await goldenMaster(WORKING, 'setAgentHarnessPin', 'qits-workspaces');
    const pinRequest = http.expectOne(`/workspaces/api/agents/${agent.agentId}/harness-pin`);
    expect(pinRequest.request.method).toBe('PUT');
    expect(pinRequest.request.body).toEqual({ pinned: true });
    pinRequest.flush(pinned);
    await opened.settled();
    http.expectOne(`/workspaces/api/agents/${agent.agentId}`).flush(pinned);
    await opened.settled();
    await answerStart(opened, agent.agentId);

    await expect.element(view).toMatchTextContent('harness pinned');
    await expect.element(view.getByRole('button', { name: 'Unpin harness' })).toBeVisible();
    (document.activeElement as HTMLElement | null)?.blur();
    await commands.parkPointer();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('harness-pinned', { kind: 'DATA' });

    await view.getByRole('button', { name: 'Unpin harness' }).click();
    await opened.settled();
    const unpinned = await goldenMaster(AGENT, 'getAgent', 'qits-workspaces');
    const unpinRequest = http.expectOne(`/workspaces/api/agents/${agent.agentId}/harness-pin`);
    expect(unpinRequest.request.method).toBe('PUT');
    expect(unpinRequest.request.body).toEqual({ pinned: false });
    unpinRequest.flush(unpinned);
    await opened.settled();
    http.expectOne(`/workspaces/api/agents/${agent.agentId}`).flush(unpinned);
    await opened.settled();
    await answerStart(opened, agent.agentId);

    await expect.element(view.getByRole('button', { name: 'Pin harness' })).toBeVisible();
    await expect.element(view).not.toMatchTextContent('harness pinned');
  });

  it('shows an alert when pinning the harness fails', async () => {
    const { opened, agent } = await render();
    await answerAgent(opened, agent.agentId, agent);
    await answerStart(opened, agent.agentId);
    const view = page.elementLocator(layoutOf(opened));
    await view.getByRole('button', { name: 'Pin harness' }).click();
    await opened.settled();
    http
      .expectOne(`/workspaces/api/agents/${agent.agentId}/harness-pin`)
      .flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
    await expect
      .element(view.getByRole('alert'))
      .toHaveTextContent('The agent’s harness was not pinned — 500.');
    await expect.element(view.getByRole('button', { name: 'Pin harness' })).toBeEnabled();
  });

  it('shows a refused discard in the service’s words, and offers force', async () => {
    const { opened, agent } = await render();
    await answerAgent(opened, agent.agentId, agent);
    await answerStart(opened, agent.agentId);
    const view = page.elementLocator(layoutOf(opened));
    await view.getByRole('button', { name: 'Discard', exact: true }).click();
    opened.harness.fixture.detectChanges();
    await view.getByRole('button', { name: 'Confirm discard?' }).click();
    await opened.settled();
    const refusal = await goldenMaster(LEFTOVER, 'discardAgent', 'qits-workspaces');
    const request = http.expectOne(`/workspaces/api/agents/${agent.agentId}/discard`);
    expect(request.request.body).toEqual({ force: false });
    request.flush(refusal, { status: 409, statusText: 'Conflict' });
    await opened.settled();
    await expect.element(view).toMatchTextContent(refusal.message);
    await expect.element(view.getByRole('button', { name: 'Discard anyway' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('discard-refused', { kind: 'ERROR' });
  });

  it('marks the agent as failed to load', async () => {
    const { opened, agent } = await render('unanswered');
    // An error answer is a status only: the read fails, and the page says so.
    http
      .expectOne(`/workspaces/api/agents/${agent.agentId}`)
      .flush(null, { status: 500, statusText: 'Server Error' });
    // The layout's read of the ACTIVE agents and the shell's agents menu's: both fail.
    const active = `/workspaces/api/agents?state=ACTIVE`;
    for (const read of http.match(active)) {
      read.flush(null, { status: 500, statusText: 'Server Error' });
    }
    await opened.settled();
    const view = page.elementLocator(layoutOf(opened));
    await expect.element(view.getByRole('img', { name: 'Failed to load' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('error', { kind: 'ERROR' });
  });
});
