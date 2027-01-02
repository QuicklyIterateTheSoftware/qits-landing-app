import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { vi } from 'vitest';
import { page } from 'vitest/browser';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../testing/browser/app-route';
import { assignedWorkAnswer } from '../../../../testing/browser/recorded-work';
import { shootShellMenus } from '../../../../testing/browser/shell-menus';
import { shootWorkRefPreview } from '../../../../testing/browser/work-ref-preview';
import { workListReads } from '../../../../testing/browser/work-reads';

/**
 * Screenshots of a project's Schedule tab inside the shell and the work tabs (`openRoute`),
 * answered with qits-projects' golden masters: the project list as recorded, and "a project with
 * work in every status" (one epic and one ticket per status) or "a project with no work" for its
 * work. Each listed item's acceptance criteria come from a recorded item that has some: an epic's
 * read from "an epic in detail", a ticket's from "an improvement ticket in detail" (no state
 * records the listed items' own reads).
 *
 * An item's title is a declared exit (`open-scheduled-item` `open`, epic qits-2000), shown by
 * `lists` and followed once; the item's page it opens is its own spec's, its reads answered with an
 * error (`leftFor`).
 */

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** A single entity's read: `/projects/api/work/<qualified id>`. */
const ENTITY_READ = /^\/projects\/api\/work\/[^/]+$/;

describe('WorkSchedulePage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    // As wide as the page was plus the sidebar, and tall enough for the lists.
    await page.viewport(1040, 1400);
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    // Back to the configured viewport, so the next spec file renders as it always does.
    await page.viewport(800, 600);
  });

  /** The page of the recorded project, with its work requested. */
  async function shown() {
    const opened = await openRoute((project) => `/work/schedule?project=${project.slug}`, {
      work: 'unanswered',
    });
    const work = workListReads(http, null);
    return {
      opened,
      element: opened.page,
      locator: page.elementLocator(opened.page),
      frame: page.elementLocator(opened.frame),
      work,
    };
  }

  /** Answers every criteria read the page made, by the archetype of the item it reads. */
  async function answerCriteria(
    entities: readonly { qualifiedId?: string | null; archetype?: string | null }[],
  ) {
    TestBed.tick();
    await settle();
    const epic = await goldenMaster('an epic in detail', 'getWork');
    const ticket = await goldenMaster('an improvement ticket in detail', 'getWork');
    for (const read of http.match((r) => ENTITY_READ.test(r.url))) {
      const ref = read.request.url.split('/').pop();
      const item = entities.find((e) => e.qualifiedId === ref);
      read.flush(item?.archetype === 'EPIC' ? epic : ticket);
    }
  }

  it.each(['lists', 'shell menus', 'link preview'])(
    'lists the refined work to schedule and the scheduled work, each with its criteria (%s)',
    async (picture) => {
      const { opened, locator, frame, work } = await shown();
      const recorded = await goldenMaster('a project with work in every status', 'listWork');
      work.flush(recorded);
      await opened.settled();
      await answerCriteria(recorded.entities);
      await opened.settled();
      await expect
        .element(locator.getByRole('heading', { level: 1 }))
        .toMatchTextContent('Schedule');
      await expect.element(locator).toMatchTextContent('Refined epic');
      await expect.element(locator).toMatchTextContent('Ready for dev ticket');
      await expect.element(locator).toMatchTextContent('It does what it says.');
      // Started epics and tickets nobody holds wait here (qits-5519, qits-6079).
      await expect.element(locator).toMatchTextContent('Implementing ticket');
      await expect.element(locator).toMatchTextContent('Implementing epic');
      // Only one assignee option (Unassigned), so Assigned to is hidden (qits-6079).
      await expect
        .element(
          page.elementLocator(opened.frame.querySelector<HTMLElement>('[data-assigned-to]')!),
        )
        .not.toBeVisible();
      if (picture === 'lists') {
        await expect.element(frame).toMatchScreenshot('lists', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'lists');
      }
      if (picture === 'link preview') {
        await shootWorkRefPreview(opened, 'lists');
      }
    },
  );

  it('shows the service’s refusal under an item it would not schedule', async () => {
    const { opened, element, locator, frame, work } = await shown();
    const recorded = await goldenMaster('a project with work in every status', 'listWork');
    work.flush(recorded);
    await opened.settled();
    await answerCriteria(recorded.entities);
    await opened.settled();
    await locator.getByRole('checkbox').first().click();
    await opened.settled();
    await locator.getByRole('button', { name: 'Schedule 1' }).click();
    await settle();
    // An error answer is a status only to the pact; its body is the service's message format.
    http
      .expectOne((r) => r.url.endsWith('/status'))
      .flush(
        {
          message:
            'Epic contract-00000001-3 cannot move to READY_FOR_DEV: PERSON_APPROVAL: scheduling ' +
            '(REFINED → READY_FOR_DEV) needs a person; agent qits-agent is a machine credential',
        },
        { status: 409, statusText: 'Conflict' },
      );
    await opened.settled();
    await expect.element(locator.getByRole('alert')).toMatchTextContent('PERSON_APPROVAL');
    expect(element.querySelectorAll('[role=alert]:not(.hidden)').length).toBe(1);
    await expect.element(frame).toMatchScreenshot('refused', { kind: 'ERROR' });
  });

  it('says so when nothing waits to be scheduled', async () => {
    const { opened, locator, frame, work } = await shown();
    work.flush(await goldenMaster('a project with no work', 'listWork'));
    await opened.settled();
    await expect.element(locator).toMatchTextContent('Nothing to schedule.');
    await expect.element(locator).toMatchTextContent('Nothing scheduled.');
    await expect.element(frame).toMatchScreenshot('empty', { kind: 'NO_DATA' });
  });

  it('shows that the work is loading', async () => {
    const { opened, locator, frame, work } = await shown();
    await expect.element(locator.getByRole('img', { name: 'Loading' })).toBeVisible();
    await expect.element(frame).toMatchScreenshot('loading', { kind: 'PENDING' });
    work.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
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

  it('open-scheduled-item open: an item’s title opens its page', async () => {
    const { opened, locator, work } = await shown();
    const recorded = await goldenMaster('a project with work in every status', 'listWork');
    work.flush(recorded);
    await opened.settled();
    await answerCriteria(recorded.entities);
    await opened.settled();
    const item = recorded.entities.find((e: { title: string }) => e.title === 'Refined epic');
    await locator.getByRole('link', { name: 'Refined epic', exact: true }).click();
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-scheduled-item:open',
    ]);
    expect(TestBed.inject(Router).url).toBe(`/work/detail/${item.qualifiedId}`);
  });

  it('keeps blocked scheduled cards readable and uncrushed on narrow viewports (qits-6177)', async () => {
    await page.viewport(375, 844);
    const { opened, element, locator, work } = await shown();
    const recorded = await assignedWorkAnswer('a project with work in every status', (e) => ({
      ...e,
      blocked: true,
    }));
    work.flush(recorded);
    await opened.settled();
    await answerCriteria(recorded.entities);
    await opened.settled();
    await expect.element(locator).toMatchTextContent('Ready for dev ticket');
    await expect.element(locator).toMatchTextContent('It does what it says.');

    await vi.waitFor(() => {
      const scheduledSection = element.querySelector<HTMLElement>(
        'section[aria-labelledby=schedule-scheduled]',
      )!;
      const card = [...scheduledSection.querySelectorAll<HTMLElement>('li')].find((li) =>
        li.textContent?.includes('Ready for dev ticket'),
      )!;
      expect(card).toBeTruthy();
      expect(card.querySelector('[data-schedule-status]')?.textContent?.trim()).toBe(
        'ready_for_dev (blocked)',
      );
      expect(card.querySelector('button')?.textContent?.trim()).toBe('Unschedule');

      const liRect = card.getBoundingClientRect();
      const workRefRect = card.querySelector('app-work-ref a')!.getBoundingClientRect();
      const titleRect = card.querySelector('a[data-qits-field=title]')!.getBoundingClientRect();
      const criteriaRect = card
        .querySelector('ul[data-qits-field=acceptanceCriteria]')!
        .getBoundingClientRect();

      expect(liRect.right).toBeLessThanOrEqual(window.innerWidth);
      expect(workRefRect.height).toBeLessThan(40);
      expect(workRefRect.width).toBeGreaterThanOrEqual(80);
      expect(titleRect.width).toBeGreaterThanOrEqual(100);
      expect(criteriaRect.width).toBeGreaterThanOrEqual(liRect.width - 40);
      expect(liRect.height).toBeLessThan(500);
    });
  });
});
