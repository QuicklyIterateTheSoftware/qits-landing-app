import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { goldenMaster } from '../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../testing/browser/shell-menus';

/**
 * Screenshots of a project's Orphaned tab (qits-5036) inside the shell and the work tabs
 * (`openRoute`), answered with qits-projects' golden master "a project with orphaned work": one item
 * whose holder was seen gone, one not seen yet. No state records an empty list, so the plain spec
 * alone shows that one.
 */
describe('WorkOrphanedPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    await page.viewport(1040, 600);
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    // Back to the configured viewport, so the next spec file renders as it always does.
    await page.viewport(800, 600);
  });

  /** The tab of the recorded project, with its orphaned work requested. */
  async function shown() {
    const opened = await openRoute((project) => `/projects/${project.slug}/work/orphaned`, {
      orphans: 'unanswered',
    });
    const read = http.expectOne(`/projects/api/projects/${opened.project.slug}/work/orphaned`);
    return {
      opened,
      read,
      element: page.elementLocator(opened.page),
      frame: page.elementLocator(opened.frame),
    };
  }

  it.each(['orphaned', 'shell menus'])(
    'lists the work whose holder is gone (%s)',
    async (picture) => {
      const { opened, read, element, frame } = await shown();
      read.flush(await goldenMaster('a project with orphaned work', 'listOrphanedWork'));
      await opened.settled();
      await expect
        .element(element.getByRole('heading', { level: 1 }))
        .toMatchTextContent('Orphaned');
      await expect.element(element).toMatchTextContent('red-fox');
      await expect.element(element).toMatchTextContent('Gone since');
      if (picture === 'orphaned') {
        await expect.element(frame).toMatchScreenshot('orphaned', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'orphaned');
      }
    },
  );

  it('fits a phone without scrolling sideways', async () => {
    await page.viewport(390, 844);
    const { opened, read } = await shown();
    read.flush(await goldenMaster('a project with orphaned work', 'listOrphanedWork'));
    await opened.settled();
    expect(opened.page.scrollWidth).toBeLessThanOrEqual(opened.page.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });

  it('shows the service’s message when it is not known which work is orphaned', async () => {
    const { opened, read, element, frame } = await shown();
    const message =
      'qits-idp does not answer, so it is not known which work is orphaned. Try again.';
    read.flush({ message }, { status: 503, statusText: 'Service Unavailable' });
    await opened.settled();
    await expect.element(element.getByRole('alert')).toMatchTextContent(message);
    await expect.element(element.getByRole('button', { name: 'Retry' })).toBeVisible();
    await expect.element(element.getByText('No orphaned work')).not.toBeVisible();
    await expect.element(frame).toMatchScreenshot('not-known', { kind: 'ERROR' });
  });

  it('shows that the orphaned work is loading', async () => {
    const { opened, read, element, frame } = await shown();
    await expect.element(element.getByRole('img', { name: 'Loading' })).toBeVisible();
    await expect.element(frame).toMatchScreenshot('loading', { kind: 'PENDING' });
    read.flush(null, { status: 500, statusText: 'Server Error' });
    await opened.settled();
  });

  /**
   * Lets the navigation an exit started finish, and answers every read the item's page makes with a
   * 404: that page is its own spec's. Answers in rounds, until two leave nothing open.
   */
  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const open = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of open) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = open.length ? 0 : quiet + 1;
    }
  }

  it('open-orphaned-item open: an item opens its page from the keyboard', async () => {
    const { opened, read, element } = await shown();
    const list = await goldenMaster('a project with orphaned work', 'listOrphanedWork');
    read.flush(list);
    await opened.settled();
    const [first, second] = list.entities;
    const link = (title: string) => element.getByRole('link', { name: title });
    (link(first.title).element() as HTMLElement).focus();
    await userEvent.keyboard('{Tab}');
    await expect.element(link(second.title)).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await leftFor(opened);
    expect(outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`)).toEqual([
      'open-orphaned-item:open',
    ]);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/work/detail/${second.qualifiedId}`,
    );
  });
});
