import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords, visibleDataMarks } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../testing/browser/golden-master';
import { answerItemNeeds } from '../../../testing/browser/item-needs';
import { releaseRequestAnswer } from '../../../testing/browser/release-requests';
import {
  openRoute,
  provideAppRoute,
  type FrameReads,
  type OpenedRoute,
} from '../../../testing/browser/app-route';
import { shootShellMenus } from '../../../testing/browser/shell-menus';
import { shootWorkRefPreview } from '../../../testing/browser/work-ref-preview';

/**
 * Screenshots of the Agents page inside the shell (`openRoute`), with no project open. Its ACTIVE
 * agents (`ActiveAgents`, which the shell's agents menu shows too, so the frame's read answers
 * both) are qits-workspaces' "agents of two projects waiting": each waits on a release request of
 * the other project, for too long. Its slots are "workspaces of two projects". "a project with
 * agents needing attention" shows the other rows: a release request that is already FINALIZED, a
 * blocked item with no `@desk` answer, an idle agent, whose items' needs the rows read (`getWork`).
 *
 * The clock is pinned four minutes after the recordings' instants, so a wait reads "4m ago". The
 * event stream never connects. The lists and rows carry the data marks (qits-2141), which the first
 * test reads back (`visibleDataMarks`).
 *
 * A slot's row is a declared exit (`open-agents-slot` `slot`, epic qits-2000), shown by
 * `slots-and-agents` and followed once. The slot's page it leaves for is its own spec's: its reads
 * are answered with an error (`leftFor`). The agents' rows and statuses are patterns that declare
 * their own (`agent-row`, `agent-status`).
 */

const TWO_PROJECTS = 'agents of two projects waiting';
const SLOTS = 'workspaces of two projects';
const NEEDING_ATTENTION = 'a project with agents needing attention';
const SLOTS_URL = '/workspaces/api/workspaces';
const NOW = new Date('2026-01-01T00:04:00Z');

describe('AgentsPage (screenshots)', () => {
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

  /** The page, its ACTIVE agents answered as `agents` names. */
  async function render(agents: FrameReads['agents'] = TWO_PROJECTS, height = 900) {
    // As wide as the page was, plus the sidebar; tall enough for every row, as the shell shows
    // only what is in the viewport.
    await page.viewport(1140, height);
    return openRoute('/agents', { agents });
  }

  async function answerSlots(opened: OpenedRoute) {
    http.expectOne(SLOTS_URL).flush(await goldenMaster(SLOTS, 'listWorkspaces', 'qits-workspaces'));
    await opened.settled();
  }

  it.each(['slots-and-agents', 'workspace popover', 'shell menus'])(
    'lists the agents and the workspaces of all projects, with what each waits on (%s)',
    async (picture) => {
      const opened = await render();
      await answerSlots(opened);
      const { agents } = await goldenMaster(TWO_PROJECTS, 'listAgents', 'qits-workspaces');
      const view = page.elementLocator(opened.page);
      for (const agent of agents) {
        await expect
          .element(view.getByRole('link', { name: agent.entityId, exact: true }))
          .toHaveAttribute('href', `/agents/${agent.agentId}`);
      }
      // Each wait leads into the project of its request, which is not the agent's own.
      for (const [project, request] of [
        ['ledger', 'ledger-rr-7'],
        ['contract-qits', 'contract-qits-rr-369'],
      ]) {
        await expect
          .element(view.getByRole('link', { name: request }).first())
          .toHaveAttribute('href', `/releases/requests/${request}`);
      }
      for (const [label, id, project] of [
        ['ws-contract', 1, 'contract-qits'],
        ['ws-contract-2', 2, 'contract-second'],
      ] as const) {
        const slot = opened.page.querySelector<HTMLElement>(`li[data-qits-item="id=${id}"]`);
        expect(slot).not.toBeNull();
        const row = page.elementLocator(slot!);
        await expect
          .element(row.getByRole('button', { name: label, exact: true }))
          .toHaveAttribute('aria-expanded', 'false');
        await expect.element(row).toMatchTextContent(project);
        await expect.element(row).toMatchTextContent('1 active agent');
      }

      // The data marks (qits-2141): each list names its read, each row its record.
      const marks = visibleDataMarks(opened.page, document);
      const rows = (source: string, key: string) =>
        new Set(
          marks
            .filter((mark) => mark.source === source && mark.item?.startsWith(`${key}=`))
            .map((mark) => mark.item),
        );
      expect(rows('qits-workspaces-goservice#listAgents', 'agentId')).toEqual(
        new Set(agents.map((a: { agentId: string }) => `agentId=${a.agentId}`)),
      );
      expect(rows('qits-workspaces-goservice#listWorkspaces', 'id')).toEqual(
        new Set(['id=1', 'id=2']),
      );
      expect(marks).toContainEqual({
        source: 'qits-workspaces-goservice#listWorkspaces',
        item: 'id=1',
        field: 'workspaceId',
        derived: [],
      });

      if (picture === 'slots-and-agents') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('slots-and-agents', { kind: 'DATA' });
      }
      if (picture === 'workspace popover') {
        await userEvent.click(view.getByRole('button', { name: 'ws-contract', exact: true }));
        const region = view.getByRole('region', { name: 'Workspace ws-contract' });
        await expect.element(region).toBeVisible();
        await expect
          .element(region.getByRole('link', { name: 'ws-contract', exact: true }))
          .toHaveAttribute('href', '/workspaces/1');
        http.expectNone('/workspaces/api/workspaces/1');
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('slots-and-agents-workspace-popover', {
            kind: 'DATA',
            viewports: ['DESKTOP'],
            reason: "workspace popover widths are workspace-ref.browser.spec.ts's",
          });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'slots-and-agents');
      }
    },
  );

  it('opens a release request wait popover on the Agents page', async () => {
    const opened = await render();
    await answerSlots(opened);
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'ledger-rr-7', exact: true }).click();
    const recorded = await releaseRequestAnswer('awaitingApproval');
    await expect
      .poll(() =>
        http.match('/release/api/release-requests/ledger-rr-7').map((call) => call.flush(recorded)),
      )
      .toHaveLength(1);
    await opened.settled();
    await expect.element(view.getByRole('tooltip')).toMatchTextContent('awaiting approval');
    await expect.element(page.elementLocator(opened.frame)).toMatchScreenshot('rr-ref-open', {
      kind: 'DATA',
      viewports: ['DESKTOP'],
      reason: "the popover's widths are release-request-ref.browser.spec.ts's",
    });
  });

  it.each(['needing-attention', 'work-ref preview', 'shell menus'])(
    'shows which agents need a person, and why (%s)',
    async (picture) => {
      const opened = await render(NEEDING_ATTENTION, 1200);
      await answerSlots(opened);
      // The idle agents' items, for the needs they may wait on.
      expect(await answerItemNeeds(http)).toBeGreaterThan(0);
      await opened.settled();
      const view = page.elementLocator(opened.page);
      await expect.element(view).toMatchTextContent('Blocked 50 min by contract-person');
      await expect.element(view.getByRole('link', { name: 'Open item' })).toBeVisible();
      await expect.element(view.getByRole('link', { name: 'Prompt agent' }).first()).toBeVisible();
      await expect.element(view).not.toMatchTextContent('waiting on you');
      if (picture === 'needing-attention') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('needing-attention', { kind: 'DATA' });
      }
      if (picture === 'work-ref preview') {
        await shootWorkRefPreview(opened, 'needing-attention');
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'needing-attention');
      }
    },
  );

  it('opens a work item wait popover on the Agents page', async () => {
    const opened = await render(NEEDING_ATTENTION, 1200);
    await answerSlots(opened);
    expect(await answerItemNeeds(http)).toBeGreaterThan(0);
    await opened.settled();
    const view = page.elementLocator(opened.page);
    await view.getByRole('button', { name: 'contract-00000001-4', exact: true }).click();
    await commands.parkPointer();
    await expect
      .element(
        view.getByRole('tooltip').getByRole('link', { name: 'contract-00000001-4', exact: true }),
      )
      .toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('work-item-popover-open', {
        kind: 'DATA',
        viewports: ['DESKTOP'],
        reason: 'work-ref popover layout is covered in work-ref.browser.spec.ts',
      });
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

  it('open-agents-slot slot: a slot’s workspace popover opens the slot’s page with zero extra HTTP requests', async () => {
    const opened = await render();
    await answerSlots(opened);
    const view = page.elementLocator(opened.page);
    await userEvent.click(view.getByRole('button', { name: 'ws-contract', exact: true }));
    http.expectNone('/workspaces/api/workspaces/1');
    const region = view.getByRole('region', { name: 'Workspace ws-contract' });
    await expect.element(region).toBeVisible();
    await userEvent.click(region.getByRole('link', { name: 'ws-contract', exact: true }));
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-agents-slot:slot',
    ]);
    expect(TestBed.inject(Router).url).toBe(`/workspaces/1`);
  });

  it('open-system-targets open: Targets beside Workspaces opens the Targets page', async () => {
    const opened = await render();
    await answerSlots(opened);
    const view = page.elementLocator(opened.page);
    const targets = view.getByRole('link', { name: 'Targets', exact: true });
    await expect.element(targets).toHaveAttribute('href', '/system/targets');
    await targets.click();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-system-targets:open',
    ]);
    expect(TestBed.inject(Router).url).toBe('/system/targets');
  });

  it.each(['loading', 'error'])(
    'marks the page as loading, then as failed to load (%s)',
    async (picture) => {
      const opened = await render('unanswered');
      const view = page.elementLocator(opened.page);
      await expect.element(view.getByRole('img', { name: 'Loading' }).first()).toBeVisible();
      if (picture === 'loading') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('loading', { kind: 'PENDING' });
      }
      // The agents, which the page and the shell's agents menu show, and the slots: both fail.
      for (const read of http.match(`/workspaces/api/agents?state=ACTIVE`)) {
        read.flush(null, { status: 500, statusText: 'Server Error' });
      }
      http.expectOne(SLOTS_URL).flush(null, { status: 500, statusText: 'Server Error' });
      await opened.settled();
      await expect.element(view.getByRole('img', { name: 'Failed to load' }).first()).toBeVisible();
      if (picture === 'error') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('error', { kind: 'ERROR' });
      }
    },
  );
});
