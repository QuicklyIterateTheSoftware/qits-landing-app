import { Component, computed, inject } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HIGHLIGHT_FADES } from '$ui/components/highlight/highlight';
import { page, userEvent } from 'vitest/browser';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { SelectedWork } from '$core/work/selected-work';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { assignDevEpics, openRecordedWork } from '../../../../testing/browser/recorded-work';
import { KanbanBoard } from './kanban-board';

/**
 * Screenshots of the whole Work board, 48rem wide. The work is what the app builds from
 * qits-projects' golden masters (`recorded-work.ts`), from the case's state. (Finishing is in
 * the Acceptance list: `work-list.browser.spec.ts`.)
 */
@Component({
  imports: [KanbanBoard],
  host: { class: 'block w-[48rem] p-4' },
  template: `<app-kanban-board [tree]="tree()" />`,
})
class WholeBoard {
  private readonly work = inject(SelectedWork);
  readonly tree = computed(() => this.work.graph().tree('board'));
}

const EVERY_STATUS = 'a project with work in every status';
const NESTED = 'an epic with features and tasks';
const RANKED = 'three reported tickets, one with a priority';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('KanbanBoard (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    // Tall enough for the whole board: a screenshot shows only the viewport.
    await page.viewport(800, 1200);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'work/:view/:qualifiedId', component: WholeBoard }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
        // The selection highlight stays at full strength for its screenshot.
        { provide: HIGHLIGHT_FADES, useValue: false },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    // Back to the configured viewport, so the next spec file renders as it always does.
    await page.viewport(800, 600);
  });

  async function shown(state: string) {
    const { element, harness } = await openRecordedWork(
      http,
      'board',
      'all',
      state,
      assignDevEpics,
    );
    return { element, locator: page.elementLocator(element), harness };
  }

  it('a board with work in every status: Ready for Dev, Implementing, Implemented, Verifying', async () => {
    const { element, locator } = await shown(EVERY_STATUS);
    // The column headers, left to right, each with its count: an epic per status, plus a second implementing epic with its started feature and task.
    const headers = [...element.querySelectorAll('ui-board > div:first-child > div')]
      .map((h) => h.textContent?.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    expect(headers).toEqual(['Ready for Dev 1', 'Implementing 4', 'Implemented 1', 'Verifying 1']);
    for (const title of [
      'Ready for dev epic',
      'Implementing epic',
      'Implemented epic',
      'Verifying epic',
      // An implementing epic with a started feature and task, both in Implementing.
      'Started epic',
      'Started feature',
      'Started task',
    ]) {
      await expect.element(locator).toMatchTextContent(title);
    }
    // Nobody holds the recorded tickets: they wait on the Schedule tab (qits-5519).
    await expect.element(locator).not.toMatchTextContent('Implementing ticket');
    // Nor Backlog, Schedule, Acceptance nor Archive work on the board.
    await expect.element(locator).not.toMatchTextContent('Reported ticket');
    await expect.element(locator).not.toMatchTextContent('Refined ticket');
    await expect.element(locator).not.toMatchTextContent('Verified ticket');
    await expect.element(locator).not.toMatchTextContent('Done ticket');
    await expect.element(locator).toMatchScreenshot('every-status', { kind: 'DATA' });
  });

  it('a board with an epic’s features and tasks', async () => {
    const { locator } = await shown(NESTED);
    await expect.element(locator).toMatchTextContent('Open task');
    await expect.element(locator).toMatchScreenshot('nested', { kind: 'DATA' });
  });

  /**
   * Changes the text selection and announces it. The browser's own `selectionchange` does not come
   * when the test page lacks focus (as in CI), so the test sends it; the directive reads the real
   * selection either way.
   */
  function select(change: (selection: Selection) => void) {
    change(document.getSelection()!);
    document.dispatchEvent(new Event('selectionchange'));
  }

  it('draws the drag handle on the top-level epics and tickets, not on an epic’s tasks', async () => {
    const { element } = await shown(NESTED);
    const hidden = (id: string) =>
      element.querySelector(`button[aria-label="Move ${id}"]`)?.classList.contains('hidden');
    expect(hidden('contract-00000001-1')).toBe(false);
    // The epic's features and tasks have no handle on the board at all.
    expect(element.querySelectorAll('ui-board-lane ui-board-card ui-drag-handle')).toHaveLength(0);
    expect(element.querySelectorAll('ui-drag-handle')).toHaveLength(1);
  });

  it('sends a keyboard drop as the item’s place above the one now below it (qits-753)', async () => {
    const { element } = await shown(EVERY_STATUS);
    const handle = element.querySelector<HTMLElement>(
      'button[aria-label="Move contract-00000001-5"]',
    )!;
    handle.focus();
    // Picked up, one place down, dropped: the Ready for Dev epic now sits below the implementing one,
    // above the implemented one.
    await userEvent.keyboard('[Space]');
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('[Space]');
    await settle();
    const request = http.expectOne('/projects/api/work/contract-00000001-5/priority');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ above: 'contract-00000001-9' });
    request.flush(await goldenMaster(RANKED, 'reprioritizeWork'));
    await settle();
  });

  it('highlights the card the text selection is in', async () => {
    const { element, locator } = await shown(EVERY_STATUS);
    const title = [...element.querySelectorAll('ui-board-card a')].find(
      (link) => link.textContent?.trim() === 'Started task',
    )!;
    const range = document.createRange();
    range.selectNodeContents(title);
    // Chrome ignores addRange while a selection exists, and an earlier spec in the shared page
    // may have left one.
    select((selection) => {
      selection.removeAllRanges();
      selection.addRange(range);
    });
    const card = title.closest('ui-board-card')!;
    expect(card.classList.contains('outline-focus-ring')).toBe(true);
    // No selection colour in the shot; the highlight stays until it fades.
    select((selection) => selection.removeAllRanges());
    expect(card.classList.contains('outline-focus-ring')).toBe(true);
    await expect.element(locator).toMatchScreenshot('selection-highlight', { kind: 'DATA' });
  });
});
