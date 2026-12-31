import { Component, computed, inject } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { commands, page, userEvent } from 'vitest/browser';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { SelectedWork } from '$core/work/selected-work';
import { BOARD_COLUMNS } from '$core/work/work-statuses';
import { Board } from '$ui/components/board/board';
import {
  assignDevEpics,
  nodeOf,
  openRecordedWork,
  follow,
  openWorkspaces,
  routedQualifiedId,
  WORK_LINK_TARGETS,
} from '../../../../testing/browser/recorded-work';
import { ReorderList } from '$ui/components/reorder/reorder';
import { EpicCard } from './epic-card';

/**
 * Screenshots of one epic on the board, with its features and tasks, per case: alone on an empty
 * board, 48rem wide. The epic is the node the app builds from qits-projects' golden masters
 * (`recorded-work.ts`); each case names its state and the epic's qualified id in the recorded
 * answer.
 *
 * Only REFINED, IMPLEMENTING, IMPLEMENTED and VERIFYING epics are on the board; the Backlog,
 * Acceptance and Archive ones are in `epic-list-item.browser.spec.ts`.
 *
 * Its links are declared exits (`open-epic-card`, epic qits-2000), each followed once on the nested
 * epic: the epic's title and id (`epic`), a feature's title (`feature`) and a task's card (`task`),
 * all shown by `features-mixed-expanded`.
 */
@Component({
  imports: [Board, EpicCard],
  // The list the board's items are in (qits-753).
  hostDirectives: [ReorderList],
  host: { class: 'block w-[48rem] p-4' },
  template: `
    <ui-board [columns]="columns" gutter>
      @if (node(); as node) {
        <app-epic-card [node]="node" />
      }
    </ui-board>
  `,
})
class OneEpic {
  readonly columns = BOARD_COLUMNS.map((c) => ({ label: c.label, body: c.body, header: c.header }));
  private readonly work = inject(SelectedWork);
  private readonly qualifiedId = routedQualifiedId();
  readonly node = computed(() => nodeOf(this.work.graph().tree('board'), this.qualifiedId));
}

const EVERY_STATUS = 'a project with work in every status';
/** Two features, one with two tasks (one implemented), one with an open task. */
const NESTED = 'an epic with features and tasks';
/** One feature with a task in each status: two of them (VERIFIED, DONE) past the board. */
const EVERY_TASK_STATUS = 'an epic with tasks in every status';
/** Two features: one whose three tasks are all VERIFIED (no cards left), one with open tasks. */
const ALL_VERIFIED = 'an epic with a feature whose tasks are all verified';

/** One case: the screenshot's name, the state, the epic's qualified id and its title. */
type Case = readonly [name: string, state: string, qualifiedId: string, title: string];

describe('EpicCard (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          ...WORK_LINK_TARGETS,
          { path: 'work/:view/:qualifiedId', component: OneEpic },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        provideHeyApiClient(workspacesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  async function shown(state: string, qualifiedId: string, title: string) {
    const { element, harness } = await openRecordedWork(
      http,
      'board',
      qualifiedId,
      state,
      assignDevEpics,
    );
    const locator = page.elementLocator(element);
    await expect.element(locator).toMatchTextContent(title);
    return { element, locator, harness };
  }

  /** Clicks the lane's expand button and waits for the redraw. */
  async function toggle(element: HTMLElement, harness: { fixture: { detectChanges(): void } }) {
    await userEvent.click(element.querySelector('ui-expand-button button') as HTMLElement);
    harness.fixture.detectChanges();
    // Park the pointer: the button's hover colour stays out of the screenshot.
    await commands.parkPointer();
  }

  /**
   * The collapsed lane's tiles, each as what a screen reader reads and the header of the column it
   * sits under (`gutter` for the right gutter).
   */
  function tiles(element: HTMLElement): [string, string][] {
    const headers = [...element.querySelectorAll('ui-board > div:first-child > div')];
    return [...element.querySelectorAll('ui-board-count')].map((tile) => {
      const box = tile.getBoundingClientRect();
      const middle = box.left + box.width / 2;
      const header = headers.find((h) => {
        const column = h.getBoundingClientRect();
        return middle > column.left && middle < column.right;
      });
      const name = header?.textContent?.replace(/\d+/g, '').trim() || 'gutter';
      return [tile.querySelector('.sr-only')!.textContent!.trim(), name];
    });
  }

  it.each<Case>([
    ['ready-for-dev', EVERY_STATUS, 'contract-00000001-5', 'Ready for dev epic'],
    ['implementing', EVERY_STATUS, 'contract-00000001-7', 'Implementing epic'],
    ['implemented', EVERY_STATUS, 'contract-00000001-9', 'Implemented epic'],
    ['verifying', EVERY_STATUS, 'contract-00000001-11', 'Verifying epic'],
  ])('%s', async (name, state, qualifiedId, title) => {
    const { locator } = await shown(state, qualifiedId, title);
    await expect.element(locator).toMatchScreenshot(name, { kind: 'DATA' });
  });

  it('a started feature and task: both in Implementing', async () => {
    const { element, locator } = await shown(EVERY_STATUS, 'contract-00000001-19', 'Started epic');
    await expect.element(locator).toMatchTextContent('Started feature');
    await expect.element(locator).toMatchTextContent('Started task');
    // The task's card sits under the Implementing header.
    const task = [...element.querySelectorAll('ui-board-card')].find((card) =>
      card.textContent?.includes('Started task'),
    )!;
    const header = [...element.querySelectorAll('ui-board > div:first-child > div')].find((h) =>
      h.textContent?.includes('Implementing'),
    )!;
    const card = task.getBoundingClientRect();
    const column = header.getBoundingClientRect();
    const middle = card.left + card.width / 2;
    expect(middle).toBeGreaterThan(column.left);
    expect(middle).toBeLessThan(column.right);
    await expect.element(locator).toMatchScreenshot('implementing-feature-task', { kind: 'DATA' });
  });

  it('several features with their tasks, in a mixed state: expanded, then collapsed', async () => {
    const { element, locator, harness } = await shown(NESTED, 'contract-00000001-1', 'Nested epic');
    await expect.element(locator).toMatchTextContent('Shipped feature');
    await expect.element(locator).toMatchTextContent('Open feature');
    await expect.element(locator).toMatchTextContent('First shipped task');
    await expect.element(locator).toMatchScreenshot('features-mixed-expanded', { kind: 'DATA' });
    await toggle(element, harness);
    // Two open tasks in Ready for Dev, one implemented: a tile in each of those columns, none
    // elsewhere.
    expect(tiles(element)).toEqual([
      ['2 ready for dev', 'Ready for Dev'],
      ['1 implemented', 'Implemented'],
    ]);
    await expect.element(locator).toMatchScreenshot('features-mixed-collapsed', { kind: 'DATA' });
  });

  it('collapsed with one started task: a single tile, in Implementing', async () => {
    const { element, locator, harness } = await shown(
      EVERY_STATUS,
      'contract-00000001-19',
      'Started epic',
    );
    await toggle(element, harness);
    expect(tiles(element)).toEqual([['1 implementing', 'Implementing']]);
    await expect.element(locator).toMatchScreenshot('implementing-collapsed', { kind: 'DATA' });
  });

  it('collapsed without tasks: "No tasks", no tiles', async () => {
    const { element, locator, harness } = await shown(
      EVERY_STATUS,
      'contract-00000001-11',
      'Verifying epic',
    );
    await toggle(element, harness);
    expect(tiles(element)).toEqual([]);
    await expect.element(locator).toMatchTextContent('No tasks');
    await expect.element(locator).toMatchScreenshot('verifying-collapsed', { kind: 'DATA' });
  });

  it('a feature with tasks past the board: a tile at the bottom of its row’s gutter, on the title bar’s line', async () => {
    const { element, locator } = await shown(
      EVERY_TASK_STATUS,
      'contract-00000001-1',
      'Epic in flight',
    );
    // The board's four tasks are cards (READY_FOR_DEV to VERIFYING; the REPORTED and the REFINED
    // one are not on the board); the verified and the done one are counted in the tile.
    expect(element.querySelectorAll('ui-board-card')).toHaveLength(4);
    await expect.element(locator).not.toMatchTextContent('Verified task');
    const row = element.querySelector('ui-board-row')!;
    const tile = row.querySelector('ui-board-count')!;
    expect(tile.querySelector('.sr-only')?.textContent?.trim()).toBe('2 verified');
    const id = row.querySelector('[row-id]')!.getBoundingClientRect();
    const bar = row.querySelector('[row-footer]')!.parentElement!.getBoundingClientRect();
    expect(tile.getBoundingClientRect().top).toBeGreaterThanOrEqual(id.bottom);
    expect(Math.round(tile.getBoundingClientRect().bottom)).toBe(Math.round(bar.bottom));
    await expect.element(locator).toMatchScreenshot('feature-verified-tasks', { kind: 'DATA' });
  });

  it('a feature whose tasks are all verified: no cards, its tile and its whole id', async () => {
    const { element, locator } = await shown(ALL_VERIFIED, 'contract-00000001-1', 'Epic in flight');
    const [verified, open] = Array.from(element.querySelectorAll('ui-board-row'));
    expect(verified.querySelectorAll('ui-board-card')).toHaveLength(0);
    // The open feature's REFINED task waits on the Schedule tab: only its IMPLEMENTING one is a card.
    expect(open.querySelectorAll('ui-board-card')).toHaveLength(1);
    const tile = verified.querySelector('ui-board-count')!;
    expect(tile.querySelector('.sr-only')?.textContent?.trim()).toBe('3 verified');
    expect(open.querySelector('ui-board-count')).toBeNull();
    const row = verified.getBoundingClientRect();
    const id = verified.querySelector('[row-id]')!.getBoundingClientRect();
    expect(id.top).toBeGreaterThan(row.top);
    expect(id.bottom).toBeLessThanOrEqual(tile.getBoundingClientRect().top);
    await expect.element(locator).toMatchScreenshot('feature-all-verified', { kind: 'DATA' });
  });

  it('with workspaces: a tag in the lane, at a feature’s title, a bubble on a task', async () => {
    await page.viewport(800, 800);
    // qits-workspaces' "a project with workspaces bound to work items" shares the "… in detail"
    // seed: the epic, its PDF feature and the CSV task "Download button …" have an ACTIVE one.
    const { element, locator, harness } = await shown(
      'an epic in detail',
      'contract-00000001-1',
      'Export invoices for the accountants',
    );
    await openWorkspaces(http, harness);
    const shownLinks = () =>
      [...element.querySelectorAll('app-workspace-link:not(.hidden) a')].map((a) =>
        // `/work/detail/<qualified id>/agent`: the item's id.
        a.getAttribute('href')?.split('/').at(-2),
      );
    // In the order drawn: the lane's tag, the CSV task's bubble, then the PDF feature's title line.
    expect(shownLinks()).toEqual([
      'contract-00000001-1',
      'contract-00000001-4',
      'contract-00000001-5',
    ]);
    const feature = [...element.querySelectorAll('ui-board-row')].find((row) =>
      row.textContent?.includes('PDF export'),
    )!;
    // At the right end of the title's bar (its padding is 0.5rem), on the title's line.
    const title = feature.querySelector('[row-footer]')!;
    const bar = title.parentElement!.getBoundingClientRect();
    const tag = feature
      .querySelector('app-workspace-link[row-footer-end]')!
      .getBoundingClientRect();
    expect(Math.round(bar.right - tag.right)).toBe(8);
    expect(Math.abs(tag.top - title.getBoundingClientRect().top)).toBeLessThan(4);
    await expect.element(locator).toMatchScreenshot('workspaces', { kind: 'DATA' });
  });

  it.each([
    ['open-epic-card:epic', 'Nested epic', 'contract-00000001-1', false],
    // The id up the gutter lies under the title's stretched link: reached from the keyboard.
    ['open-epic-card:epic', 'contract-00000001-1', 'contract-00000001-1', true],
    ['open-epic-card:feature', 'Shipped feature', 'contract-00000001-2', false],
    ['open-epic-card:task', 'First shipped task', 'contract-00000001-3', false],
  ])('%s: the link “%s” opens its item’s page', async (outcome, name, qualifiedId, keyboard) => {
    await shown(NESTED, 'contract-00000001-1', 'Nested epic');
    const link = page.getByRole('link', { name, exact: true });
    const { url, reached } = await follow(link, { keyboard });
    expect(url).toBe(`/work/detail/${qualifiedId}`);
    expect(reached).toEqual([outcome]);
  });
});
