import { Component, computed, inject } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { page, userEvent } from 'vitest/browser';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { SelectedWork } from '$core/work/selected-work';
import { BOARD_COLUMNS } from '$core/work/work-statuses';
import { Board } from '$ui/components/board/board';
import {
  follow,
  nodeOf,
  openRecordedWork,
  openWorkspaces,
  routedQualifiedId,
  WORK_LINK_TARGETS,
} from '../../../../testing/browser/recorded-work';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { ReorderList } from '$ui/components/reorder/reorder';
import { TicketCard } from './ticket-card';

/**
 * Screenshots of one ticket on the board, per case: alone on an empty board, 48rem wide. The
 * ticket is the node the app builds from qits-projects' golden masters (`recorded-work.ts`); each
 * case names its state and the ticket's qualified id in the recorded answer.
 *
 * Only READY_FOR_DEV, IMPLEMENTING, IMPLEMENTED and VERIFYING tickets are on the board; the
 * Backlog, Acceptance and Archive ones are in `ticket-list-item.browser.spec.ts`. A REFINED ticket
 * waits on the Schedule tab, so the recorded tickets of every type (all REFINED) are not on it.
 *
 * Its links are declared exits (epic qits-2000), each followed once: the card's title
 * (`open-ticket-card` `open`) and its Workspace bubble (`app-workspace-link`'s `open-item-workspace`
 * `open`), which the `workspace` screenshot shows.
 */
@Component({
  imports: [Board, TicketCard],
  // The list the board's items are in (qits-753).
  hostDirectives: [ReorderList],
  host: { class: 'block w-[48rem] p-4' },
  template: `
    <ui-board [columns]="columns" gutter>
      @if (node(); as node) {
        <app-ticket-card [node]="node" />
      }
    </ui-board>
  `,
})
class OneTicket {
  readonly columns = BOARD_COLUMNS.map((c) => ({ label: c.label, body: c.body, header: c.header }));
  private readonly work = inject(SelectedWork);
  private readonly qualifiedId = routedQualifiedId();
  /**
   * The ticket as the board places it. Nobody holds most of the recorded ones, so the app has those
   * on the Schedule tab (qits-5519): they are drawn here in their status' column all the same.
   */
  readonly node = computed(() => {
    const graph = this.work.graph();
    const held = nodeOf(graph.tree('board'), this.qualifiedId);
    const free = nodeOf(graph.tree('schedule'), this.qualifiedId);
    return (
      held ??
      (free && { ...free, column: BOARD_COLUMNS.findIndex((c) => c.status === free.entry.status) })
    );
  });
}

const EVERY_STATUS = 'a project with work in every status';
/**
 * A READY_FOR_DEV ticket needing another ticket at VERIFIED, not met (epic qits-1899; recorded by
 * qits-projects from 2026.1106.140436 on).
 */
const NEEDS = 'a ticket that needs another';

/** One case: the screenshot's name, the state, the ticket's qualified id and its title. */
type Case = readonly [name: string, state: string, qualifiedId: string, title: string];

describe('TicketCard (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          ...WORK_LINK_TARGETS,
          { path: 'projects/:slug/:view/:qualifiedId', component: OneTicket },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(workspacesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function shown(state: string, qualifiedId: string, title: string) {
    const { element } = await openRecordedWork(http, 'board', qualifiedId, state);
    const locator = page.elementLocator(element);
    await expect.element(locator).toMatchTextContent(title);
    return { element, locator };
  }

  it.each<Case>([
    ['ready-for-dev', EVERY_STATUS, 'contract-00000001-6', 'Ready for dev ticket'],
    ['implementing', EVERY_STATUS, 'contract-00000001-8', 'Implementing ticket'],
    ['implemented', EVERY_STATUS, 'contract-00000001-10', 'Implemented ticket'],
    ['verifying', EVERY_STATUS, 'contract-00000001-12', 'Verifying ticket'],
  ])('%s', async (name, state, qualifiedId, title) => {
    const { locator } = await shown(state, qualifiedId, title);
    await expect.element(locator).toMatchScreenshot(name, { kind: 'DATA' });
  });

  // Its "needs" badge (epic qits-1899): one need not met.
  it('needs', async () => {
    const { locator } = await shown(NEEDS, 'contract-00000001-2', 'Render work ids in the list');
    await expect.element(locator.getByText('needs 1')).toBeVisible();
    await expect.element(locator).toMatchScreenshot('needs', { kind: 'DATA' });
  });

  // The open workspaces of qits-workspaces' "a project with workspaces bound to work items": the bug
  // ticket of the "… in detail" seed has an ACTIVE one. (Its improvement ticket, which has none, is
  // REFINED and so not on the board; the cards above, drawn without workspaces, show no link.)
  /** The bug ticket of "a bug ticket in detail", with its ACTIVE workspace's link shown. */
  async function withWorkspace() {
    // The ticket's number comes from the recording, which renumbers it.
    const work = await goldenMaster('a bug ticket in detail', 'listProjectWork');
    const qualifiedId = work.entities.find(
      (e: { title: string }) => e.title === 'Invoice totals are off by one cent',
    ).qualifiedId;
    const { element, harness } = await openRecordedWork(
      http,
      'board',
      qualifiedId,
      'a bug ticket in detail',
    );
    await openWorkspaces(http, harness);
    return { qualifiedId, locator: page.elementLocator(element) };
  }

  it('workspace', async () => {
    const { qualifiedId, locator } = await withWorkspace();
    await expect.element(locator).toMatchTextContent('Invoice totals are off');
    const link = locator.getByRole('link', { name: 'Workspace', exact: true });
    await expect
      .element(link)
      .toHaveAttribute('href', `/projects/contract-00000001/work/detail/${qualifiedId}/agent`);
    await expect.element(locator).toMatchScreenshot('workspace', { kind: 'DATA' });
  });

  it('lists its unmet needs on hover', async () => {
    const { element, locator } = await shown(
      NEEDS,
      'contract-00000001-2',
      'Render work ids in the list',
    );
    // The tooltip hangs below the card; the host grows so the screenshot holds it.
    element.style.paddingBottom = '6rem';
    await userEvent.hover(locator.getByText('needs 1'));
    const tooltip = locator.getByRole('tooltip');
    await expect.element(tooltip).toBeVisible();
    await expect
      .element(tooltip)
      .toMatchTextContent('contract-00000001-1 at VERIFIED (now REFINED)');
    await expect.element(locator).toMatchScreenshot('needs-tooltip', { kind: 'DATA' });
  });

  it('open-ticket-card open: the title opens the ticket’s page', async () => {
    await shown(EVERY_STATUS, 'contract-00000001-6', 'Ready for dev ticket');
    const { url, reached } = await follow(page.getByRole('link', { name: 'Ready for dev ticket' }));
    expect(url).toBe('/projects/contract-00000001/work/detail/contract-00000001-6');
    expect(reached).toEqual(['open-ticket-card:open']);
  });

  it('open-item-workspace open: the Workspace bubble leads to the ticket’s agent', async () => {
    const { qualifiedId, locator } = await withWorkspace();
    const { url, reached } = await follow(
      locator.getByRole('link', { name: 'Workspace', exact: true }),
    );
    expect(url).toBe(`/projects/contract-00000001/work/detail/${qualifiedId}/agent`);
    expect(reached).toEqual(['open-item-workspace:open']);
  });
});
